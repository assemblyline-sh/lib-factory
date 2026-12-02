# @assemblyline/lib-factory

The runtime for [Assembly Line](https://assemblyline.sh) factories. A factory repo depends on
it to run a factory session: poll the orchestrator for steps, run them, and report back. It
also provides the `defineStep()` API, station bins and workpieces, the bin and intake
watchers, and the conveyor step.

## Install

```bash
npm install @assemblyline/lib-factory
```

Or pin a release tag from GitHub: `npm install github:assemblyline-sh/lib-factory#v0.2.1`.

## Env Vars

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ORCHESTRATOR_API_KEY` | Yes | — | Orchestrator API key (also identifies the org) |
| `ORCHESTRATOR_API_SECRET` | Yes | — | Orchestrator API secret |
| `FACTORY_LOCATION` | Yes | — | Where this factory session runs (sent as `X-Location`). The orchestrator dispatches only steps of lines whose `location` matches; at most one session per org and location |
| `ORCHESTRATOR_URL` | No | `https://orchestrator.assemblyline.sh` | Orchestrator server URL; set `http://localhost:3000` for a local Orchestrator |
| `POLL_INTERVAL_MS` | No | `2000` | Polling frequency (ms) |

Path conventions are relative to `process.cwd()` (the factory repo root):

- Station bins: `temp/stations/{station}/{bin}/`
- Per-work-record scratch: `temp/work_records/{work_record_id}/`

## Exports

### Factory Session

| Function | Description |
|---|---|
| `startFactory({ getHandler, callerUrl })` | Start a factory session: the poll, run, report loop |
| `defineStep({ slug, name, inputSchema, outputSchema, execute })` | Define a step handler with Zod validation |
| `createHandler(definition)` | Wrap a step definition into a handler function |

### Step Discovery

| Function | Description |
|---|---|
| `discoverSteps(dir)` | Auto-discover step modules in a directory |
| `createGetHandler(definitions)` | Build a `getHandler` from a definitions map |

### Conveyor and Station Triggering

A station names the bins it takes work from in its station file:

```json
{ "short_code": "EM2", "conveyor": { "from": "EM1/output/transaction" }, "steps": [...] }
{ "short_code": "JB1", "conveyor": { "from": ["JB0a/output", "JB0b/output"] }, "steps": [...] }
```

Start `startBinWatcher()` alongside `startFactory()`. It reads the factory's local
`.orchestrator/` files for this session's location and runs:

- **the conveyor**, every 2 s: each finished workpiece in a `from` bin moves into the
  station's `input/`, with no work record and no batch size. A workpiece changed in the last
  5 s waits; one that fails to move is logged on itself and the rest move; each move appends
  a `conveyed` line, with `from`, to its `log.jsonl`. Disabled and archived stations get
  nothing.
- **the triggers**, every 10 s, for `watch_enabled` stations with no run in flight: a
  station with a conveyor starts when its `input/` holds a workpiece; a line-head starts
  when its step 0 `watch_path` (an inbox folder or file) is non-empty.

It warns at boot about stations nothing triggers, and refuses to start while a station file
still has a `lib-factory:move_files` step (removed in 0.40: move its `source_bin` into
`conveyor.from`).

### Orchestrator Integration

| Function | Description |
|---|---|
| `attachDocument(work_record_id, title, content, step_slug)` | Attach a supporting markdown document |
| `attachReport(work_record_id, content)` | Attach the final summary report |
| `attachFile(work_record_id, title, filepath, step_slug)` | Attach a file from disk (Excel, PDF, CSV, PNG, JPEG; up to 10 MB) |
| `attachWorkpieces(work_record_id, workpieces)` | Report each workpiece's outcome (`done` or `failed`) |

### Template Rendering

| Function | Description |
|---|---|
| `renderLocal(import.meta.url, relative_path, data)` | Render an EJS template co-located with a step |

### Paths

| Function | Description |
|---|---|
| `bin(station, ...segments)` | Resolve a station bin path (auto-creates) |
| `workRecordFile(work_record_id, ...segments)` | Per-work-record file path (auto-creates parents) |

### File + Step Helpers

| Function | Description |
|---|---|
| `listWorkpieces(bin_dir)` | The workpiece folders in a bin (each holds a `pointer.json`) |
| `processWorkpiece({ station, workpiece_id, work_record_id, body })` | 5-bin doing-bin contract helper for workpiece-mode steps |
| `logEvent(wp, station, work_record_id, event, details?)` | Append a `{ts, station, wr, event, ...details}` line to `{wp}/log.jsonl` |
| `pooled(items, concurrency, fn)` | Run an async function over items with bounded concurrency |
| `stripFrontmatter(markdown)` | Strip YAML frontmatter |
| `countWords(text)` | Word count helper |

## Usage

```javascript
import 'dotenv/config';
import { startFactory, startBinWatcher, discoverSteps, createGetHandler } from '@assemblyline/lib-factory';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

// discoverSteps takes a path string.
const steps = await discoverSteps(join(dirname(fileURLToPath(import.meta.url)), 'steps'));

startFactory({ getHandler: createGetHandler(steps), callerUrl: import.meta.url });
startBinWatcher();
```

```javascript
import { defineStep, attachDocument } from '@assemblyline/lib-factory';
import { z } from 'zod';

export default defineStep({
  slug: 'EX1_01_fetch_data',
  name: 'Fetch data',
  description: 'Fetch the account\'s rows and attach them as a document',
  inputSchema: z.object({ account_id: z.string() }),
  outputSchema: z.object({ row_count: z.number() }),
  async execute(config, { work_record, step }) {
    const data = await fetchSomething(config.account_id);
    await attachDocument(work_record.id, 'Raw data', JSON.stringify(data, null, 2), step.slug);
    return { row_count: data.length };
  },
});
```

## Run a step locally

lib-factory ships a `factory` command. Every factory repo already has it after `npm install`,
and it always matches the lib-factory version the repo pins. Run it from the factory's root:

```bash
npx factory steps list
npx factory steps run EX1_01_count_words --station EX1        # the step's config in that station
npx factory steps run EX1_01_count_words --station EX1 --set dry_run=true   # change a key for this run
npx factory steps run EX1_01_count_words --empty              # no config
npx factory steps run EX1_01_count_words                      # choose a station from a list
npx factory stations update-step-metadata                     # copy step names into station files
```

`--set key=value` can be repeated; the value is read as JSON (`true`, `2`, `"x"`) and
otherwise kept as text. The step really runs: anything it calls or writes happens. It gets a task shaped like the
Orchestrator's, with `local-` ids, so `attachDocument`, `attachReport` and the other attach
calls write to `temp/work_records/local-wr-…/` and never call the Orchestrator. The output is
saved to `temp/<slug>.json`, and the next local run reads every `temp/*.json` as
`step_outputs`, so steps chain. `.env` is loaded from the factory root.

## License

MIT
