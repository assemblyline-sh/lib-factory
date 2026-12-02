# Simplify 4: Remove steps

## Status: IN PROGRESS
## Priority: P2: the step is an abstraction from the process era that no station needs now
## Bet: assembly-line-public

A station has one handler and one config, not a `steps` array. The handler is found by the
station's code. The orchestrator runs a station as one task, and the step timeline, step
editor and per-step outputs go away. The work record becomes what a factory session claims,
replacing the step queue. Part of [the spine](spine.md); needs stage 3.

Standards read: `principles/solve-problems-you-have-seen.md`, `git-workflow/wip-files.md`,
`git-workflow/decision-records.md`, `git-workflow/job-queue-pattern.md`.

---

## Problem Statement

Steps date from when a station was a "process" of several shared steps. After stage 3 removed
the conveyor step, every station except five has exactly one step. The step layer still costs:

- **Naming written six times over.** A station's code appears in:
  - the station file name
  - `short_code`
  - the step folder
  - the step file name
  - the slug
  - the `NN` order number, which must match the array order by hand
- **Name and description in two places.** They live in `defineStep()` and in station JSON;
  `factory stations update-step-metadata` exists only to copy them across.
- **Orchestrator machinery:**
  - `steps` JSONB and `steps_snapshot`
  - step chaining (`stationStepComplete` queues the next step)
  - `step_outputs` keyed by slug, plus the step output tabs
  - `X-Exclude-Steps`
  - `step_slug` on supporting documents
  - the drag-sortable step editor, `StationStepsCard`, `TimelineSteps`, `StepsPopover`
    (the Stations page graph lists steps in `StationNode` through it: drop the list and keep
    the graph working; its rethink is the orchestrator's `docs/wip/line-visualisation.md`)
- **A step-queue row copies its work record.** With one task per run, the row's status,
  timestamps, error, output and factory session are all on the work record too (the output
  is stored twice today: the row's `output` and the record's `step_outputs`). Only
  `claimed_at`, `retry_count`, `location` and the row lock are the queue's own.
- **`outputSchema` is never read.** All 101 step files define it; it only validates a return
  value nothing downstream reads.
- **The 5 multi-step stations run a fixed sequence anyway:**
  - chisel `BK-BR0`: read, propose, apply
  - chisel and vrudhijain `BK-OD0`: read, build, publish
  - chisel and vrudhijain `BK-LS1`: sync accounts, post transactions

## Decisions (settled 2026-12-02)

1. **"Step" leaves the vocabulary.** Gone from the code, the method, the site and the
   workspace CLAUDE.md. The method says "the station's work" or "its handler".
2. **`defineStation` now.** Stage 7 adds fields to the same call, so the 101 files are
   rewritten once. Until then station JSON holds name and description.
3. **The work record is the claimable unit.** A session claims a work record; the step-queue
   table goes. This stays even if stage 8 never happens (API and webhook triggers must keep
   working through the orchestrator). Done as its own phase (phase 6), after the step removal
   runs, so a claim bug is told apart from a step-removal bug.
4. **A merged station is one handler; a retry reruns all of it.** All five are safe to rerun:
   read and build parts only write `temp/stations/<S>/run/*.json`, `BK-BR0` apply re-reads
   Zoho before each write, publish overwrites. The docs add: a station must be safe to rerun.
5. **Merged config is flat.** One object with every part's keys; the handler passes each
   helper what it needs. Check no keys clash before merging.
6. **One report per run; documents lose `step_slug`.** A work record already holds one
   report (`BK-BR0` apply's report replaces propose's today). `attachDocument(work_record_id,
   title, content)` drops the slug; old documents keep theirs, unused.
7. **The orchestrator's storage changes now.** Stage 7 keeps the orchestrator storing each
   station's config (only the writer changes, to registration on start), so nothing here is
   redone. `steps` → `config`, `steps_snapshot` → `config_snapshot`, `step_overrides` →
   `config_overrides`, `step_outputs` → `output`; old work records are migrated.
8. **Handlers are found by `code`, not by folder name.** `defineStation({ code: 'EM1', … })`,
   as `slug` was. The folder name is for people; discovery refuses to start when a folder
   `EM1__…` holds a `station.js` with a different `code`.

## Proposed Solution

**Station JSON (until stage 7):** `steps` becomes `config`.

```json
{ "short_code": "EM1", "line": "EM", "name": "classify_email", "description": "…",
  "conveyor": { "from": "EM0/output" }, "config": { "batch_size": 50, "concurrency": 3 } }
```

**Code:** one folder per station, one handler file.

```
src/stations/EM1__classify_email/
├── station.js        export default defineStation({ code: 'EM1', configSchema, execute })
├── report.md
└── classify-email.prompt.md
```

- **Config.** `configSchema` (today's `inputSchema`) stays.
- **Output.** `outputSchema` goes; whatever `execute` returns is stored as the run's output.
- **Shared handlers.** srga's DP steps, shared across two lines: each station's file calls a
  shared function in `src/utils/`.
- **Merging.** The 5 multi-step stations become one `execute` calling their parts in order.

**Orchestrator:** a run is one task.
- The decision 7 renames; the step queue holds one row per run until phase 6.
- Exclusions are by station code.
- The station page shows the config; the work-record page shows one output.
- Phase 6: the poll claims a `queued` work record (`claimed_at`, `retry_count`, `location`
  move onto it); the step-queue table is dropped.

**CLI:** `factory steps list|run` becomes `factory stations list|run <CODE>`;
`update-step-metadata` goes. A local station run first runs `conveyOnce` for that station
(its `conveyor.from` into its `input/`, logging `conveyed`), then the handler; the chaining of
step outputs through `temp/<slug>.json` goes.

## Second-order impacts

- **Old work records** have `steps_snapshot` and `step_outputs`; the migration folds each into
  `config_snapshot` and `output` (a one-step record's only output; a multi-step record keeps
  its outputs keyed by slug inside `output`).
- **Supporting documents** lose `step_slug`; 6 factory files pass one.
- **`isLocalRun` and local runs** key on step slugs; switch to station codes.
- **Local runs convey first (gap from stage 3).** Then re-check claim 19 in
  `apps/assemblyline.sh/docs/positioning/claims.md` (marked stale), the home page line
  "runs lines on your machine with no account" (`src/app/(site)/page.jsx:87`) and the
  template's EX walk-through.
- **Tests in factories** that import step files by path all move.
- **Watch and in-flight checks** are already per station; no change.
- **Stage 8 is not agreed.** Phase 6 makes the work-record claim the long-term dispatch path.

## Implementation Phases

### Phase 1: Decide ✅
- [x] Settle the decisions above.

### Phase 2: Merge the multi-step stations 🚧
- [x] chisel `BK-BR0`, `BK-OD0`, `BK-LS1`; vrudhijain `BK-OD0`, `BK-LS1`: one step each, in
      today's model (chisel `fab5513`, vrudhijain `6eaf83d`). The earlier parts are functions
      in `src/utils/` (`bank/read-books.js`, `bank/propose.js`, `ops-dashboard/read-books.js`,
      `ops-dashboard/build-widgets.js`, `ledger/sync-accounts.js`); the last part is the step.
      BK-LS1's account summary now passes in memory; BK-BR0's unused propose report is gone.
      Pushed by id, both sessions restarted. Every station has exactly one step.
- [x] Dry runs (`--set dry_run=true`): BK-BR0 and both BK-LS1 complete with the right reports.
- [ ] BK-OD0 (both orgs) fails in its read part, as the old `BK-OD0_01_read_zoho` has since
      2026-12-01: Zoho now refuses a general-ledger range over 10 years, and the "all time"
      read asks for `2000-01-01` on. chisel's BK-LS0 (`from_date` default `2000-01-01`) fails
      the same way. Once fixed, run BK-OD0 once to check the merged build and publish parts.

### Phase 3: Expand ✅
- [x] orchestrator (`eada4fc3`, deployed 2026-12-02): `stations.config`, and work records'
      `config_snapshot`, `config_overrides` and `output`, migrated from the step columns and
      written beside them. A station runs as one task; the poll sends `station: {code, config}`
      and takes `X-Exclude-Stations`. Documents and files without `step_slug`. The
      work-record page still reads `step_outputs` (written too); it moves in phase 5.
- [x] lib 0.41.0, 0.41.1: `defineStation`, `createStationHandler`, `discoverStations`
      (folder code must equal `code`), lookup by code then slug, `factory stations list|run`
      (conveys first). `defineStep` still works.
- [x] al-orc 0.7.0: pull writes `config` (a file that has `steps` keeps them); run sends
      `config_overrides`.
- [x] Alex publishes lib-factory 0.41.1 and al-orc 0.7.0 to npm.

### Phase 4: Migrate every factory ✅
- [x] `scripts/migrate-to-stations.js`: moves each station's step to
      `src/stations/<S>__<name>/station.js` as `defineStation`; a step two stations share
      (srga's DP and MI, one per line) to `src/shared/<step folder>/handler.js` with a small
      `station.js` per station; station JSON `steps` to `config`; imports, test paths,
      `createHandler` calls, `step.slug` in tests, `attachDocument(…, step.slug)`, `src/index.js`
      and the `step` npm script. Tried on copies of all eight factories: tests pass (alex-mac's
      one failure, in a whisper test, fails before the migration too).
- [x] By hand: factory-alex SV1 and AV1 pass `step.slug` through helpers to `attachDocument`;
      chisel's `bkdi4-redo` and srga's `backfill-vendor-ids` read `steps` (the codemod now
      rewrites `scripts/` too).
- [x] lib 0.41.2: 0.41.1 read a line-head's `watch_path` only from `steps[0].config`, so
      chisel's migrated BK-DI0 stopped its session at startup. chisel was reverted to steps
      (`bbf2155`) within ten minutes.
- [x] Alex publishes lib-factory 0.41.2.
- [x] lib 0.42.0 (`89d8746`): no dual support inside the lib. A factory moves to stations in
      the same commit that moves it to 0.41+, so the step API, slug lookup, `task.step`,
      `X-Exclude-Steps`, the `step_slug` argument and `steps[0].config` reads were dead there.
      A station file with `steps` is refused, naming `migrate-to-stations.js`. This is phase
      5's lib part, done early.
- [x] Alex publishes lib-factory 0.42.0.
- [x] Per factory: run it, push the station files, commit, restart, run each line-head once.
  - [x] template (`ff62a12`): both stations run locally.
  - [x] actual (`1fa4e54`): TA0, TA1, TU0, TU1 complete.
  - [x] alex (`42b3f77`): EM0, JR0, SI0, JB5 complete; EM1 classifies EM0's four emails.
  - [x] tech (`c47da8f`, no remote): TD2, TF0 complete.
  - [x] srga (`249e81b`): DP-CT0, DP-HV0, MI-CT0, MI-HV0 complete. MI-CT0 failed 2 of 2
        attachment uploads to the documents app (504, "Request failed"): in `MI-CT0/failed/`.
  - [x] chisel (`2a608b4`): BK-BF0, BK-DI0, BK-BR0 (dry run) complete; BK-DI0 is
        intake-watched again.
  - [x] vrudhijain (`9a2bfd0`): BK-DI0, BK-EM0, BK-EM1 complete.
  - [x] template, actual, alex, tech, srga on 0.42.0; TA0, SI0, TF0, DP-CT0 complete after.
  - [x] alex-mac (`fe66328`): migrated here, synced, `npm install` and restart on the Mac; VM2–VM5
        and Y0 complete. One VM4 run failed in the old process between the sync and the
        restart (it read its prompt from `src/steps/`); nothing was stranded.
- [x] Failures found on the way that predate stage 4 are issues, for later:
      chisel and vrudhijain `…zoho-gl-range-over-10-years`, srga `…mi-attachment-uploads-fail`
      and `…ex-example-stations-not-in-orchestrator`, alex-mac `…whisper-test-out-of-date`,
      orchestrator `orchestrator-deploy-main-missed-after-ci`.

### Phase 5: Contract ✅
- [x] lib: done in 0.42.0 (phase 4).
- [x] al-orc 0.8.0 (`cc4d81c`): `stations pull` no longer keeps `steps`.
- [x] orchestrator `cdad5958`: the API, poll, jobs and models use `config`,
      `config_snapshot`, `config_overrides` and `output` only, and refuse `steps` and
      `step_overrides`; `X-Exclude-Steps` and documents' `step_slug` are gone. The UI (by the
      ux-designer role) shows a station's config and a run's output and config. Deployed; TA0
      completes. Then `ac2f048b`: migration `2026-12-04-drop-steps.sql` backfills and drops the
      columns (tested on a scratch database first). Deployed; TA0 completes, and an older run
      keeps its config and output. `step_queue.step_slug` holds the station code until phase 6.
- [x] al-orc 0.8.0: `work-records show --steps` is `--output`; `stations list`/`show` show
      config; `factory-sessions show` groups by station (`step_slug` holds the code until
      phase 6). Tagged; not yet published.
- [x] al-control 0.6.1 (`2445a3a`): `lines show` drops its STEPS column. control-room had
      nothing left to change.
- [x] Delete `../multi-step-workpiece.md`.

### Phase 6: The work record replaces the step queue ❌
- [x] orchestrator `477c1e59` (expand): work records gain `location`, `queued_at`,
      `claimed_at`, `retry_count`, `factory_session` (migration backfills them from each run's
      latest queue row); `executeStation` queues the work record; the poll claims the oldest
      queued, unclaimed one (`FOR UPDATE SKIP LOCKED`; checked on a scratch Postgres); complete
      and failed take `work_record_id`, and a retry clears `claimed_at` and keeps its place;
      the reaper, cancel and factory-session detail read work records; `/api/v1/work-queue` is
      gone; events are `run.queued`/`run.claimed`/`run.retrying` (old ones migrated); the job is
      `completeRun`. The UI reads the new events (ux-designer role). Until every factory is on
      0.43 a task carries `step_queue_id` (= the work record id) and complete/failed resolve it.
      Deployed; TA0 on 0.42 runs queued → claimed → completed; no failures since.
- [x] lib 0.43.0 (`c892c7b`, tagged): reports by `work_record_id`; no `step_queue_id` on a task
      or a handler's context. al-orc 0.9.0 (`09f8d0a`, tagged): `factory-sessions show --runs`,
      by station.
- [ ] Publish lib 0.43.0 (Alex); move every factory to it, restart, run each line-head.
- [ ] Contract: drop the `step_queue_id` alias and `findRun`'s fallback, the StepQueue model;
      migration `2026-12-04-drop-step-queue.sql` (re-runs the event migration, drops the table).

### Phase 7: Docs and tools ❌
- [ ] Site:
  - [ ] Replace `guides/write-a-step` with "write a station"; update `test-a-step`,
        `step-errors` (add: a station must be safe to rerun), `keep-step-data`,
        `report-templates`, `process-workpieces`, `quickstart`, `concepts`, `factory-repo`.
  - [ ] Remove "step" from the 7 method pages (decision 1).
- [ ] Orchestrator docs: `objects/station`, `objects/work-record`, `factory/*` endpoints, the
      API quick start.
- [ ] lib README, CLAUDE.md, `docs/architecture/` (`handler-resolution`, `task-structure`,
      `polling-loop`, `local-step-runner`).
- [ ] Workspace CLAUDE.md vocabulary; factory-template README and CLAUDE.md; each factory's
      CLAUDE.md.
- [ ] skills: `migrate-worker-to-factory`.
- [ ] Grep `defineStep`, `steps run`, `src/steps`, `step_outputs`, `step_queue`, `slug`: no
      stale hits.

### Phase 8: Release and checkpoint ❌
- [ ] Every session restarted; every line runs end to end; old work records still render.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/define-step.js`, `src/discover-steps.js`, `src/local-run.js`, `src/cli/steps.js`,
  `src/cli/stations.js`, `src/factory.js`, `src/orchestrator.js`
- orchestrator: `Stations.model.js`, `WorkRecords.model.js`, `StepQueue.model.js`,
  `jobs/executeStation.js`, `jobs/stationStepComplete.js`, `jobs/reapStuckStations.js`,
  `api/factory/{poll,complete,failed}`, `stations/[station_id]/_components/`,
  `stations/create`, `stations/[station_id]/edit`, `work-records/[wr_id]/`
