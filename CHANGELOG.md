# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.57.1] - 2026-12-16

### Fixed
- `ctx.eachWorkpiece` type-checks in a factory: a waiting row now carries the `wait` reason that
  `processWorkpiece` validated, so it matches `WorkpieceResult`. A factory's `tsc` failed on
  `each-workpiece.js` before. The rows at run time are unchanged.

## [0.57.0] - 2026-12-12

### Added
- Stations declare their outputs ([D9](docs/decisions/0009-stations-declare-their-outputs.md)):
  `task.station.outputs`, from the Orchestrator, lists each bin a station writes as
  `{ bin, type: 'conveyor' | 'end', description }`.
- The pre-start check: `startFactory` reads the location's definitions and exits 1, before its
  first poll, when the declared outputs disagree with the conveyors (a conveyor bin nobody takes
  from, an end bin someone takes from, a read of an undeclared bin, a malformed list). Stations
  with no `outputs` are skipped.
- `checkOutputs` and `outputsShapeProblems`, exported from the package and from
  `@assemblyline/lib-factory/check-outputs` (no runtime imports), for the Orchestrator's check
  on save.

### Changed
- A workpiece sent to a bin its station's `outputs` don't list fails into `failed/` with the
  reason. Stations without `outputs` are unchanged.

## [0.56.0] - 2026-12-12

### Added
- `runClaude(call)`: one structured call to the Claude Code CLI (`claude -p`) on the host's
  own login, for a station's model call. The user turn goes on stdin, `--json-schema` forces
  structured output, and the answer is validated again with the call's zod schema. Every call
  runs with `--setting-sources project`, `--strict-mcp-config`, `--no-session-persistence` and
  `--max-budget-usd`. By default it has no tools and runs from the temp folder. `tools`,
  `allowed_tools`, `add_dirs`, `permission_mode` and `cwd` give a call files to read or a repo
  clone to act in. The envelope is read even on a non-zero exit, and a failure is a
  `claude_failed:` error prefixed by `context_label`. It returns
  `{ data, cost_usd, usage, model, num_turns, permission_denials }`. The binary is
  `~/.local/bin/claude` unless `claude_bin` says otherwise. It replaces the four copies of
  this wrapper in factory-tech, factory-alex, factory-alex-mac and factory-srga.
- `userTurnWithImages(text, image_paths)`: a user turn that lists page images for the model to
  open with its Read tool, in page order.

## [0.55.0] - 2026-12-09

### Added
- `bin.json` marks a sub-bin. `bin()` writes it whenever it makes one, which is only
  `bin(station, 'output', sub_bin)`. A bin level holds workpieces or sub-bins and never
  both, as the method already says. A workpiece carries `pointer.json`; a sub-bin now
  carries `bin.json`. A reader can then tell what a whole level holds from one folder.
  The marker matters most for an empty sub-bin, which holds no other evidence of what it
  is. It is written only when missing, so repeat calls leave the folder's mtime alone.
- `listWorkpieceBatch(bin_dir, limit)`: the first `limit` workpieces in name order. It
  gives the same answer as `listWorkpieces(bin_dir).slice(0, limit)` and stops once it has
  them.
- `isSubBinDir(dir)`: true when a folder carries `bin.json`.
- `scripts/backfill-bin-json.mjs` marks sub-bins made before `bin.json` existed. It names
  what it would do and changes nothing until `--write`. A folder holding loose files is a
  stray, not a sub-bin, so it is left alone.

### Fixed
- A station run no longer lists every workpiece in its input bin to take a batch.
  `ctx.eachWorkpiece` used `listWorkpieces(...).slice(0, batch_size)`, which stats every
  folder in the bin. On a bin holding 177,323 workpieces that cost 9,688 ms before the run
  did any work. The same batch now takes 264 ms.

## [0.54.0] - 2026-12-09

### Added
- `hasWorkpiece(bin_dir)`: true when a bin holds at least one workpiece. It stops at the
  first one, so its cost does not grow with the bin.

### Fixed
- The bin-watcher no longer builds the whole workpiece list to ask whether a bin holds
  work. `binHasWorkpieces` listed and sorted every workpiece in the bin, then compared the
  length to zero. It now calls `hasWorkpiece`. On a factory holding 177,323 workpieces in
  one `input/` bin, one watch tick took 10,465 ms against a 10,000 ms interval, so the
  watcher never caught up and triggered late. The same tick now takes about 263 ms.

## [0.53.0] - 2026-12-05

### Removed (breaking)
- `enabled` on `defineStation`. Discovery skipped such a station, but the Orchestrator kept
  queuing its runs, which then failed as `Unknown station`. A station is turned off in the
  Orchestrator (`is_enabled`, D7). `defineStation` now throws when given `enabled`, naming
  `is_enabled`. No factory set it.

## [0.52.1] - 2026-12-05

### Fixed
- Importing the lib no longer moves `temp/stations` and `temp/work_records` into `.factory/`.
  In 0.52.0 a factory's tests or a script did, and on a machine with a synced copy of a factory
  running elsewhere, the next sync would have deleted that host's bins. The factory session
  (`startBinWatcher`, `startIntakeWatcher`, `startFactory`) and the `factory` command move them,
  first thing.
