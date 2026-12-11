// @ts-check
/**
 * runClaude — one structured call to the Claude Code CLI (`claude -p`), on the host's own
 * Claude Code login: no API key. The user turn goes on stdin; `--json-schema` makes the CLI
 * return `structured_output`, which is validated again here with the zod schema.
 *
 * Every call is narrow: no user settings, hooks or MCP servers from the machine, no session
 * kept, a budget per call. Three kinds of call, by the options given:
 *
 * - **Judge or extract**: a `system` prompt and no tools. Runs from the temp folder, so no
 *   project CLAUDE.md is read.
 * - **Read files**: `tools: ['Read']`, `allowed_tools: ['Read']`, `add_dirs` naming the folders
 *   the files are in (`userTurnWithImages` lists page images in the turn).
 * - **Act in a repo**: `cwd` a clone of the target repo (so its CLAUDE.md applies), a
 *   `permission_mode`, and `allowed_tools` naming each tool and command. Code checks the
 *   result before anything leaves the clone.
 *
 * The binary is `~/.local/bin/claude` by default (a pm2 process's PATH usually lacks
 * `~/.local/bin`); pass `claude_bin` to use another. The lib reads no environment here.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

/** The native installer's location. */
export const DEFAULT_CLAUDE_BIN = path.join(os.homedir(), '.local', 'bin', 'claude');

/**
 * @typedef {object} ClaudeCall
 * @property {string} prompt                  - The user turn, sent on stdin
 * @property {import('zod').ZodTypeAny} schema - The answer's schema
 * @property {string} model                   - The Claude model, e.g. 'claude-sonnet-4-6' or 'sonnet'
 * @property {number} max_budget_usd          - The CLI stops the call past this cost
 * @property {string} [system]                - Replaces Claude Code's default system prompt
 * @property {string[] | null} [tools]        - Tools the model can see. Default: the tool names in
 *   `allowed_tools`, so none when it is empty (`--tools ''`). `null` passes no `--tools` flag,
 *   leaving every built-in tool visible and `allowed_tools` deciding what may run.
 * @property {string[]} [allowed_tools]       - Permission rules, e.g. 'Read', 'Bash(npm test:*)'
 * @property {string[]} [disallowed_tools]    - Deny rules, checked before the allowed ones
 * @property {string} [permission_mode]       - e.g. 'acceptEdits', 'dontAsk'
 * @property {string[]} [add_dirs]            - Extra folders the tools may reach
 * @property {string} [cwd]                   - Where the CLI runs. Default: the temp folder
 * @property {number} [timeout_ms]            - Default 300 000
 * @property {string} [context_label]         - Prefixed to error messages, e.g. 'classify (em-12)'
 * @property {string} [claude_bin]            - Default DEFAULT_CLAUDE_BIN
 */

/**
 * @template T
 * @typedef {object} ClaudeResult
 * @property {T} data                         - structured_output, validated by the schema
 * @property {number} cost_usd                - What the CLI reports the call cost
 * @property {{ input_tokens: number, output_tokens: number }} usage - Input counts cache reads and writes
 * @property {string} model                   - The model that answered, as the CLI resolved it
 * @property {number} num_turns
 * @property {string[]} permission_denials    - Tools the CLI refused
 */

/**
 * One structured call. Throws `claude_failed: …` (prefixed by `context_label`) when the CLI
 * fails, returns no structured output, or the output doesn't fit the schema.
 *
 * @param {ClaudeCall} call
 * @returns {Promise<ClaudeResult<any>>}
 */
export async function runClaude(call) {
  const { prompt, schema, model, max_budget_usd, cwd = os.tmpdir(), timeout_ms = 300_000, context_label, claude_bin = DEFAULT_CLAUDE_BIN } = call;
  const label = context_label ? `${context_label}: ` : '';
  if (!schema) throw new Error(`${label}runClaude: schema is required`);
  if (!model) throw new Error(`${label}runClaude: model is required`);
  if (!max_budget_usd) throw new Error(`${label}runClaude: max_budget_usd is required`);

  const result = await run(claude_bin, claudeArgs(call), { cwd, input: prompt ?? '', timeout_ms })
    .catch((err) => { throw new Error(`${label}claude_failed: ${err.message}`); });
  // The CLI reports its own errors (budget, schema) in the JSON envelope, sometimes with a
  // non-zero exit, so the envelope is read whenever there is one.
  if (!result.stdout.trim()) {
    throw new Error(`${label}claude_failed: exited ${result.code}: ${result.stderr.trim().slice(-800)}`);
  }
  return parseEnvelope(result.stdout, schema, { context_label, model });
}

