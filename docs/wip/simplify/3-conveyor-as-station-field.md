# Simplify 3: The conveyor becomes a station field

## Status: IN PROGRESS (deciding)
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

- **Expand before contract.** The orchestrator must store and hand out `from` before any
  factory drops its move step. And until every factory is migrated, the lib must still accept
  the `move_files` step.
- **Station push.** `al-orc stations push` must send `from` and `take`; stations pushed by an
  older al-orc would lose them.
- **Dependency graph and lines-page order** now come from `from`. Stations that had empty or
  stale `dependencies` will show different, correct, edges.
- **Clearing bins.** al-control's clear guard ("another line still reads this bin") and
  control-room housekeeping switch to `from`. A bug here could clear a bin another line reads,
  so test it with the sub-bin and multi-source cases.
- **Old work records** keep their "Move Files" documents; no backfill.

## Implementation Phases

### Phase 1: Decide 🔄
- [x] Shape, no report, no batch, per-workpiece failure, bins on one disk (decisions 1–5).
- [x] When a workpiece moves: scan every 2 s, skip disabled stations (6); settle guard (7).
- [x] The graph view and `dependencies`: out of scope, moved to the orchestrator's
      `docs/wip/line-visualisation.md`.
- [ ] Rewrite phases 2–6 below to match: they still describe the first proposal (`from` and
      `take` as flat fields, the move inside the first step).

### Phase 1b: Every station caps its batch ❌
- [ ] TF1, TF2, TD1, TD2 (factory-tech), BL1, BL2 (factory-alex-mac), EX1 (factory-template):
      `listWorkpieces(...).slice(0, config.batch_size)`, default = today's conveyor batch.
- [ ] Method `batches` page: state the rule outright (every station caps its batch, in config
      or code); the template's EX1 shows it.

### Phase 2: Expand ❌
- [ ] orchestrator: `from` and `take` columns, validation, returned in `poll`, accepted by the
      station API; dependency graph and lines order from `from`. Deploy.
- [ ] al-orc: push and pull `from` and `take`.
- [ ] lib: run the move before the first step when the task carries `from`; bin-watch reads
      `from` (all sources). Keep the `move_files` step working. Release.

### Phase 3: Migrate every factory ❌
- [ ] A script turns each station's `move_files` step into `from`/`take`, drops the step,
      `mode` and `dependencies`. Run it per factory, push, restart, run each line once:
      template, actual, alex, alex-mac, chisel, srga, tech, vrudhijain.

### Phase 4: Contract ❌
- [ ] lib: delete `src/steps/move_files.js`, its report, the `moveFilesStep` export, the
      step-0 parsing in `watched-stations.js`.
- [ ] Every factory's `src/index.js`: stop registering `moveFilesStep`.
- [ ] orchestrator: drop `dependencies`; reject `lib-factory:move_files` in a steps array.
- [ ] al-control `conveyors.js`, control-room housekeeping: read only `from`.

### Phase 5: Docs and tools ❌
- [ ] Site: rewrite `guides/connect-stations`; `trigger-stations`, `hold-work`, `factory-repo`,
      `debug-a-run`, `run-a-factory-session`, `write-a-step` (the colon-slug rule); method
      `pull-dont-push` and `bins` where they mention the step.
- [ ] Orchestrator docs: `objects/station`, `api/endpoints/stations/create`, `factory/poll`.
- [ ] lib README, CLAUDE.md, `docs/architecture/` (`handler-resolution`, `polling-loop`, `local-step-runner`).
- [ ] factory-template CLAUDE.md; control-room README.
- [ ] skills: `migrate-worker-to-factory` (name map, troubleshooting, `scan-worker.sh`).
- [ ] Grep `move_files`, `source_bin`, `target_bin`, `dependencies`: no hits outside history.

### Phase 6: Release and checkpoint ❌
- [ ] Every session restarted; every conveyor line moves work end to end; watch triggers fire,
      including JB1; housekeeping dry run lists the expected skips.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/steps/move_files.js`, `src/files.js`, `src/bin-watcher.js`, `src/utils/watched-stations.js`, `src/factory.js`
- orchestrator: `Stations.model.js`, `api/factory/poll`, `api/v1/stations`, `stations/_components/StationDependencyGraph.jsx`, `DependenciesCard.jsx`, `lines/_metrics.js`
- al-control: `src/utils/conveyors.js`, `src/cli/lines/show.js`, `src/cli/workpieces/clear.js`
- control-room: `src/lib/tauri-api.js`, `src/views/housekeeping/ViewHousekeeping.jsx`