- The move merges into a `.factory/stations/` that holds only empty folders (a station module
  that calls `bin()` when it loads makes them before `startBinWatcher` runs), station by
  station; a station whose place holds files stays in `temp/`, with a warning.

## [0.52.0] - 2026-12-05

The runtime gets a folder, `.factory/` (simplify stage 9). Read by al-control 0.9.0 and
control-room 0.6.0 and later. Bump a factory together with its own code's paths: a station
that builds `temp/stations/…` by hand no longer finds its files.

### Changed (breaking)
- Everything the runtime writes is in `.factory/`: the definitions (`.factory/factory.json`,
  was `.orchestrator/factory.json`), the station folders (`.factory/stations/`, was
  `temp/stations/`), the work record copies (`.factory/work_records/`, was
  `temp/work_records/`) and the output of `factory stations run` (`.factory/runs/<CODE>.json`,
  was `temp/<CODE>.json`). The lib no longer writes to `temp/`. Add `.factory/` to the
  factory's `.gitignore`; `.orchestrator/` can go.

### Added
- When the lib is first imported, it moves `temp/stations` and `temp/work_records` into
  `.factory/` if `.factory/` doesn't have them yet, and logs each move. A factory's first start
  on 0.52 finds its bins and registries where it left them.

## [0.51.2] - 2026-12-04

### Fixed
- The bin and intake watchers skip a station that is turned off (`is_enabled: false`) or
  archived, even with `auto_drain_enabled` on, as the conveyor already did. They tried to run
  it every 10 s.

## [0.51.1] - 2026-12-04

### Fixed
- `factory stations run --help` says the config comes from the Orchestrator, not the old
  station file.

## [0.51.0] - 2026-12-04

Simplify stage 7, contract. Needs the Orchestrator from 2026-12-04, which returns only
`auto_drain_enabled`.

### Removed (breaking)
- `watch_enabled` is no longer read: a station runs on its own only with `auto_drain_enabled`.

## [0.50.0] - 2026-12-04

The Orchestrator owns station and line definitions (simplify stage 7). Needs the
Orchestrator from 2026-12-04 (auto_drain_enabled) and nothing in the factory: the station and
line files are no longer read.

### Changed (breaking)
- The factory session reads its lines (`GET /api/v1/lines?location=`) and their stations from
  the Orchestrator when `startBinWatcher` starts, retrying until it answers, instead of
  reading `.orchestrator/lines/` and `.orchestrator/stations/`. It writes what it read to
  `.orchestrator/factory.json`, a generated file: add `.orchestrator/` to `.gitignore`.
- `factory stations run` reads the station's config and conveyor from the Orchestrator.
- `watch_enabled` is read as `auto_drain_enabled`, falling back to the old name.
- An auto-drain station with neither a conveyor nor a `watch_path` is logged and skipped,
  instead of stopping the session; a location with no lines logs a warning.
- `scripts/check-intake.js` takes the station's config from `.orchestrator/factory.json`.

### Added
- A defined station with no handler in `src/stations/` is logged at start.

### Removed
- `src/utils/orchestrator-files.js` and the station-file check for `steps`.

## [0.49.0] - 2026-12-04

Isolated stations. Additive: a 0.48 station runs as before.

### Added
- `isolate: true` on `defineStation`: the factory session runs each run of the station in its
  own child process, so its CPU work or a crash can't stall or end the session and other
  stations. Opt-in; a station without it runs in-process as before.
- `discoverStations` sets `_path`, the station file's absolute path.

## [0.48.0] - 2026-12-04

The contract of simplify stage 6: a line head creates workpieces with `ctx.seed`. Every
factory in the workspace moved in 0.47.

### Removed (breaking)
- `ctx.attachWorkpieces`: `ctx.seed` and `ctx.eachWorkpiece` report their workpieces to the
  run themselves.

## [0.47.1] - 2026-12-04

### Fixed
- `ctx.seed` takes any `workpiece_id` that is a folder name: a space is fine (voice memo ids
  have one). Refused: empty, a path separator, a leading dot.

## [0.47.0] - 2026-12-04

The lib owns line-head intake (simplify stage 6, expand). Additive: a 0.46 station runs as
before.

### Added
- `ctx.seed(options, fn)`: a line head creates a workpiece in its `output/`. The lib keeps the
  intake registry (`temp/stations/<CODE>/intake-registry.jsonl`, one
  `{ workpiece_id, dedup_key, seeded_at }` line per item, plus `reason` on a skip), skips a
  `dedup_key` it has seen, numbers `<workpiece_prefix>-<N>` or takes `workpiece_id`, builds the
  folder out of sight (`output/.<id>/`), writes `pointer.json` from the `pointer` option, and
  renames it into `output/`. `fn` returning `{ skip: '<reason>' }` records the key without a
  workpiece. A throw fails that item (retried next run); a `StopError` is rethrown. Seeds run
  one at a time. Returns `{ status: 'seeded' | 'skipped' | 'seen' | 'failed' | 'limit', … }`.