/**
 * The CLI's arguments for a call.
 * @param {ClaudeCall} call
 * @returns {string[]}
 */
export function claudeArgs({ schema, model, max_budget_usd, system, tools, allowed_tools = [], disallowed_tools = [], permission_mode, add_dirs = [] }) {
  const tool_names = tools === undefined
    ? [...new Set(allowed_tools.map((rule) => rule.replace(/\(.*$/, '')))]
    : tools;
  return [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(cliJsonSchema(schema)),
    '--model', model,
    ...(system !== undefined ? ['--system-prompt', system] : []),
    ...(tool_names === null ? [] : ['--tools', tool_names.join(',')]),
    ...(allowed_tools.length ? ['--allowedTools', ...allowed_tools] : []),
    ...(disallowed_tools.length ? ['--disallowedTools', ...disallowed_tools] : []),
    ...(permission_mode ? ['--permission-mode', permission_mode] : []),
    ...add_dirs.flatMap((d) => ['--add-dir', d]),
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--max-budget-usd', String(max_budget_usd),
  ];
}

/**
 * The schema as JSON Schema, without the `$schema` key: the CLI's validator doesn't know
 * zod's draft 2020-12 URI and refuses the whole schema.
 * @param {import('zod').ZodTypeAny} schema
 * @returns {object}
 */
export function cliJsonSchema(schema) {
  const { $schema, ...json_schema } = z.toJSONSchema(schema);
  return json_schema;
}

/**
 * A user turn that lists page images for the model to open with its Read tool, in order.
 * Give the call `tools: ['Read']`, `allowed_tools: ['Read']` and the images' folders in
 * `add_dirs`.
 * @param {string | undefined} text
 * @param {string[]} image_paths - Absolute paths, in page order
 * @returns {string}
 */
export function userTurnWithImages(text, image_paths) {
  if (image_paths.length === 0) return text ?? '';
  const list = image_paths.map((p, i) => `${i + 1}. ${p}`).join('\n');
  const pages = `The document's pages are these images, in page order. Read every one of them with the Read tool before you answer:\n${list}`;
  return text ? `${text}\n\n${pages}` : pages;
}

/**
 * Parse the `--output-format json` envelope and validate its structured output.
 * @template T
 * @param {string} stdout
 * @param {import('zod').ZodType<T>} schema
 * @param {{ context_label?: string, model?: string }} [options] - `model`: what was asked for, the fallback when the envelope names none
 * @returns {ClaudeResult<T>}
 */
export function parseEnvelope(stdout, schema, { context_label, model = '' } = {}) {
  const label = context_label ? `${context_label}: ` : '';
  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${label}claude_failed: non-JSON envelope: ${String(stdout).slice(0, 300)}`);
  }
  if (envelope.is_error || envelope.subtype !== 'success') {
    throw new Error(`${label}claude_failed: ${envelope.subtype ?? 'unknown'}${envelope.result ? ` — ${String(envelope.result).slice(0, 300)}` : ''}`);
  }
  if (envelope.structured_output === undefined) {
    throw new Error(`${label}claude_failed: no structured_output: ${String(envelope.result ?? '').slice(0, 300)}`);
  }
  const check = schema.safeParse(envelope.structured_output);
  if (!check.success) {
    const issues = check.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`${label}claude_failed: output failed the schema: ${issues}`);
  }
  const u = envelope.usage ?? {};
  return {
    data: check.data,
    cost_usd: Number(envelope.total_cost_usd ?? 0),
    usage: {
      input_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      output_tokens: u.output_tokens ?? 0,
    },
    // The model an alias resolved to (e.g. 'sonnet' → its versioned id), for the record.
    model: Object.keys(envelope.modelUsage ?? {})[0] ?? model,
    num_turns: Number(envelope.num_turns ?? 0),
    permission_denials: (envelope.permission_denials ?? []).map((/** @type {any} */ d) => String(d.tool_name ?? d)),
  };
}

/**
 * Run a command without a shell, input on stdin. Resolves with the exit code and output on any
 * exit; rejects on a spawn error or a timeout.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, input: string, timeout_ms: number }} options
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
function run(command, args, { cwd, input, timeout_ms }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`timed out after ${timeout_ms} ms`));
    }, timeout_ms);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
