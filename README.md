# @assemblyline/lib-factory

The runtime for [Assembly Line](https://assemblyline.sh) factories. A factory repo depends on
it to run a factory session: poll the orchestrator for station runs, run them, and report
back. It also provides `defineStation()`, station bins and workpieces, the conveyor, and the
bin and intake watchers.

## Install

```bash
npm install @assemblyline/lib-factory
```

Or pin a release tag from GitHub: `npm install github:assemblyline-sh/lib-factory#v0.46.0`.

## Env Vars

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ORCHESTRATOR_API_KEY` | Yes | — | Orchestrator API key (also identifies the org) |
| `ORCHESTRATOR_API_SECRET` | Yes | — | Orchestrator API secret |
| `FACTORY_LOCATION` | Yes | — | Where this factory session runs (sent as `X-Location`). The orchestrator dispatches only runs of stations on lines whose `location` matches; at most one session per org and location |
| `ORCHESTRATOR_URL` | No | `https://orchestrator.assemblyline.sh` | Orchestrator server URL; set `http://localhost:3000` for a local Orchestrator |
| `POLL_INTERVAL_MS` | No | `2000` | Polling frequency (ms) |

Everything the runtime writes is in `.factory/`, relative to `process.cwd()` (the factory repo
root). It's generated: add `.factory/` to the factory's `.gitignore`, and don't sync it between
machines; it belongs to the host that runs the factory.

- `.factory/factory.json`: the definitions the session read at start
- `.factory/stations/{station}/`: the station's bins (`input/`, `doing/`, `output/`, `done/`,
  `failed/`), its intake registry and cursor, and any file the station keeps there
  (`bin(station, …)` gives the path)
- `.factory/work_records/{work_record_id}/`: a local copy of everything a run attached
- `.factory/runs/{CODE}.json`: the output of `factory stations run`

`temp/` is the factory's own scratch; the lib doesn't write there. Since 0.52, the factory
session (`startBinWatcher`, `startIntakeWatcher`, `startFactory`) and the `factory` command
first move a `temp/stations` or `temp/work_records` left by an older version into `.factory/`.
Run them only on the host that runs the factory: on a machine that holds a synced copy of its
`temp/`, the move would make the next sync delete the host's bins.

## Exports

### Factory Session

| Function | Description |
|---|---|
| `startFactory({ stations, callerUrl })` | Start a factory session: the poll, run, report loop |
| `defineStation({ code, configSchema, execute, isolate })` | Define a station's handler; `configSchema` (Zod) validates and defaults its config; `isolate: true` runs each run in its own process |
| `discoverStations(dir)` | Find `<dir>/<CODE>__<name>/station.js` handlers, keyed by code (a path or a file URL) |
| `createStationHandler(definition)` | The handler a session calls with a task; for tests that run a station with a config |

### Conveyor and Station Triggering

A station names the bins it takes work from in its `conveyor`, set in the Orchestrator
(`al-orc stations edit EM2 --from EM1/output/transaction`):

```json
{ "short_code": "EM2", "conveyor": { "from": "EM1/output/transaction" }, "config": { … } }
{ "short_code": "JB1", "conveyor": { "from": ["JB0a/output", "JB0b/output"] }, "config": { … } }
```

Start `startBinWatcher()` alongside `startFactory()`. When it starts, it reads the lines at
this session's location (`FACTORY_LOCATION`) and their stations from the Orchestrator, retrying
until it answers, writes them to `.factory/factory.json`, and runs:

- **the conveyor**, every 2 s: each finished workpiece in a `from` bin moves into the
  station's `input/`, with no work record and no batch size. A workpiece changed in the last
  5 s waits; one that fails to move is logged on itself and the rest move; each move appends
  a `conveyed` line, with `from`, to its `log.jsonl`. Disabled and archived stations get
  nothing.
- **the triggers**, every 10 s, for `auto_drain_enabled` stations with no run in flight: a
  station with a conveyor starts when its `input/` holds a workpiece; a line-head starts
  when its config's `watch_path` (an inbox folder or file of raw input) is non-empty.

It warns at boot about stations nothing triggers and stations with no handler in
`src/stations/`. Definitions are read once: a change to `from`, `auto_drain_enabled`, a
line-head's `watch_path`, a line's location, or a new or archived station takes effect when the
session restarts (the Orchestrator warns so when it is saved). Config, cron and `is_enabled`
are the Orchestrator's and take effect at once.

