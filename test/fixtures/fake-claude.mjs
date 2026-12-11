#!/usr/bin/env node
// A stand-in for the claude CLI. FAKE_CLAUDE_MODE picks what it does; it echoes the user
// turn, its arguments and its working directory so a test can check what the lib sent.
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const mode = process.env.FAKE_CLAUDE_MODE ?? 'ok';
  const echo = { input, args: process.argv.slice(2), cwd: process.cwd() };
  const ok = (structured_output) => JSON.stringify({
    type: 'result', subtype: 'success', is_error: false, structured_output, total_cost_usd: 0.012, num_turns: 2,
    usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 },
    modelUsage: { 'claude-sonnet-4-6': {} }, permission_denials: [{ tool_name: 'Bash' }],
  });
  if (mode === 'ok') return void process.stdout.write(ok({ answer: echo.input, echo }));
  if (mode === 'bad_schema') return void process.stdout.write(ok({ answer: 42 }));
  if (mode === 'error_envelope') {
    process.stdout.write(JSON.stringify({ subtype: 'error_max_budget_usd', is_error: true, result: 'over budget' }));
    process.exit(1);
  }
  if (mode === 'crash') { process.stderr.write('boom: not logged in'); process.exit(2); }
  if (mode === 'hang') setTimeout(() => {}, 60_000);
});
