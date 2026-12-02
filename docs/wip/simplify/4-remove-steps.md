# Simplify 4: Remove steps

## Status: NOT STARTED
## Priority: P2: the step is an abstraction from the process era that no station needs now
## Bet: assembly-line-public

A station has one handler and one config, not a `steps` array. The handler file is found by
the station's code. The orchestrator runs a station as one task, and the step timeline, step
editor and per-step outputs go away. Part of [the spine](spine.md); needs stage 3.

---

## Problem Statement

Steps date from when a station was a "process" of several shared steps. After stage 3 removes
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
- **`outputSchema` is never read.** All 101 step files define it; it only validates a return
  value nothing downstream reads.
- **The 5 multi-step stations run a fixed sequence anyway:**
  - chisel `BK-BR0`: read, propose, apply
  - chisel and vrudhijain `BK-OD0`: read, build, publish
  - chisel and vrudhijain `BK-LS1`: sync accounts, post transactions

## Proposed Solution

**Station JSON (until stage 7):** `steps` becomes `config`.

```json
{ "short_code": "EM1", "line": "EM", "name": "classify_email", "description": "…",
  "from": "EM0/output", "config": { "batch_size": 50, "concurrency": 3, "ignore_senders": [] } }
```

**Code:** one folder per station, one handler file.

```
src/stations/EM1__classify_email/
├── station.js        export default defineStation({ code: 'EM1', configSchema, execute })
├── report.md
└── classify-email.prompt.md
```

