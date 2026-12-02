# Simplify 3: The conveyor becomes a station field

## Status: IN PROGRESS (~95%: everything but alex-mac on 0.40 and the local-line gap below)
## Priority: P2: removes the conveyor step from 61 stations and makes stage 4 a rename
## Bet: assembly-line-public

Replace the `lib-factory:move_files` step with a `conveyor` object on the station
(`"conveyor": { "from": "EM0/output" }`). The lib moves workpieces from the `from` bins into
the station's `input`, with no work record and no batch size, logging each move on the
workpiece. The session's bin watcher moves work as soon as it is ready, with no part for the
orchestrator. Part of [the spine](spine.md).

---

## Problem Statement

Every one of 61 conveyors spells out the same thing as a step:

```json
{ "slug": "lib-factory:move_files",
  "config": { "mode": "directories", "batch_size": 100,
              "source_bin": "EM0/output", "target_bin": "EM1/input" } }
```

- **`target_bin` is always this station's `input`** (61 of 61).
- **`mode: "directories"`** is ignored (`move_files.js`), yet 5 factories still carry it.
- **`dependencies` repeats `source_bin` by hand.** It has drifted: 14 conveyors in chisel and
  vrudhijain have it empty, and others use opaque ids like `"6VlLAOtS4MZy"`. The orchestrator
  only uses it to sort the lines page and draw the dependency graph.
- **Five readers dig `steps[0].config.source_bin` out of the steps array:**
  - lib's `watched-stations.js` (bin-watch)
  - al-control's `utils/conveyors.js`
  - control-room housekeeping
  - the orchestrator's dependency graph
  - the docs
- **The move has its own document.** Each run attaches a "Move Files" document to the work record.

**Variations in use:**
- 10 stations take from a sub-bin (`EM1/output/transaction`).
- One (`JB1`) takes from 4 bins with `moves: [...]`.
- Move `batch_size` values range from 1 to 500.

## What the conveyor step does today

Reviewed 2026-12-02 (`src/steps/move_files.js`, `src/files.js`, the CHANGELOG):

| Feature | Config | Used by |
|---|---|---|
| Move workpieces from one bin to another | `source_bin`, `target_bin` | all 61 |
| Cap per run | `batch_size` (default 100) | all; 1 to 500 |
| Several sources in one step | `moves: [{source_bin, target_bin, batch_size}, …]` | JB1 only (JB0a–d) |
| Take from a sub-bin | e.g. `EM1/output/transaction` | 11 |
| Attach the summary as the report, not a document | `report: true` | none |
| `mode` | only `"directories"`, accepted and ignored | 48 still carry it |

- It moves only folders holding a `pointer.json`, in name order. Each is one `fs.renameSync`
  (`src/files.js`); a workpiece id already in the target is merged file by file (`mergeDir`).
- Every run attaches a "Move Files" document to the work record.
- Files mode (`mode: "files"`, `pattern`, `recursive`: loose files by glob) was removed in
  0.34.0, when bins became workpiece folders only.
- The target is always the station's own `input` and the move is always step 0 (61 of 61). No
  conveyor reads another line's bin, and no two stations read the same bin.
- It runs as a step: a run queues step 0, the session claims and completes it, then the
  orchestrator queues step 1. Two trips through the queue per run. All 61 share the slug
  `lib-factory:move_files`, and a session doesn't claim a slug it is already running, so moves
  run one at a time across a session.

## Decisions

Settled with Alex, 2026-12-02. The conveyor was put in a step because that was the easiest
place to build it, not because it needs what a step brings.

1. **Shape: a `conveyor` object on the station**, named after the method's word, so "is this
   a conveyor station?" is one key and later options have a home. It holds only what is used
   today: `from`, one bin or a list (sub-bins allowed). No `target` (always `input`), no
   `mode` (one exists), no `report`, no per-source settings.

   ```json
   { "short_code": "JB1", "line": "JB",
     "conveyor": { "from": ["JB0a/output", "JB0b/output", "JB0c/output", "JB0d/output"] },
     "steps": [ … ] }
   ```

2. **No work record, no report, no document for a move.** Each moved workpiece gets one line
   in its `log.jsonl`: `{ts, station, event: "conveyed", from}` (no work record id).