al-control and control-room read `.factory/factory.json` to show the location's lines.

### The station context

`execute(config, ctx)` gets the run's context. Its attach calls are bound to the run:

| On `ctx` | Description |
|---|---|
| `work_record.id`, `org_id`, `station.code` | Which run this is |
| `eachWorkpiece(fn)` | Work through a batch of the station's `input/` (below) |
| `seed(options, fn)` | A line head creates a workpiece in its `output/`; the lib keeps its intake registry (below) |
| `cursor.get()`, `cursor.set(value)` | A line head's bookmark in its source, saved when the run ends cleanly (below) |
| `attachReport(content)` | Attach the run's summary report (markdown) |
| `attachDocument(title, content)` | Attach a supporting markdown document |
| `attachFile(title, filepath)` | Attach a file from disk (Excel, PDF, CSV, PNG, JPEG; up to 10 MB) |

`eachWorkpiece` and `seed` report their workpieces to the run themselves.

### Working through workpieces

```javascript
const { results, counts } = await ctx.eachWorkpiece(async (wp) => {
  const text = wp.readText('document.txt');
  if (!text.trim()) throw new Error('Empty document');   // this workpiece → failed/
  wp.writeJson('result.json', { words: countWords(text) });
  return { sub_bin: 'counted', words: countWords(text) }; // → output/counted/
});
```

- **The batch:** up to `config.batch_size` workpieces from `input/`, in name order, with up to
  `config.concurrency` at once. Declare both in the station's `configSchema`;
  `eachWorkpiece` throws without them.
- **Each workpiece** runs in `doing/`. `wp` gives `id`, `dir`, `readJson`, `writeJson`,
  `readText`, `writeText` (names relative to `wp.dir`) and `log(event, details)`, which
  appends to its `log.jsonl`.
- **What `fn` returns** decides where it goes:
  - nothing, or no `sub_bin`: `output/`; `{ sub_bin: 'x' }`: `output/x/`. The input goes to `done/`.
  - `{ wait: '<reason>' }`: it stays in `input/`, untouched, for a later run, and isn't
    reported. Where waiting work should sit is
    [an open question](docs/issues/method-waiting-work-sits-in-input.md).
  - a throw: `failed/`, with `error.txt` and `error.json`. The rest of the batch carries on.
  - `throw new StopError(message)`: the station itself is broken (expired credentials). The
    batch stops, that workpiece stays in `input/`, what finished is reported, and the run
    fails as retryable.
- **It returns** `results`, one row per workpiece (`{ ...what fn returned, workpiece_id,
  status: 'done' | 'waiting' }` or `{ workpiece_id, status: 'failed', error }`), and
  `counts`, `{ done, failed, waiting, sub_bins: { x: n } }`. The station renders its own
  report from them.

### Creating workpieces (a line head)

```javascript
for (const msg of await listEmails(config)) {
  const result = await ctx.seed({
    dedup_key: msg.message_id,          // what makes it "the same one"
    workpiece_prefix: 'em',             // em-1, em-2…; or workpiece_id: '<named by the station>'
    pointer: { subject: msg.subject },  // more fields for pointer.json
  }, async (wp) => {
    if (isNewsletter(msg)) return { skip: 'newsletter' };
    wp.writeText('body.md', await fetchBody(msg));
  });
  // result: { status: 'seeded', workpiece_id } | { status: 'skipped', reason } | { status: 'seen' }
  //       | { status: 'failed', error } | { status: 'limit' }
}
```

- **The registry**, `.factory/stations/<CODE>/intake-registry.jsonl`, has one line per item taken
  in: `{ workpiece_id, dedup_key, seeded_at }`, plus `reason` and `workpiece_id: null` on a
  skip. A `dedup_key` already in it returns `seen` without calling `fn`. Only the lib writes
  it; another station may read it. Without `dedup_key`, nothing is recorded (one snapshot per
  run, named by date).
- **The id:** `workpiece_prefix` numbers `<prefix>-<N>`, one past the highest in the registry
  (needs `dedup_key`); `workpiece_id` is the station's own. An id already in `output/` fails.
- **The folder** is built out of sight in `output/.<id>/`; the lib writes `pointer.json`
  (`{ workpiece_id, dedup_key, seeded_at, ...pointer }`; the station never writes it), logs
  `workpiece_created`, renames it into `output/` and then appends the registry line.
