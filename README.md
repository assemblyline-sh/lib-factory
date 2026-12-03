# @assemblyline/lib-factory

The runtime for [Assembly Line](https://assemblyline.sh) factories. A factory repo depends on
it to run a factory session: poll the orchestrator for station runs, run them, and report
back. It also provides `defineStation()`, station bins and workpieces, the conveyor, and the
bin and intake watchers.

## Install

```bash
npm install @assemblyline/lib-factory
```

Or pin a release tag from GitHub: `npm install github:assemblyline-sh/lib-factory#v0.44.0`.

## Env Vars

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ORCHESTRATOR_API_KEY` | Yes | — | Orchestrator API key (also identifies the org) |
| `ORCHESTRATOR_API_SECRET` | Yes | — | Orchestrator API secret |
| `FACTORY_LOCATION` | Yes | — | Where this factory session runs (sent as `X-Location`). The orchestrator dispatches only runs of stations on lines whose `location` matches; at most one session per org and location |
| `ORCHESTRATOR_URL` | No | `https://orchestrator.assemblyline.sh` | Orchestrator server URL; set `http://localhost:3000` for a local Orchestrator |
| `POLL_INTERVAL_MS` | No | `2000` | Polling frequency (ms) |

Path conventions are relative to `process.cwd()` (the factory repo root):

- Station bins: `temp/stations/{station}/{bin}/`
- Per-work-record scratch: `temp/work_records/{work_record_id}/`

## Exports

### Factory Session

| Function | Description |
|---|---|
| `startFactory({ stations, callerUrl })` | Start a factory session: the poll, run, report loop |
| `defineStation({ code, configSchema, execute })` | Define a station's handler; `configSchema` (Zod) validates and defaults its config |
| `discoverStations(dir)` | Find `<dir>/<CODE>__<name>/station.js` handlers, keyed by code (a path or a file URL) |
| `createStationHandler(definition)` | The handler a session calls with a task; for tests that run a station with a config |

### Conveyor and Station Triggering

A station names the bins it takes work from in its station file:

```json
{ "short_code": "EM2", "conveyor": { "from": "EM1/output/transaction" }, "config": { … } }
{ "short_code": "JB1", "conveyor": { "from": ["JB0a/output", "JB0b/output"] }, "config": { … } }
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
  when its config's `watch_path` (an inbox folder or file of raw input) is non-empty.

It warns at boot about stations nothing triggers, and refuses to start while a station file
at its location still has `steps` (the format before 0.41).

### Orchestrator Integration

| Function | Description |
|---|---|
| `attachDocument(work_record_id, title, content)` | Attach a supporting markdown document |
| `attachReport(work_record_id, content)` | Attach the final summary report |
| `attachFile(work_record_id, title, filepath)` | Attach a file from disk (Excel, PDF, CSV, PNG, JPEG; up to 10 MB) |
| `attachWorkpieces(work_record_id, workpieces)` | Report each workpiece's outcome (`done` or `failed`) |

### Template Rendering

| Function | Description |
|---|---|
| `renderLocal(import.meta.url, relative_path, data)` | Render an EJS template next to the station |

### Paths

| Function | Description |
|---|---|
| `bin(station, ...segments)` | Resolve a station bin path (auto-creates) |
| `workRecordFile(work_record_id, ...segments)` | Per-work-record file path (auto-creates parents) |

### Workpiece Helpers

| Function | Description |
|---|---|
| `listWorkpieces(bin_dir)` | The workpiece folders in a bin (each holds a `pointer.json`) |
| `processWorkpiece({ station, workpiece_id, work_record_id, body })` | 5-bin doing-bin contract: one workpiece through `doing/` to `output/` or `failed/` |
| `logEvent(wp, station, work_record_id, event, details?)` | Append a `{ts, station, wr, event, ...details}` line to `{wp}/log.jsonl` |
| `pooled(items, concurrency, fn)` | Run an async function over items with bounded concurrency |
| `stripFrontmatter(markdown)` | Strip YAML frontmatter |
| `countWords(text)` | Word count helper |

## Usage

A factory's entry point discovers its stations and starts the session and the watchers:

```javascript
import 'dotenv/config';
import { startFactory, startBinWatcher, discoverStations } from '@assemblyline/lib-factory';

const stations = await discoverStations(new URL('./stations', import.meta.url));

startFactory({ stations, callerUrl: import.meta.url });
startBinWatcher();
```

Each station's handler is `src/stations/<CODE>__<name>/station.js`. Other files in the folder
(templates, prompts, helpers) are not discovered. The folder's code must equal the handler's
`code`:

```javascript
// src/stations/EX1__fetch_data/station.js
import { defineStation, attachDocument } from '@assemblyline/lib-factory';
import { z } from 'zod';

export default defineStation({
  code: 'EX1',
  configSchema: z.object({ account_id: z.string() }),
  async execute(config, { work_record }) {
    const data = await fetchSomething(config.account_id);
    await attachDocument(work_record.id, 'Raw data', JSON.stringify(data, null, 2));
    return { row_count: data.length };
  },
});
```

The station's name, description, trigger, conveyor and `config` live in its station file,
`.orchestrator/stations/<CODE>__<name>.json`. A station file from before 0.41, with `steps` in
place of `config`, is refused: run `scripts/migrate-to-stations.js` from this repo in the
factory's root, then push its stations.

## Run a station locally

lib-factory ships a `factory` command. Every factory repo already has it after `npm install`,
and it always matches the lib-factory version the repo pins. Run it from the factory's root:

```bash
npx factory stations list
npx factory stations run EX1                       # with the config in its station file
npx factory stations run EX1 --set dry_run=true    # change a key for this run
npx factory stations run EX1 --empty               # no config
```

A run first moves the station's `conveyor.from` bins into its `input/`, as the factory
session's conveyor would, then runs its handler. `--set key=value` can be repeated; the value
is read as JSON (`true`, `2`, `"x"`) and otherwise kept as text. The station really runs:
anything it calls or writes happens. It gets a task shaped like the Orchestrator's, with
`local-` ids, so `attachDocument`, `attachReport` and the other attach calls write to
`temp/work_records/local-wr-…/` and never call the Orchestrator. The output is saved to
`temp/<CODE>.json`. `.env` is loaded from the factory root.

## License

MIT