3. **No batch size on the conveyor.** It moves everything waiting. The batch belongs to the
   station: **every station caps its batch, in its config or its code; no station takes all
   of `input/` in one run.** A station that doesn't is a station-writing mistake, not something
   the conveyor guards against. The conveyor's small batch hides that mistake today in TF1,
   TF2, TD1, TD2 (factory-tech: 1, 1, 3, 10), BL1, BL2 (factory-alex-mac) and the template's
   EX1, which loop over all of `input/`. They get a `batch_size` (default = today's conveyor
   batch) before this stage; that change is correct on its own.
4. **Failure is per workpiece, not per batch.** A batch size would not protect a move: a
   rename on one disk changes a directory entry and copies no bytes, so size doesn't matter.
   The real risk is one bad workpiece stopping the rest (today `moveWorkpieces` throws on the
   first failed rename, leaving the ones behind it stuck every run). The conveyor moves each
   workpiece on its own; one that fails is logged on that workpiece and reported, and the rest
   go on.
5. **Bins live under the factory's `temp/`, on one disk.** A bin on another disk (a symlink)
   would turn a rename into a copy (`EXDEV`). None is set up that way (checked: every factory's
   `temp/` is on `/`).

6. **When a workpiece moves: as soon as it is ready, by the session alone.** As in a
   factory, a part moves as soon as it's put down and there's room on the other side, and here
   there's always room. The orchestrator plays no part in moving.
   - **Scan only, every 2 s.** The session's bin watcher (every 10 s today) lists each `from`
     bin and moves what's there. Rejected: file-system events (`fs.watch`), which drop or
     merge events, differ between macOS and Linux and miss work that arrived while the session
     was down; and a hand-off when the lib finishes a workpiece, which misses seeding,
     `al-control workpieces requeue` and folders dropped by hand. Both would need the scan as a
     backstop anyway.
   - **A disabled station is closed.** The conveyor doesn't move into it; work waits in the
     upstream `output/`, visibly not taken, and moves on the first scan after it's re-enabled.
   - **Starting the station is unchanged:** when its `input/` has workpieces and nothing is in
     flight, the session asks the orchestrator for a run. That one rule replaces "the source
     bin has work" for conveyor stations, and JB1 can be watched.
   - **The "Stations pull work" page** keeps one writer per bin and the route in the
     consumer; "pulls when it runs" becomes "pulls as work arrives".
7. **Only a finished workpiece moves (settle guard).** A line head writes a workpiece folder
   file by file straight into its `output/` (EM0: folder, `pointer.json`, `body.md`,
   `body.html`). A scan between two writes would move a half-written folder: the next station
   gets it incomplete and the line head fails writing into a folder that's gone. Possible
   today, more likely with a 2 s scan. So the conveyor skips a workpiece whose folder or any
   file in it changed in the last few seconds (default 5 s), and takes it on a later scan.
   This also covers a folder someone is copying in by hand. Folders `processWorkpiece` finishes
   appear in one rename and are never held back. Stage 6 adds the full fix for seeding: build
   the workpiece under a dot name (`.em-123/`, which `listWorkpieces` skips) and rename it
   into place.

### Out of scope

The Stations page graph view and the `dependencies` field are about how lines are shown, not
how work moves. They go to a separate WIP, done later: the orchestrator's
`docs/wip/line-visualisation.md` (with sub-bins and end bins). This stage leaves
`dependencies` and the graph as they are; the lines page keeps sorting from `dependencies`.

## Second-order impacts

- **Expand before contract.** Every reader of the source bin understands `conveyor.from`
  before any factory drops its move step, and the lib keeps running `move_files` until every
  factory is migrated.
- **The orchestrator stores `conveyor` though it never reads it.** Its station API keeps only
  the fields it knows (`allowed` and `PUBLIC_FIELDS` in `api/v1/stations`), so without a
  column, `al-orc stations push` would drop `conveyor` and the next `pull` would write the
  station file back without it. Until stage 7 moves definitions into code.
- **Clearing bins.** al-control's clear guard ("another station still reads this bin") and
  control-room's housekeeping (`src-tauri/src/housekeeping.rs`) read the source bin from step
  0. If they missed `conveyor.from`, they could clear a bin a station reads. They learn it in
  phase 2, before any factory migrates, and are tested with a sub-bin and a multi-source
  station.