- `config.max_seed_per_run`, when the station declares it: `ctx.seed` returns
  `{ status: 'limit' }` once that many are seeded.
- `ctx.cursor.get()` / `ctx.cursor.set(value)`: a line head's bookmark, in
  `temp/stations/<CODE>/cursor.json`, saved only when the run ends with no throw and no failed
  seed.
- When `execute` ends, even with a throw, the run reports every seeded workpiece as `done` and
  logs `[CODE] N seeded, M skipped, K seen, F failed`.
- Types: `SeedOptions`, `SeedResult`, `Cursor`.

## [0.46.0] - 2026-12-03

The contract of simplify stage 5: the step-era workpiece and attach API is gone. Every
factory in the workspace moved in 0.44 and 0.45.

### Removed (breaking)
- `processWorkpiece`: use `ctx.eachWorkpiece(fn)`.
- `attachReport`, `attachDocument`, `attachFile` and `attachWorkpieces` as imports: use
  `ctx.attachReport(content)` and the others, bound to the run.
- Local runs no longer recognise `local-` work record ids: `createStationHandler(definition,
  { local: true })` keeps attachments on disk.

### Added
- Types for station code: `StationContext`, `Workpiece`, `WorkpieceResult`.

## [0.45.0] - 2026-12-03

### Added
- A workpiece can wait: when `ctx.eachWorkpiece`'s `fn` returns `{ wait: '<reason>' }`, the
  `doing/` copy is discarded, the workpiece stays in `input/` untouched for a later run, and
  it isn't reported to the run. Its row has `status: 'waiting'`; `counts.waiting` counts
  them. Where waiting work should sit is an open question
  (`docs/issues/method-waiting-work-sits-in-input.md`), so this may change.

## [0.44.0] - 2026-12-03

The lib runs the workpiece loop (simplify stage 5, expand). Additive: nothing a 0.43
station does changes.

### Added
- A station's context carries the run's attach calls: `ctx.attachReport(content)`,
  `ctx.attachDocument(title, content)`, `ctx.attachFile(title, filepath)` and
  `ctx.attachWorkpieces(workpieces)`, each bound to the run's work record. The imported
  `attachX(work_record_id, …)` forms still work until every factory has moved.
- `ctx.eachWorkpiece(fn)`: takes up to `config.batch_size` workpieces from the station's
  `input/`, runs `fn(wp)` on each under the doing-bin contract with up to
  `config.concurrency` at once, moves each to `output/`, or `output/<sub_bin>/` when `fn`
  returns `{ sub_bin }`, and reports every workpiece to the run once. Returns
  `{ results, counts }`. A station declares `batch_size` and `concurrency` in its
  `configSchema`; without them `eachWorkpiece` throws.
- `wp` gives `id`, `dir`, `readJson`, `writeJson`, `readText`, `writeText` and `log`.
- `StopError`: thrown by a station that is itself broken (expired credentials). The batch
  stops, the workpiece stays in `input/`, what finished is reported, and the run fails as
  retryable. Any other error fails only its workpiece.

## [0.43.0] - 2026-12-03

The work record is the queue entry (simplify stage 4, phase 6). Needs an orchestrator that
accepts `work_record_id` (from 2026-12-03); the orchestrator accepts 0.42 until every
factory is on 0.43.

### Changed (breaking)
- A factory session reports a run's completion and failure by `work_record_id`, not
  `step_queue_id`.
- A task is `{ station: { code, config }, work_record: { id }, org_id }`; a station
  handler's context loses `step_queue_id`. Use `work_record.id`.

## [0.42.0] - 2026-12-03

Stations only: the step API and the station file format before 0.41 are gone. Run
`scripts/migrate-to-stations.js` in a factory (from this repo) before moving it to 0.42.

### Removed (breaking)
- `defineStep`, `createHandler`, `discoverSteps`, `createGetHandler`; `startFactory`'s
  `getHandler`. A session finds a run's handler by its station code only.
- `factory steps list|run` and `factory stations update-step-metadata`.
- The `step_slug` argument of `attachDocument` and `attachFile`.
- A task's `step` (the orchestrator still sends it until it contracts; it is ignored), and the
  `X-Exclude-Steps` poll header.

### Changed (breaking)
- A station file with `steps` in place of `config` is refused at startup and by
  `factory stations run`, with a message naming the migration script. `watch_path` and a
  local run's config are read from `config` only.

## [0.41.2] - 2026-12-03

### Fixed
- A line-head's `watch_path` is read from the station file's `config` (as 0.41 writes it), not
  only from `steps[0].config`. A migrated station with an inbox stopped the factory session at
  startup ("neither a conveyor nor a step0 watch_path").

## [0.41.1] - 2026-12-03

### Added
- `createStationHandler(definition)` is exported, for tests that run a station with a config
  (as `createHandler` does for a step).

## [0.41.0] - 2026-12-03

### Added
- `defineStation({ code, configSchema, execute })`: a station's handler, in
  `src/stations/<CODE>__<name>/station.js`, found by `code` (simplify stage 4).
  `discoverStations(dir)` imports each folder's `station.js` only and refuses a handler whose
  `code` doesn't match its folder. `startFactory({ stations, callerUrl })` runs them.