- **Handler lookup.** `defineStation` takes `code` (the station's short code) and the handler
  is looked up by it. No slug, no `NN`, no `name`/`description` in code: station JSON holds
  them until stage 7.
- **Config.** `configSchema` (today's `inputSchema`) stays.
- **Output.** `outputSchema` goes; whatever `execute` returns is stored as the run's output.
- **Shared handlers.** For srga's DP steps, shared across two lines, each station's file calls
  a shared function in `src/utils/`.
- **Merging.** The 5 multi-step stations become one `execute` that calls three helpers in order.

**Orchestrator:** a run is one task.
- `steps` becomes `config`; `steps_snapshot` becomes `config_snapshot`; `step_overrides`
  becomes `config_overrides`.
- `step_outputs` becomes `output`; the step queue holds one row per run.
- Exclusions are by station.
- The station page shows the config; the work-record page shows one output.

**CLI:** `factory steps list|run` becomes `factory stations list|run <CODE>`;
`update-step-metadata` goes.

## Decisions to settle first

1. **Vocabulary.** Is "step" gone from the method and the site, or kept only in the method's
   sense of "what a station does"? The workspace CLAUDE.md lists step as a method term, and
   7 method pages use the word.
2. **The function name.** `defineStation` while station JSON still holds the definition (the
   code only holds the handler), or `defineHandler` now and `defineStation` at stage 7?
   Renaming twice costs two rewrites of 101 files.
3. **The queue.** Keep the step queue table with one row per run, or let the work record
   itself be the claimable unit? Keeping the table is the smaller change. Stage 8 removes the
   queue anyway.
4. **Merged stations.** For the 5 multi-step stations, should a failure in the second part
   rerun the first? Today each step retries on its own.

## Second-order impacts

- **Retries.** Retry and failure accounting is per step today (`retry_count` on the step
  queue). Per run, a retry reruns the whole handler, which matters only for the 5 merged
  stations.
- **Old work records** have `steps_snapshot` and `step_outputs`. The UI must still show them,
  or a migration folds each into `config_snapshot` and `output`. Migrating is cleaner.
- **Supporting documents** lose `step_slug`; `attachDocument(work_record_id, title, content)`
  loses its slug argument across 6 factory files.
- **`isLocalRun` and local runs** key on step slugs; switch to station codes.
- **A local run conveys first (gap from stage 3).** Since lib 0.40 the conveyor runs only in a
  factory session, so `factory steps run` runs each station but no longer moves work between
  them, and a line doesn't run end to end without an orchestrator. The home page still says
  the reference implementation "runs lines on your machine with no account"
  (`apps/assemblyline.sh/src/app/(site)/page.jsx:87`; claim 19 in `docs/positioning/claims.md`
  is marked stale). When the local run becomes a station run here, it first runs `conveyOnce`
  for that one station (its `conveyor.from` into its `input/`, logging `conveyed` as the
  session does), then the handler. Then re-check claim 19 and the template's EX walk-through.
- **Tests in factories** that import step files by path all move.
- **Watch and in-flight checks** are already per station; no change.

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Settle the four decisions above.

### Phase 2: Merge the multi-step stations ❌
- [ ] chisel and vrudhijain `BK-BR0`, `BK-OD0`, `BK-LS1`: one step each, in today's model;
      run each once. After this every station has exactly one step.

### Phase 3: Expand ❌
- [ ] orchestrator: accept and store `config` alongside `steps`; run a station with `config`
      as one task; the work-record page shows `output`. Migrate old work records. Deploy.
- [ ] lib: `defineStation`, discovery from `src/stations/`, handler lookup by code; keep
      `defineStep` working. `factory stations list|run`. Release.
- [ ] al-orc: push and pull `config`.

### Phase 4: Migrate every factory ❌
- [ ] A codemod per factory:
  - [ ] Move `src/steps/<S>__<name>/<S>_01_<name>.js` to `src/stations/<S>__<name>/station.js`.
  - [ ] `defineStep` becomes `defineStation`; drop slug, name, description and `outputSchema`.
  - [ ] Station JSON `steps[0].config` becomes `config`.
  - [ ] Fix test imports.
- [ ] Run it per factory, then push, restart and run each line once: template, actual, alex,
      alex-mac, chisel, srga, tech, vrudhijain.

### Phase 5: Contract ❌
- [ ] lib: delete `defineStep`, `discoverSteps`, `createGetHandler`, slug lookup,
      `update-step-metadata`, `factory steps`.
- [ ] orchestrator: drop `steps`, `steps_snapshot` and `step_outputs`; drop step chaining,
      `X-Exclude-Steps` and `step_slug`; drop the step editor and the steps card, timeline and popover.
- [ ] al-orc: `work-records show --steps`, `factory-sessions show` per-step outcomes.
- [ ] Delete `../multi-step-workpiece.md`.

### Phase 6: Docs and tools ❌
- [ ] Site:
  - [ ] Replace `guides/write-a-step` with "write a station"; update `test-a-step`,
        `step-errors`, `keep-step-data`, `report-templates`, `process-workpieces`,
        `quickstart`, `concepts`, `factory-repo`.
  - [ ] Apply decision 1 to the 7 method pages.
- [ ] Orchestrator docs: `objects/station`, `objects/work-record`, `factory/*` endpoints, the API quick start.
- [ ] lib README, CLAUDE.md, `docs/architecture/` (`handler-resolution`, `task-structure`, `polling-loop`, `local-step-runner`).
- [ ] Workspace CLAUDE.md vocabulary; factory-template README and CLAUDE.md; each factory's CLAUDE.md.
- [ ] skills: `migrate-worker-to-factory`.
- [ ] Grep `defineStep`, `steps run`, `src/steps`, `step_outputs`, `slug`: no stale hits.

### Phase 7: Release and checkpoint ❌
- [ ] Every session restarted; every line runs end to end; old work records still render.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/define-step.js`, `src/discover-steps.js`, `src/local-run.js`, `src/cli/steps.js`, `src/cli/stations.js`, `src/factory.js`, `src/orchestrator.js`
- orchestrator: `Stations.model.js`, `WorkRecords.model.js`, `StepQueue`, `jobs/executeStation.js`, `jobs/stationStepComplete.js`, `api/factory/poll`, `stations/[station_id]/_components/`, `stations/create`, `stations/[station_id]/edit`, `work-records/[wr_id]/`