- **`fn` returning `{ skip: '<reason>' }`** drops the folder and records the key, so the item
  is judged once. **A throw** drops the folder and records nothing: the next run tries it again.
  **`throw new StopError(message)`** stops the run, which reports what was seeded and fails
  as retryable.
- **`config.max_seed_per_run`**, when the station declares it: once that many are seeded,
  `seed` returns `limit` and does nothing. Skips and seen items don't count.
- Seeds run one at a time. When `execute` ends, even with a throw, the run reports every
  seeded workpiece as `done` and logs `[CODE] N seeded, M skipped, K seen, F failed`.

`ctx.cursor` keeps where the line head got to in its source (a timestamp, a page token), in
`.factory/stations/<CODE>/cursor.json`. `get()` returns it (null at first); `set(value)` is saved
only when the run ends with no throw and no failed seed, so a window with a failure in it is
read again. A line head with a cursor gives every seed a `dedup_key`, so items read again are
`seen`.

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
| `StopError` | Throw it from `eachWorkpiece`'s or `seed`'s `fn` when the station itself is broken |
| `listWorkpieces(bin_dir)` | The workpiece folders in a bin (each holds a `pointer.json`) |
| `logEvent(wp, station, work_record_id, event, details?)` | Append a `{ts, station, wr, event, ...details}` line to `{wp}/log.jsonl` (`wp.log(event, details)` does it for the workpiece `fn` works on) |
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
// src/stations/EX1__count_words/station.js
import { defineStation, countWords, renderLocal } from '@assemblyline/lib-factory';
import { z } from 'zod';

export default defineStation({
  code: 'EX1',
  configSchema: z.object({
    batch_size: z.number().int().positive().default(10),
    concurrency: z.number().int().positive().default(1),
  }),
  async execute(config, ctx) {
    const { results, counts } = await ctx.eachWorkpiece(async (wp) => {
      const words = countWords(wp.readText('document.txt'));
      if (words === 0) throw new Error('Empty document: nothing to count');
      wp.writeJson('result.json', { words });
      return { words };
    });
    await ctx.attachReport(renderLocal(import.meta.url, './report.md', { results }));
    return { done_count: counts.done, failed_count: counts.failed };
  },
});
```

### Isolated stations

A factory session runs every station in one Node process, so a station that keeps the CPU
busy (parsing a large file in JavaScript, a synchronous `execFileSync`) pauses the session
while it computes: other stations, the poll and its heartbeat, the conveyor and the watchers.
A crash in one station ends the session.

A station that sets `isolate: true` runs each run in its own child process:

```javascript
export default defineStation({ code: 'PD1', isolate: true, async execute(config, ctx) { … } });
```

The session still claims the run and reports it; the child imports the station, runs the
same handler with the same `ctx`, and exits. Its CPU work blocks only itself, and a crash ends
only the run, reported as a retryable failure (`Isolated run ended without a result (exit
code 3)`). Each isolated run starts Node and imports the station's dependencies (a few hundred
ms), and module-level caches start empty on every run. Local runs (`factory stations run`)
always run in-process.

The station's name, description, triggers, conveyor and `config` live in the Orchestrator;
change them in its UI or with `al-orc stations edit`.

## Run a station locally

lib-factory ships a `factory` command. Every factory repo already has it after `npm install`,
and it always matches the lib-factory version the repo pins. Run it from the factory's root:

```bash
npx factory stations list
npx factory stations run EX1                       # with its config from the Orchestrator
npx factory stations run EX1 --set dry_run=true    # change a key for this run
npx factory stations run EX1 --empty               # no config
```

A run reads the station's config and conveyor from the Orchestrator (the factory's `.env` has
the key), so it uses the config a dispatched run would. It first moves the station's `conveyor.from` bins into its `input/`, as the factory
session's conveyor would, then runs its handler. `--set key=value` can be repeated; the value
is read as JSON (`true`, `2`, `"x"`) and otherwise kept as text. The station really runs:
anything it calls or writes happens. It gets a task shaped like the Orchestrator's, with
`local-` ids, and a context whose `ctx.attachReport` and other attach calls write to
`.factory/work_records/local-wr-…/` and never call the Orchestrator. The output is saved to
`.factory/runs/<CODE>.json`. `.env` is loaded from the factory root.

## License

MIT
