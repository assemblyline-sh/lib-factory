# One LLM layer for factory stations

## Status: IN PROGRESS (~80%): the AI SDK layer exists and five factories use it; two copies of a Claude CLI helper remain (2026-12-05)
## Priority: P4: every LLM call works today; this removes a duplicated helper
## Bet: assembly-line-public

Stations call LLMs through one library, `@fob/lib-worker-ai` (the Vercel AI SDK against
OpenRouter, output validated with Zod). It lives outside lib-factory, like the other station
libraries, and lib-factory takes no AI dependency (workspace engine-fork plan). What is left
are four stations that call the local Claude Code CLI through two copies of the same helper.

---

## Where it stands (surveyed 2026-12-05)

**The AI SDK layer is built and in use.** `@fob/lib-worker-ai` 0.1.1 (FinOpsBricks
`lib/lib-worker-ai`, pinned from GitHub) exports `generateStructured`, `extractDocument`,
`createModel` (OpenRouter, `extractJsonMiddleware`), `renderPrompt`, `extractJsonFromText`,
and re-exports `generateText`, `Output` and `tool`. 18 files in 5 factories import it: alex 4,
alex-mac 3, chisel 4, srga 3, vrudhijain 4.

**Four stations call the Claude Code CLI instead,** on purpose: they use the machine's Claude
Code login (no API key, no OpenRouter), and two run as an agent with tools in a repo clone.

| Factory | Helper | Stations | How |
|---|---|---|---|
| factory-alex | `src/utils/claude.js` | JB2 score_fit, JR1 classify_and_match | a judgement call: no tools, own system prompt, run from the temp dir |
| factory-tech | `src/lib/claude.js` | TD1 evaluate, TF1 fix | an agent in the repo clone: `--allowedTools`, `--permission-mode` |

Both helpers build the same `claude -p --output-format json --json-schema …` call, strip
`$schema` from the Zod JSON Schema (`cliJsonSchema`), and parse and re-validate the envelope
(`parseEnvelope`). factory-alex's was copied from factory-tech's.

## Proposed Solution

Move one `runClaude` into `@fob/lib-worker-ai` beside `generateStructured`, taking the options
both copies need (`system`, `cwd`, `allowed_tools`, `permission_mode`, `max_budget_usd`,
`timeout_ms`), and delete the two local copies. The CLI path stays: it is what lets these
stations run on the machine's login.

## Open questions

- [ ] Does a third station need the CLI helper? Until one does, two copies may be cheaper than a
      shared one (`principles/solve-problems-you-have-seen.md`).
- [ ] `@fob/lib-worker-ai` is a FinOpsBricks repo. Does it stay there, used unchanged, or get an
      Assembly Line fork (`@assemblyline/lib-ai`)? The engine-fork plan keeps station libraries
      unforked for now.

## Implementation Phases

### Phase 1: Prove the AI SDK ✅
- [x] `generateText` + `Output.object` + Zod for extraction (5 s an invoice against ~30 s by CLI).
- [x] `generateText` + custom tools for multi-file output.

### Phase 2: A shared AI library ✅
- [x] `@fob/lib-worker-ai`, outside lib-factory; five factories use it.

### Phase 3: One CLI helper ❌
- [ ] Settle the open questions.
- [ ] `runClaude` in the AI library; factory-alex and factory-tech use it; their `claude.js` go.

## Learnings (from phase 1)

- **`generateObject` is deprecated;** use `generateText` + `Output.object()`.
- **`extractJsonMiddleware()`** (through `wrapLanguageModel()`) strips the code fences models put
  around JSON on OpenRouter.
- **Prefer `.nullish()` to `.nullable()`** in schemas: models often omit a key instead of sending
  `null`.
- **`stopWhen: stepCountIs(N)` replaces `maxSteps`;** `generateText` defaults to one step, so set
  it for a tool loop.
- **Tool arguments may arrive double-escaped:** clean `\\n` → `\n` in a write tool, but not
  `\\"`, which breaks valid JSON.
- **OpenRouter doesn't always return usage;** `usage.promptTokens` can be `undefined`.

## Related Files

- `~/ec2code/finopsbricks/lib/lib-worker-ai`: the AI library
- `factories/factory-alex/src/utils/claude.js`, `factories/factory-tech/src/lib/claude.js`: the two CLI helpers
- `apps/assemblyline.sh/docs/wip/engine-fork.md`: station libraries stay outside lib-factory