- **Work waits one bin later.** Waiting work sits in the next station's `input/`, not the
  previous `output/`. `al-control lines status` shows it there; anyone used to reading
  `output/` as "not yet taken" will see it move.
- **Moving and triggering run at different paces.** Moving is local and runs every 2 s.
  Starting a run asks the orchestrator whether one is in flight (up to two requests per
  station with work waiting, `hasInFlightRun`), so it stays on the 10 s watcher rather than
  asking five times as often. Shorten it later if the wait shows.
- **The Move Files documents** on old work records stay; no backfill. New conveyor runs
  produce no work record at all.
- **The Ather laptop's factories** keep `move_files` on their pinned lib until
  `ae-lp-factories.md` runs.

## Implementation Phases

### Phase 1: Decide ✅
- [x] Shape, no report, no batch, per-workpiece failure, bins on one disk (decisions 1–5).
- [x] When a workpiece moves: scan every 2 s, skip disabled stations (6); settle guard (7).
- [x] The graph view and `dependencies`: out of scope, moved to the orchestrator's
      `docs/wip/line-visualisation.md`.

### Phase 1b: Every station caps its batch ✅
Lands before phase 3: once the conveyor moves everything, these stations would take all of
`input/` in one run.
- [x] TF1, TF2, TD1, TD2 (factory-tech `f0a641b`), BL1, BL2 (factory-alex-mac `b0733af`), EX1
      (factory-template `e05ecc7`): `listWorkpieces(...).slice(0, config.batch_size)`,
      default = today's conveyor batch (1, 1, 3, 10, 10, 10, 10). BL2 ("newest snapshot
      wins") takes its batch oldest first, as its conveyor fed it. Tests pass (alex-mac's one
      failure, `openrouter-whisper`, predates this). factory-tech restarted; one run of each
      of TD1, TD2, TF1, TF2 completed. alex-mac runs on the Mac: pull and restart there.
- [x] Method `batches` page states the rule; the `process-workpieces` and
      `run-command-line-tools` guide examples take a batch (assemblyline.sh `3640e30`).

