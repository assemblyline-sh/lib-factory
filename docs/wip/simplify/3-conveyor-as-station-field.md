# Simplify 3: The conveyor becomes a station field

## Status: NOT STARTED
## Priority: P2: removes the second step from 59 stations and makes stage 4 a rename
## Bet: assembly-line-public

Replace the `lib-factory:move_files` step with a `from` field on the station. Before a
station's step runs, the lib moves workpieces from the `from` bins into the station's
`input`. Dependencies and bin-watch are worked out from `from`. Part of [the spine](spine.md).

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

## Proposed Solution

A station's JSON gets `from` (a bin or a list of bins) and an optional `take` (the most moved
per run, default 100):

```json
{ "short_code": "EM1", "line": "EM", "from": "EM0/output", "take": 100,
  "steps": [ { "slug": "EM1_01_classify_email", "config": { … } } ] }
```

- **When it runs.** When the lib runs a station's first step and the station has `from`, it
  moves first, then runs the step. The orchestrator includes `from` and `take` in the task it
  hands out.
- **Report.** The moved count goes into the step's run log and the work record. There's no
  separate document.
- **Dependencies** are worked out from `from` by the orchestrator. The `dependencies` column
  and field go away.
- **Bin-watch** watches every `from` bin, so the multi-source station `JB1` can be watched too.
  It no longer needs a cron.
- **al-control and control-room** read `from`.

## Decisions to settle first

1. **Names:** `from` and `take`, or `source` and `batch`? Pick words that read well in the
   station file and the docs.
2. **Move report:** a line in the step's run log, a field on the work record, or nothing beyond
   the workpieces the step reports.
3. **The Stations page graph view** (`StationDependencyGraph`, `StationNode`, `StepsPopover`,
   with a saved layout) is drawn from `dependencies`, and each node lists its steps. Stage 3
   changes its edges and stage 4 removes its step lists. Options:
   - redraw it from `from`;
   - replace it with a per-line flow on the Lines page, where a line already reads in order;
   - delete it.

   Settle it here, so stage 4 doesn't rebuild a view that's about to go.
4. **What `take` means.** Two batch sizes exist today: the move and the step's own
   `batch_size`. Keep both until stage 5 makes the lib own the loop, or unify them now? Keeping
   both is the smaller change.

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

### Phase 1: Decide ❌
- [ ] Settle the four decisions above.

### Phase 2: Expand ❌
- [ ] orchestrator: `from` and `take` columns, validation, returned in `poll`, accepted by the
      station API; dependency graph and lines order from `from`. Deploy.
- [ ] al-orc: push and pull `from` and `take`.
- [ ] lib: run the move before the first step when the task carries `from`; bin-watch reads
      `from` (all sources). Keep the `move_files` step working. Release.

### Phase 3: Migrate every factory ❌
- [ ] A script turns each station's `move_files` step into `from`/`take`, drops the step,
      `mode` and `dependencies`. Run it per factory, push, restart, run each line once:
      template, actual, alex, alex-mac, chisel, srga, tech, vrudhijain, ather-warranty.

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