- `factory stations list` and `factory stations run <CODE>`. A local run first moves the
  station's `conveyor.from` bins into its `input/` (one conveyor pass), then runs it with
  the config in its station file (`config`, or its one step's) and any `--set` keys. The
  output goes to `temp/<CODE>.json`.

### Changed
- A factory session sends the codes of the stations it is running (`X-Exclude-Stations`), so
  a station never runs twice at once. Needs the orchestrator of 2026-12-03 or later.
- `attachDocument(work_record_id, title, content)` and `attachFile(work_record_id, title,
  filepath)`: the step slug is no longer needed.

### Deprecated
- `defineStep`, `discoverSteps`, `createGetHandler`, `startFactory({ getHandler })`,
  `factory steps list|run` and `factory stations update-step-metadata`. They still work in
  0.41 and go in the next minor.

## [0.40.0] - 2026-12-02

### Removed (breaking)
- The `lib-factory:move_files` step and the `moveFilesStep` export. A station names the bins
  it takes from in `"conveyor": { "from": … }` (0.39.0), and the session moves the work. A
  station file that still has the step stops the session at boot, naming the fix. A factory
  stops registering `moveFilesStep` in its `src/index.js` in the same change as this bump.
- A `watch_enabled` station no longer starts on work in an upstream bin: it starts when its
  own `input/` holds a workpiece, which the conveyor fills.
- `factory steps list` and `factory steps run` no longer include `lib-factory:move_files`.

### Changed
- `logEvent(wp, station, work_record_id, event, details?)` takes extra fields for the line
  (0.39.0 added them; now documented).

## [0.39.0] - 2026-12-02

### Added
- The conveyor as a station field. A station with `"conveyor": { "from": "EM0/output" }`
  (or a list of bins, sub-bins allowed) has its `input/` filled by the factory session every
  2 s: every ready workpiece moves, with no batch size and no work record. A workpiece changed
  in the last 5 s waits; one that fails to move is logged on itself and the rest go on; each
  move appends a `conveyed` line, with `from`, to the workpiece's `log.jsonl`. Disabled and
  archived stations are closed. A `watch_enabled` station with a conveyor starts when its
  `input/` has work. `startBinWatcher()` starts it; nothing to change in a factory.

### Changed
- A station still on a `lib-factory:move_files` step 0 works as before. A station with both a
  `conveyor` and that step fails at boot.

## [0.38.0] - 2026-12-02

### Removed (breaking)
- Scenarios: `factory steps run --scenario` (`-s`) and `.orchestrator/scenarios/` are gone,
  and the picker lists only stations. Run a step with its station's config (`--station`) or
  none (`--empty`).

### Added
- `factory steps run --set key=value`, repeatable: changes one top-level config key for that
  run. The value is read as JSON (`true`, `2`, `"x"`), else kept as text. `al-orc stations
  run --set` is spelt the same.

## [0.37.0] - 2026-12-02

### Removed (breaking)
- `{{env.X}}` and `{{step_slug.field}}` in step config are no longer filled in: config reaches
  the step as stored. Read env vars in step code; pass data between steps through workpiece
  files. `resolveConfig` is gone.
- Two-layer templates: `renderTemplate`, `initTemplates` and the factory `src/templates/`
  lookup. Use `renderLocal(import.meta.url, './name.md', data)`.
- `clearTemp`. The lib never deletes `temp/work_records/`; the factory prunes it.
- `getStepHandler` (dead). No longer exported, still used inside the lib: `validateEnv`,
  `isStepDefinition`, `runStepLocally`, `isLocalRun`, `workRecordDir`, `moveWorkpieces`,
  `isWorkpieceDir`, `cleanupOrphanedDoing`, `startIntakeWatcher` (`startBinWatcher` starts it).

### Changed
- A step logs its config once, as `[slug] Config: …`, instead of `Raw config` and
  `Resolved config`.
- `NODE_ENV` no longer changes anything in the lib.

### Fixed
- Docs: README usage passes `discoverSteps` a path string (a `URL` throws) and registers `moveFilesStep`; its `defineStep` example has the required `description` and a valid slug.
- Docs: `docs/architecture/` brought in line with the code:
  - attach-document and attach-report use the `defineStep` shape and the real local paths (`temp/work_records/<id>/`);
  - template-helpers says helpers exist only under `renderTemplate`, and fixes the blank-line loop with `-%>`;
  - temp-file-storage has the real path and says nothing calls `clearTemp`;
  - start-factory, handler-resolution, task-structure and package-overview describe discovery, the start-up order and the task without `item_snapshot`;
  - handler-resolution notes that `error.retryable` is not read.

## [0.36.3] - 2026-10-24

### Reverted
- Shutdown is back to what it was before 0.36.0: disconnect, then exit. Removed: waiting for a
  poll in flight (0.36.0, cut to 500 ms in 0.36.1), stopping the poll loop on shutdown, and
  disconnecting when the orchestrator closes the session (0.36.0). They served the
  orchestrator releasing a stopped session's claims, which is reverted too: restarts are out
  of scope for running steps side by side. The `v0.36.2` tag (a shutdown flag for
  `processWorkpiece`) was never published to npm and is superseded by this release.

## [0.36.1] - 2026-10-24

### Fixed
- Shutdown waits at most 500 ms for a poll in flight (was 3 s). pm2 sends `SIGKILL` 1.6 s
  after `SIGINT` by default, so a longer wait could stop the disconnect from leaving, and the
  orchestrator would not release the tasks still running.

## [0.36.0] - 2026-10-24

The version follows 0.2.2: the tags v0.3.0 to v0.35.0 on this repo are left over from
lib-worker, so this release takes the next free number.

### Changed
- A factory session runs tasks of different steps side by side. It starts each claimed task
  without waiting for it and keeps polling, so a long step (a multi-GB upload) no longer
  holds up every other station. A step still never runs two tasks at once: each poll sends
  the running slugs as `X-Exclude-Steps`. Requires the Orchestrator that reads that header
  (deployed 2026-10-24); an older one would hand out a second task of a running step.
- Shutdown waits for a poll in flight before disconnecting, and the session also disconnects
  when the orchestrator closes it, so the orchestrator puts the tasks still running back to
  `pending`.
- Error lines name the work record and step (`[Factory] wr:{id} [{slug}] error: ...`), and
  report errors name the task, since tasks now interleave in the log.

## [0.2.2] - 2026-10-19

### Fixed
- `ORCHESTRATOR_URL` defaults to `https://orchestrator.assemblyline.sh`, the same default as
  al-orc and factory-template's `.env.example` (was `http://localhost:3000`). Set it to
  `http://localhost:3000` to use a local Orchestrator.
- README: `attachFile(work_record_id, title, filepath, step_slug)` takes a path on disk, not a
  buffer and filename.

### Changed
- `CLAUDE.md` and the `bump-dependents` command no longer name local paths; dependents bump to
  the npm version. Test fixtures use example URLs.

## [0.2.1] - 2026-10-19

### Changed
- Published to npm as `@assemblyline/lib-factory`; the package ships `bin/`, `src/` and the
  docs only (`files` in package.json).
- The repo is public. Notes, docs and tests use generic names.

## [0.2.0] - 2026-10-19

### Added
- The `factory` command (`bin/factory.js`): `factory steps list`, `factory steps run <slug>`
  (`--station`, `--scenario`, `--empty`, or an arrow-key picker) and
  `factory stations update-step-metadata`. It replaces `al-factory`'s commands of the same
  names, and runs steps with the same copy of lib-factory the steps import.
- `runStepLocally()` and `isLocalRun()`: the local run and the `local-` id rule that makes
  attach calls skip the Orchestrator, in one file (`src/local-run.js`).
- A local run can run the shared `lib-factory:move_files` step, so a conveyor station's
  step 0 runs locally too.
- `dotenv` dependency, for the `factory` command's `.env` loading.

### Changed
- `watched-stations.js` reads `.orchestrator/` through the new shared readers in
  `src/utils/orchestrator-files.js`.

## [0.1.0] - 2026-10-19

First release as `@assemblyline/lib-factory`, forked from `@fob/lib-worker` 0.35.0. Entries
below 0.1.0 are the history of `@fob/lib-worker`.

### Changed
- **BREAKING:** package renamed to `@assemblyline/lib-factory`; installs from
  `github:assemblyline-sh/lib-factory`.
- **BREAKING:** `startWorker()` is `startFactory()`. The running process is a factory
  session; logs are prefixed `[Factory]`.
- **BREAKING:** `WORKER_LOCATION` is `FACTORY_LOCATION`.
- **BREAKING:** speaks the Assembly Line orchestrator protocol: endpoints `/api/factory/*`
  (poll, complete, failed, disconnect, attach-*), headers `X-Factory-User-Agent` and
  `X-Factory-Session`, and `?station=` on work-record queries. `X-Location` is unchanged.
- **BREAKING:** the conveyor step slug is `lib-factory:move_files`.
- `validateEnv()` takes no options; `startFactory()` takes `{ getHandler, callerUrl }`.
- Docs, JSDoc examples and the template helper notes use generic examples instead of
  finance ones.

### Added
- `LICENSE` (MIT).

### Fixed
- JSDoc types in `discover-steps.js` and `workpiece-station.js` no longer fail a factory's
  `npm run typecheck`.

### Removed
- **BREAKING:** the legacy item API (`findItemByExternalId`, `createItem`,
  `findOrCreateItem`) and `runProcess()`. Their orchestrator routes no longer exist; trigger
  runs through `/api/v1/stations/:id/run`.
- Passthrough and statements env vars, and docs for code that is no longer in this package.

## [0.35.0] - 2026-10-03

### Added
- **Intake watch for line-heads.** A `watch_enabled` station whose step 0 is not a conveyor can now declare a `watch_path` in its step 0 config — the inbox folder or file it drains. `startIntakeWatcher()` (`src/intake-watcher.js`) polls each one every 10 s and triggers a run when it is non-empty (a file larger than 0 bytes, or a folder with any entry not starting with `.`) and no run is in flight. A relative `watch_path` resolves against the worker root; a missing one logs a warning at boot and counts as no work. `startBinWatcher()` starts it, so workers need no code change. Polls rather than using `fs.watch`, which is unreliable on macOS and in iCloud folders.
- The startup warning now also flags a line-head that feeds a conveyor but has neither `schedule_enabled` nor `watch_enabled` — the gap that can leave a line's first station with no trigger. A standalone station that feeds nothing is still not flagged.

### Changed
- A `watch_enabled` station with neither a `move_files` step 0 nor a step 0 `watch_path` is still a boot error; the message now names both options.

## [0.34.0] - 2026-10-03

### Changed
- **BREAKING:** bins move workpieces only. A workpiece is a non-dot folder holding a `pointer.json`; the `move_files` conveyor and the bin-watcher now use the same test (`listWorkpieces()` in `files.js`), so the watcher only triggers on what the conveyor will move. Loose files, sub-bins (e.g. `output/extract/`) and folders without a pointer are left where they are.
- **BREAKING:** `move_files` loses its files mode. `mode`, `pattern` and `recursive` are gone and the config is strict: `mode: "files"`, `pattern` or `recursive` fails the step with a validation error rather than silently moving nothing. `mode: "directories"` is still accepted, and ignored, so existing station files keep working unchanged.
- **BREAKING:** removed `lib-worker:split_bundles` (`splitBundlesStep`). It split loose PDFs sitting in an `input` bin — the same loose-file model as files mode — and no station used it. A worker's `src/index.js` that imports `splitBundlesStep` must drop the import and its registration.
- **BREAKING:** `moveFiles()` is replaced by `moveWorkpieces({ source_dir, target_dir, batch_size })`; `listWorkpieces()` and `isWorkpieceDir()` are exported alongside it.

### Migration
- A line whose conveyors used files mode must move to workpiece folders before upgrading.
- Every workpiece must carry a `pointer.json`, or the conveyor won't move it and the watcher won't see it. A line that marks its workpieces with `bundle.json` only needs a `pointer.json` added before upgrading.
- Optional: drop `"mode": "directories"` from station files the next time they're pushed.

## [0.33.0] - 2026-09-05

### Changed
- **BREAKING:** the bin-watcher decides which stations are "at this location" through the station's **line**, not a per-station `location`. `watched-stations.js` loads `.orchestrator/lines/*.json` (`{ code, name, location }`, pulled by `fob-orc lines pull`), keeps the lines whose `location` equals `WORKER_LOCATION`, and then keeps only stations whose `line` code is in that set. Station files no longer carry `location` at all — the orchestrator dropped the column ([D3](../../apps/orchestrator.finopsbricks.com/docs/decisions/0003-lines-are-a-core-object.md)). A worker repo that has not been re-pulled has no `.orchestrator/lines/` and **fails at boot** with a message naming the command to run, rather than silently watching nothing. A station file with no `line` is likewise a boot error.

### Migration
- In every worker repo: bump to this version, then `fob-orc lines pull --all && fob-orc stations pull --all`, commit, restart.

## [0.32.0] - 2026-08-12

### Added

- Workers exit on a location conflict. The orchestrator now enforces one active session per `(org, location)` and refuses a second worker with `409 LOCATION_IN_USE`; the worker prints the orchestrator's message — which names the incumbent session and host — once, then exits 1. Retrying cannot succeed, so the previous behaviour would have logged the same refusal every poll interval forever. The exit code is deliberately non-zero: exiting 0 would have a process manager restart into an immediate re-refusal, spinning quietly, whereas a failing restart loop is a visible signal that the worker needs stopping or relocating.

## [0.31.0] - 2026-08-12

### Added

- Workers now announce a graceful shutdown. `SIGTERM`/`SIGINT` POST to `/api/worker/disconnect` before exiting, so the orchestrator ends the session immediately instead of leaving it `active` until the 5-minute expiry sweep notices. This matters because a location may only have one active worker session: without it, a restarted worker is refused by its own stale session for up to five minutes. Best-effort by design — 3s timeout, all errors swallowed, so shutdown can never hang on an unreachable orchestrator.
- Workers honour an orchestrator-closed session. When a poll response carries `session_closed`, the worker stops polling and exits 0 — a process manager may then restart it, and it registers a fresh session. This is what lets the orchestrator free a location or remotely stop a worker. Requires an orchestrator new enough to send the field; older ones simply never do, so behaviour is unchanged against them.

## [0.30.1] - 2026-07-15

### Fixed

- `processWorkpiece()` now clears any existing `doing/` and `done/` directory before writing into it, matching the overwrite behavior `output/` and `failed/` already had. Previously a manual retry of a workpiece that had already completed once threw `ENOTEMPTY` renaming `input/` → `done/` (since a prior successful run's `done/{workpiece_id}` still existed), misfiling the retry as a station failure. A stranded `doing/` copy from a crash mid-run is now also blown away on the next attempt instead of merging via `cpSync`.

## [0.28.0] - 2026-06-18

### Added

- `attachWorkpieces(work_record_id, workpieces)` — voluntary worker → orchestrator call that records the per-workpiece outcome map on a WR. The map is `workpiece_id → "done" | "failed"`; the orchestrator derives `done_count` / `failed_count` and stores all three. Modelled on `attachReport` / `attachDocument`. Steps build the map from their own knowledge (a `seeded` list for line-heads, a `results` array for body stations) and call this once before `attachReport`. Empty `{}` is valid and represents a no-op run.

### Removed

- **Breaking:** `workpieceOutcomes(station, pending)`. Bin-walking helper from 0.27.0 — replaced by `attachWorkpieces` plus per-step explicit map building. The previous design (nesting `workpieces` inside step `output` and letting the orchestrator lift it) is gone; steps now report directly to a dedicated endpoint.

## [0.27.0] - 2026-06-18

### Added

- ~~`workpieceOutcomes(station, pending)`~~ — **superseded in 0.28.0.** Bin-walking helper that classified workpieces into a `Record<string, "done"|"failed">` by walking `done/` and `failed/`. Replaced by per-step explicit map building plus `attachWorkpieces`.

## [0.26.0] - 2026-06-18

### Added

- `wr` (work record id) is now recorded on every `log.jsonl` event emitted by `processWorkpiece` and `logEvent`. This lets a workpiece's log answer "which WR processed this transition?" — previously only timestamp and station were recorded, so the WR side of the linkage required matching by inference. Older log lines without `wr` remain valid; readers should treat missing `wr` as unknown.

### Changed

- **Breaking:** `logEvent(wp, station, event)` → `logEvent(wp, station, work_record_id, event)`. All callers must thread the WR id through.
- **Breaking:** `processWorkpiece({ station, workpiece_id, body })` → `processWorkpiece({ station, workpiece_id, work_record_id, body })`. The new arg is passed to the three auto-emitted lifecycle events. Steps read `work_record.id` from their step context and forward it.

## [0.25.0] - 2026-06-06

### Added

- `processWorkpiece` failure capture now writes a structured `error.json` alongside `error.txt` in the failed bin. Any enumerable own properties attached to the thrown Error (e.g. `status`, `statusText`, `headers`, `body`, `cause`) are serialized — making upstream-API failures self-diagnosable. Full body lives in `error.json`; `error.txt` carries a 500-char-truncated preview.

### Changed

- `error.txt` format: now `failed_at`, `Name: message`, one line per extra field, then stack. Previously duplicated the message line above the stack — V8's `err.stack` already begins with `Name: message`, so the duplicate is now stripped.

## [0.24.0] - 2026-06-06

### Added

- **Workpiece Mode** — 5-bin doing-bin contract for stations that process items with per-item bodies. New helpers:
  - `processWorkpiece({ station, workpiece_id, body })` — wraps the body in input → doing → mutate → output/done on success, or input → failed with log overlay on error
  - `logEvent(wp, station, event)` — append one event to `{wp}/log.jsonl`; auto-emitted as `station_started` / `station_complete` / `station_failed` by `processWorkpiece`
  - `cleanupOrphanedDoing()` — discards stranded `doing/{wp}/` directories from a prior crashed run; called automatically by `startWorker` at boot
- General step-authoring helpers, hoisted from worker repos:
  - `pooled(items, concurrency, fn)` — bounded-concurrency async pool, preserves input order
  - `stripFrontmatter(md)` — strip leading YAML frontmatter block
  - `countWords(text)` — whitespace-split word count

### Changed

- `bin()` JSDoc lists `'doing'` as an allowed bin type alongside the prior four
- `startWorker` now runs `cleanupOrphanedDoing()` at boot before the polling loop (no-op when no `doing/` bins exist)

## [0.23.0] - 2026-05-31

### Added
- `recursive` option for `moveFiles()` and `lib-worker:move_files` step — walks subdirectories and flattens files into target using `__` separator (e.g., `vendor-a/file.pdf` → `vendor-a__file.pdf`)

### Fixed
- `bin()` now accepts arbitrary depth segments — `source_bin: "CD2/output/PO"` was silently dropping the third segment and reading from `CD2/output/` instead
- `move_files` step passes all bin path segments through to `bin()` via rest destructuring

## [0.22.0] - 2026-05-29

### Added
- Multi-source moves in `lib-worker:move_files` step — `source_bin` now accepts an array of bins to merge files from multiple sources into one target
- Test suite for `move_files` step (file mode, directory mode, multi-source mode)

### Fixed
- `move_files` step defaults to `attachDocument` instead of `attachReport`
- `split_bundles` step defaults to `attachDocument` instead of `attachReport`

## [0.21.1] - 2026-05-29

### Fixed
- `moveFiles` directory mode now merges into existing target directories instead of failing with `ENOTEMPTY` — enables two `move_files` steps to move same-named bundles to the same target

### Added
- Test suite for `moveFiles` (file and directory modes)

## [0.21.0] - 2026-05-29

### Changed
- **BREAKING**: Bin layout migrated from flat `temp/work_area/{station}_{type}/` to nested `temp/stations/{station}/{type}/`
- **BREAKING**: `move_files` config format changed from `"HI1_output"` to `"HI1/output"` — all process definitions must update `source_bin`/`target_bin` values
- `parseBin()` now splits on `/` instead of last underscore
- Internal constant renamed from `WORK_AREA` to `STATIONS`

## [0.20.0] - 2026-05-23

### Removed
- Statements API client extracted to `@fob/lib-worker-statements`
- Passthrough API client removed (no consumers)
- Email utilities extracted to `@fob/lib-worker-email` — `sendEmail`, `sendEmailToMultiple`

## [0.19.0] - 2026-05-23

### Removed
- AI/LLM utilities extracted to `@fob/lib-worker-ai` — `createModel`, `generateStructured`, `extractDocument`, `renderPrompt`, `extractJsonFromText`, `generateText`, `Output`, `tool`
- Removed `ai` and `@openrouter/ai-sdk-provider` dependencies

## [0.18.0] - 2026-05-22

### Added
- `split_bundles` shared step (`lib-worker:split_bundles`) — splits a PDF bundle into individual page PDFs using qpdf. Requires `qpdf` binary on the host.

## [0.17.0] - 2026-05-22

### Changed
- `move_files` step slug renamed to `lib-worker:move_files` — library steps now namespace their slugs with `lib-name:` prefix for clarity in process definitions

## [0.14.0] - 2026-05-21

### Added
- Worker User-Agent and session support — workers now send structured `User-Agent` and `X-Session-ID` headers to orchestrator during polling
- `buildUserAgent()` utility for constructing standardized user agent strings
- Export `moveFiles` from file utilities

### Changed
- Updated architecture documentation for location-based routing

## [0.13.0] - 2026-05-21

### Added
- AI/LLM structured generation utilities (`generateStructured`, `extractDocument`, `createModel`, `renderPrompt`, `extractJsonFromText`) — consolidates duplicated code from worker repos
- New dependencies: `ai`, `@openrouter/ai-sdk-provider`

### Changed
- Renamed `STEP_PREFIX` env var to `WORKER_LOCATION`
- Renamed `X-Step-Prefix` poll header to `X-Location`
- Config resolver uses first-dot parsing instead of slash-based prefix matching

## [0.12.0] - 2026-05-20

### Removed
- `WORKER_TYPE` env var and `X-Worker-Type` poll header — worker type is no longer sent to orchestrator

## [0.6.1] - 2026-03-07

### Fixed
- `attachDocument` and `attachReport` skip remote POST for local CLI runs (`fob steps run`) to avoid noisy 404 errors

## [0.6.0] - 2026-03-02

### Added
- Rules API endpoints in txn client: `createRule`, `getRule`, `getRules`, `updateRule`, `runRule`

### Changed
- Migrated worker authentication from shared secret to per-org API keys
- Replaced `WORKER_SECRET` env var with `ORCHESTRATOR_API_KEY` and `ORCHESTRATOR_API_SECRET`
- Replaced `WORKER_ORG` env var with `STEP_PREFIX`
- Auth headers changed from `Authorization: Bearer` to `api-key`/`api-secret` headers
- Worker poll header changed from `X-Worker-Org` to `X-Step-Prefix`

## [0.5.0] - 2026-03-02

### Added
- `resolveConfig()` utility for resolving template variables in step configs — supports `{{env.VAR_NAME}}` for environment variables and `{{step_slug.field.path}}` for previous step outputs
- Exported `resolveConfig` from main package index

### Changed
- `createHandler()` now automatically resolves config templates before input validation using `resolveConfig`

## [0.4.1] - 2026-02-24

### Added
- Export `createHandler` for test usage

## [0.4.0] - 2026-02-24

### Added
- `defineStep()` factory function for declarative step definitions with Zod schema validation
- `isStepDefinition()` helper to check if a value is a step definition
- `createHandler()` function that wraps step definitions with automatic input/output validation
- `getStepHandler()` function for registry lookup with step definition enforcement
- New dependencies: `zod` and `zod-to-json-schema` for schema validation

### Fixed
- Temp filename handling in `attachDocument` - sanitized step slugs to avoid subdirectory issues and simplified filenames to just use the title

### Changed
- Updated architecture documentation for task structure, handler resolution, and document attachment

## [0.3.0] - 2026-02-16

### Changed
- Renamed `step_type` to `slug` in task handling (breaking change for task interface)
- Updated `getHandler` to receive `slug` instead of `step_type`

### Added
- JSDoc `@typedef` for `Task` object in main exports

## [0.2.0] - 2026-02-07

### Added
- Worker polling loop (`startWorker`) for process engine workers
- Orchestrator integration (`attachDocument`, `attachReport`, `clearTemp`)
- Txn app API client with auto-pagination support
- Passthrough API client for external service calls
- EJS-based template rendering system with two-layer templates
- Comprehensive architecture documentation (18 docs)

### Changed
- Refined template renderer implementation

### Removed
- Balance calculator utilities (moved to worker repos)
- Report generator utilities (consolidated elsewhere)
- Sample report templates (no longer needed in shared lib)