### Phase 2: Expand (nothing changes for a station with a move step) ✅
- [x] **Orchestrator:** a `conveyor` JSONB column (migration `2026-12-02-station-conveyor.sql`),
      accepted by station create and update, returned in `PUBLIC_FIELDS`; shape checked by
      `validateConveyor` as `{ from: string | string[] }`, each bin `<CODE>/output[/<sub>]`
      (a sub-bin can't start with `.`). Stored only. Deployed.
- [x] **al-orc 0.6.0:** push and pull carry `conveyor`; the file is the truth (a file without
      one clears it). 0.5.0 was never published; 0.6.0 includes it.
- [x] **lib 0.39.0, the conveyor** (`src/conveyor.js`, started by `startBinWatcher()`): every
      2 s, for each enabled, unarchived station at this session's location with a `conveyor`,
      move every workpiece from each `from` bin into its `input/`:
  - one `rename` per workpiece (`moveWorkpiece` in `files.js`), merging into an existing folder;
  - skip one whose folder or any file in it changed in the last 5 s (settle guard);
  - a workpiece that fails is logged (`convey_failed` on its own `log.jsonl`) and skipped; one
    that vanished (`ENOENT`) is skipped; the rest move;
  - append `{ts, station, event: "conveyed", from}` to its `log.jsonl` (no `wr`).
- [x] **lib, triggering:** a `watch_enabled` conveyor station starts when its `input/` holds a
      workpiece and nothing is in flight (the 10 s watcher). A station with a `move_files`
      step 0 and no `conveyor` keeps today's behaviour. A station with both is a boot error.
      The conveyor runs whatever triggers the station (cron or watch).
- [x] **lib:** tests for a sub-bin, multi-source (JB1), loose files and dot-folders, a disabled
      and an archived station, the settle guard, a failed and a vanished workpiece, a merge, a
      station without `watch_enabled` (cron), the boot error, triggering on `input/`. 129 pass.
- [x] **al-control 0.5.0** (`utils/conveyors.js`: `lines show`, `workpieces clear`) and
      **control-room** (`housekeeping.rs`): read `conveyor.from` as well as step 0.
      control-room's release waits for Alex (its `package.json` has work in progress); its
      Rust test runs in CI only (no Rust toolchain on alex-linux-pc), and passed.
- [x] Published: lib-factory 0.39.0, al-orc 0.6.0, al-control 0.5.0 (2026-12-02).

### Phase 3: Migrate every factory ✅
- [x] `scripts/migrate-conveyor.js` (lib; phase 4 deletes it): a station's
      `lib-factory:move_files` step 0 becomes `conveyor.from` (its `source_bin`, or the list
      from `moves`); the step goes, with its `mode` and `batch_size`. `dependencies` stays.
      Refuses a move that isn't step 0 or doesn't target the station's own `input`. All 61
      steps passed; no station was left without steps.
- [x] Per factory: lib 0.39.0, the script, `al-orc stations push <id>` for each changed
      station, `stations show --json` to check `conveyor` and the steps came back, restart.
      **Not `stations pull --all`:** a profile's org holds every line of every factory on it
      (factory-actual and factory-alex share `alex`), so it writes them all into one repo, and
      a session runs every conveyor whose line is at its location.
  - [x] template (1, never pushed: no id), actual (2, profile `alex`), srga (6 + the template's
        EX1, `srga`), tech (4, `tech-ops`), chisel (7, `chisel`), alex (22, `alex`).
  - [x] Every moved workpiece's `log.jsonl` has `conveyed`. On restart alex moved the backlog
        of three untriggered stations (AV1 57, SV1 42, SV2 2): their work now waits in their
        own `input/` instead of upstream `output/`.
  - [x] A live hand-off seen end to end, 2026-12-02 19:32 IST, line EM: EM0 created
        `em-7055` at 14:02:08Z, the conveyor moved it at :15 (settle 5 s + the 2 s pass), the
        watcher started EM1 at :24, done at :27. Three EM1 runs completed.
  - [x] **vrudhijain** (7, profile `vrudhijain`, added from its `.env` on alex-linux-pc).
  - [x] **alex-mac** (11, `alex`; on the Mac): migrated and committed on Linux, pushed,
        `sync.sh` to the Mac, `npm ci` there, then the stations pushed and the session
        restarted together. BL1 and BL2 are disabled, so the conveyor runs 9. (Its
        `transcribeAudio` test fails at HEAD, unrelated: it expects a `filename` field.)
- The template's test stands in for the conveyor with renames; phase 4 could export
  `conveyOnce` for factory tests.
- **Not pushed yet** (pushed together when stage 3 is done): lib-factory (4 commits), the
  template (2), actual, alex, chisel, vrudhijain (1 each). Pushed already: srga, alex-mac
  (needed for the Mac sync). factory-tech has no remote.

### Phase 4: Contract 🔄 (alex-mac)
- [x] lib 0.40.0 (tagged, pushed; **not yet published**): `src/steps/move_files.js`, its
      report, the `moveFilesStep` export, `moveWorkpieces` and the step-0 reading in
      `watched-stations.js` and `bin-watcher.js` are gone. A watched conveyor station starts on
      its own `input/` only. A station file that still has the step stops the session at boot,
      naming `conveyor.from`. 110 tests pass.
- [x] `scripts/migrate-conveyor.js` stays for now: the Ather laptop's factories need it
      (`ae-lp-factories.md`); delete it after they migrate. It isn't in the npm package.
- [x] lib 0.40.0 and al-control 0.6.0 published (2026-12-02).
- [x] Every factory on 0.40.0 with `moveFilesStep` dropped, tests green: template `3304b3f`,
      actual `8daf8c5`, srga `6c20879`, tech `e11274b`, chisel `5264463`+`8c722bc`,
      vrudhijain `c50f548`+`803c9ed` (BK-DI5's test read `steps[1]`), alex `30e89ce`.
      Linux sessions restarted 21:00 IST: each logs `[conveyor] N station(s)`, no boot
      error, no poll error since.
- [ ] alex-mac `9837424` pushed; sync, `npm ci` and restart on the Mac wait on a Tailscale
      SSH re-auth.
- [x] Orchestrator: `validateSteps` refuses `lib-factory:move_files` on create and update
      (`3eab6c7c`, pushed; deploy running). Note: this also blocks pushes from the Ather
      laptop's factories until they migrate.
- [x] al-control 0.6.0 (tagged, pushed; **not yet published**): reads only `conveyor.from`;
      `lines show` drops MODE. control-room: reads only `conveyor.from` (pushed; release
      waits for Alex, as in phase 2).

### Phase 5: Docs and tools 🔄
- [ ] **Gap this stage opened: a line no longer runs locally without an orchestrator.**
      `factory steps run` used to run `lib-factory:move_files`; the conveyor now runs only in a
      factory session. The home page says the reference implementation "runs lines on your
      machine with no account" (`src/app/(site)/page.jsx:87`), and claim 19 is marked stale.
      Proposal: `factory steps run --station X` first conveys into X's `input/` from its
      `conveyor.from` (`conveyOnce` for that one station), logging `conveyed` as the session
      does. Alex to decide.
- [x] Workspace grep, 2026-12-02 21:15: left are the deliberate mentions (boot error,
      orchestrator refusal and docs, migration script, skills map, history), tests that use the
      slug as a plain string, WIPs, and frozen landing `v2` (not live). Fixed: control-room
      CLAUDE.md clear rule (`78703bb`), claims 18–19 (`0e1e1b0`), JB1's description (`43ae7fa`,
      pushed to the orchestrator). Not changed: the orchestrator's Storybook mock
      `stations/__mocks__/stationsData.js` still shows a move step.
- [x] Site method and guides (`599656b`): connect-stations rewritten, trigger-stations one
      rule, hold-work, factory-repo, debug-a-run, run-a-factory-session, write-a-step (the
      colon-slug rule kept: lib-factory ships no step now), test-a-step, process-workpieces,
      pull-dont-push, bins, concepts.
- [x] Orchestrator docs (`be96f05d`, not pushed): station object, create, update, poll;
      architecture `factory-architecture`, `glossary`, `workpiece-bundle-locality`.
- [x] lib README, CLAUDE.md, `docs/architecture/` (in the 0.40.0 commit).
- [x] factory-template CLAUDE.md and EX1 (phase 3); control-room and al-control READMEs and
      architecture notes (phase 4).
- [x] skills `migrate-worker-to-factory` (`9660fc4`): name map, troubleshooting, and
      `scan-worker.sh` flags a leftover step.
- [x] Factory docs: chisel and vrudhijain `docs/lines/BK-LS.md`, srga `CLAUDE.md`, alex
      `CLAUDE.md` and `docs/lines/JB.md`.
- [ ] factory-vrudhijain `CLAUDE.md` still shows the step: it has Alex's uncommitted edits.
- [x] Grep: no `move_files`, `moveFilesStep`, `source_bin`, `target_bin` outside history,
      the migration script, the boot error, the orchestrator's refusal and the docs that
      explain them.

### Phase 6: Release and checkpoint ❌
- [ ] Every session restarted on the final lib; every conveyor line moves work end to end;
      watch triggers fire; housekeeping dry run lists the expected skips.
- [ ] Note in `ae-lp-factories.md` what this stage needs on the laptop (phase 1b check, the
      script, the `moveFilesStep` registration).
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/steps/move_files.js`, `src/files.js` (`moveWorkpieces`, `mergeDir`),
  `src/bin-watcher.js`, `src/utils/watched-stations.js`, `src/utils/bin-watch-trigger.js`,
  `src/utils/workpiece-log.js`
- orchestrator: `Stations.model.js`, `api/v1/stations/route.js` and `[id]/route.js`
  (`allowed`, `PUBLIC_FIELDS`), `scripts/db/migrate.mjs`
- al-orc: `src/cli/stations/push.js`, `pull.js`, `utils/station-files.js`
- al-control: `src/utils/conveyors.js`, `src/cli/lines/show.js`, `src/cli/workpieces/clear.js`
- control-room: `src-tauri/src/housekeeping.rs`, `src/views/housekeeping/ViewHousekeeping.jsx`
- Separate, later: the orchestrator's `docs/wip/line-visualisation.md`
