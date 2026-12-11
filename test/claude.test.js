import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { runClaude, claudeArgs, cliJsonSchema, userTurnWithImages, parseEnvelope } from '../src/claude.js';

// runClaude against a fake claude binary (test/fixtures/fake-claude.mjs), so stdin, exit codes
// and timeouts go through a real child process.
const claude_bin = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const schema = z.object({ answer: z.string() }).passthrough();
const call = { prompt: 'hello', schema, model: 'claude-sonnet-4-6', max_budget_usd: 0.5, claude_bin };

afterEach(() => { delete process.env.FAKE_CLAUDE_MODE; });

describe('runClaude', () => {
  it('sends the user turn on stdin from the temp folder and returns data, cost, usage, model', async () => {
    const r = await runClaude({ ...call, system: 'Be brief.' });
    assert.equal(r.data.answer, 'hello');
    assert.equal(r.data.echo.cwd, await import('node:fs').then((fs) => fs.realpathSync(os.tmpdir())));
    assert.equal(r.cost_usd, 0.012);
    assert.deepEqual(r.usage, { input_tokens: 15, output_tokens: 7 });
    assert.equal(r.model, 'claude-sonnet-4-6');
    assert.equal(r.num_turns, 2);
    assert.deepEqual(r.permission_denials, ['Bash']);
    assert.ok(r.data.echo.args.includes('--system-prompt'));
  });

  it('reads the envelope of a non-zero exit and reports its error', async () => {
    process.env.FAKE_CLAUDE_MODE = 'error_envelope';
    await assert.rejects(runClaude({ ...call, context_label: 'classify (em-1)' }), /^Error: classify \(em-1\): claude_failed: error_max_budget_usd — over budget/);
  });

  it('reports stderr when the CLI exits with no envelope', async () => {
    process.env.FAKE_CLAUDE_MODE = 'crash';
    await assert.rejects(runClaude(call), /claude_failed: exited 2: boom: not logged in/);
  });

  it('rejects an answer that fails the schema', async () => {
    process.env.FAKE_CLAUDE_MODE = 'bad_schema';
    await assert.rejects(runClaude(call), /claude_failed: output failed the schema: answer/);
  });

  it('stops a call past its timeout', async () => {
    process.env.FAKE_CLAUDE_MODE = 'hang';
    await assert.rejects(runClaude({ ...call, timeout_ms: 300 }), /claude_failed: timed out after 300 ms/);
  });

  it('requires a model and a budget', async () => {
    await assert.rejects(runClaude({ ...call, model: '' }), /model is required/);
    await assert.rejects(runClaude({ ...call, max_budget_usd: 0 }), /max_budget_usd is required/);
  });
});

describe('claudeArgs', () => {
  const flag = (args, name) => args[args.indexOf(name) + 1];

  it('a judging call gets no tools and every narrowing flag', () => {
    const args = claudeArgs({ ...call, system: 'S' });
    assert.equal(flag(args, '--tools'), '');
    for (const f of ['--setting-sources', '--strict-mcp-config', '--no-session-persistence', '--max-budget-usd']) assert.ok(args.includes(f), f);
    assert.equal(flag(args, '--setting-sources'), 'project');
    assert.equal(flag(args, '--max-budget-usd'), '0.5');
    assert.ok(!args.includes('--allowedTools'));
  });

  it('a reading call gets Read alone over its folders', () => {
    const args = claudeArgs({ ...call, tools: ['Read'], allowed_tools: ['Read'], add_dirs: ['/tmp/a', '/tmp/b'] });
    assert.equal(flag(args, '--tools'), 'Read');
    assert.equal(flag(args, '--allowedTools'), 'Read');
    assert.deepEqual(args.filter((a, i) => args[i - 1] === '--add-dir'), ['/tmp/a', '/tmp/b']);
  });

  it('tools default to the names in allowed_tools; null passes no --tools', () => {
    const rules = ['Read', 'Bash(git log *)', 'Bash(git show *)'];
    assert.equal(flag(claudeArgs({ ...call, allowed_tools: rules, permission_mode: 'dontAsk' }), '--tools'), 'Read,Bash');
    const agentic = claudeArgs({ ...call, tools: null, allowed_tools: ['Read', 'Edit'], permission_mode: 'acceptEdits' });
    assert.ok(!agentic.includes('--tools'));
    assert.equal(flag(agentic, '--permission-mode'), 'acceptEdits');
    assert.ok(!agentic.includes('--system-prompt'));
  });

  it('the schema has no $schema key', () => {
    assert.equal('$schema' in cliJsonSchema(schema), false);
    assert.equal(JSON.parse(flag(claudeArgs(call), '--json-schema')).type, 'object');
  });
});

describe('userTurnWithImages', () => {
  it('lists the pages in order after the text', () => {
    assert.equal(userTurnWithImages('T', []), 'T');
    assert.match(userTurnWithImages('T', ['/p/1.jpg', '/p/2.jpg']), /^T\n\n.*Read tool.*\n1\. \/p\/1\.jpg\n2\. \/p\/2\.jpg$/s);
  });
});

describe('parseEnvelope', () => {
  it('falls back to the model asked for when the envelope names none', () => {
    const r = parseEnvelope(JSON.stringify({ subtype: 'success', structured_output: { answer: 'x' } }), schema, { model: 'sonnet' });
    assert.equal(r.model, 'sonnet');
  });

  it('rejects a non-JSON envelope', () => {
    assert.throws(() => parseEnvelope('oops', schema), /claude_failed: non-JSON envelope/);
  });
});
