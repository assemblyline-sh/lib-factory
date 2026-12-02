# Simplify 5: The lib runs the workpiece loop

## Status: NOT STARTED
## Priority: P2: 57 stations repeat the same 40 lines around a 20-line core
## Bet: assembly-line-public

A station that works through workpieces gives `each(wp, ctx)` and returns an outcome. The lib
does the rest: list the input, batch, run with concurrency, apply the doing-bin contract,
route to `output/<outcome>/`, attach workpiece results, and render the report. Part of
[the spine](spine.md); after stage 4.

---

## Problem Statement

57 step files call `processWorkpiece`, and almost all wrap it in the same code. Take
`EM1_01_classify_email.js`: its classification is about 20 lines inside about 150. The
repeated code:

1. **List the input.** 39 files use `fs.readdirSync(bin(S,'input'))` instead of `listWorkpieces`.
2. **Batch.** Sort and slice to `batch_size`.
3. **Run in a pool.** `pooled(pending, concurrency, …)` with `processWorkpiece({ station, workpiece_id, work_record_id, body })`.
4. **Route.** Move the result from `output/` into `output/<outcome>/`:
   - 6 files use factory-alex's `routeToOutcome`;
   - 5 inline it with `renameSync`;
   - chisel and vrudhijain `BK-DI1` hand-roll the whole doing-bin contract.
5. **Attach results.** Build a `{ id: 'done' | 'failed' }` map for `attachWorkpieces`.
6. **Report.** Count results by status and `attachReport(renderLocal(…, './report.md', …))`.

Each copy is a place to get the doing-bin contract or the counts subtly wrong.

## Proposed Solution

```js
export default defineStation({
  code: 'EM1',
  configSchema: z.object({ ignore_senders: z.array(z.string()).default([]) }),
  async each(wp, ctx) {
    const pointer = wp.readJson('pointer.json');
    // …decide…
    wp.writeJson('classification.json', record);
    return { outcome: 'transaction', confidence, reasoning };
  },
});
```

- **`wp`:** the workpiece in `doing/`. It gives `id`, `dir`, `readJson`, `writeJson`,
  `readText`, `writeText` and `log(event)`, the last wrapping `logEvent`.
- **The return value:**
  - `outcome` (a string) routes the workpiece to `output/<outcome>/`; none means `output/`.
  - Other fields become the workpiece's row in the results.
  - Throwing fails the workpiece, as today.
- **Lib-owned config keys:** `batch_size` and `concurrency`, with lib defaults.
- **Report:**
  - With a `report.md` beside `station.js`, it is rendered with `{ results, counts, pending_count }`.
  - Without one, the lib renders a default table: counts by outcome, then the failures.
- **Other stations** (line-heads, aggregates) keep `execute(config, ctx)`.
- **`processWorkpiece`** becomes internal.

## Decisions to settle first

1. **The run's status when workpieces fail.** Today each step decides. Proposal: the run
   completes and reports the failed count; only an error outside `each` fails the run.
2. **The shape of `wp`:** helpers on it, or a plain path plus imports? Helpers remove the
   `path.join` noise, but they're a new API to learn.
3. **Run-level work.** Some stations do setup or teardown around the loop. Allow `before` and
   `after` hooks, or require an `execute` station for those? Look at which of the 57 need it
   before adding hooks.
4. **The report template variables.** Fixed names (`results`, `counts`) mean all 57
   `report.md` files are rewritten to them.

## Second-order impacts

- **One batch size.** Stage 3 drops the conveyor's batch (it moves everything) and makes every
  station cap its own batch. With the lib owning the loop, the station's `batch_size` becomes a
  lib-owned key with a default, so a station can't take all of `input/` by mistake.
- **Concurrency default** changes behaviour for stations that ran serially. Default to 1
  unless set.
- **Report text changes** for every per-workpiece station; reviewers of run reports will see it.
- **`attachWorkpieces` is called by the lib**, so a station can no longer report a workpiece it
  didn't process. Check the 89 callers for any that do: line-heads report seeded workpieces,
  and stage 6 covers them.
- **`MI0_01_take_in_mail`** is a line-head that calls `processWorkpiece`. Decide its shape here
  or in stage 6.

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Settle the four decisions; survey the 57 files for setup and teardown and for custom routing.

### Phase 2: Expand ❌
- [ ] lib: `each` on `defineStation`, the `wp` helper, routing, the default report, the
      lib-owned `batch_size` and `concurrency`; `execute` keeps working. Tests. Release.

### Phase 3: Migrate every factory ❌
- [ ] Rewrite each per-workpiece station to `each`, and its `report.md` to the fixed
      variables. Restart, run each line once, and compare the reports with the last run's.
- [ ] Factories: template, actual, alex (with `job-bins.js`'s `routeToOutcome` deleted),
      alex-mac, chisel (with `BK-DI1`), srga, tech, vrudhijain (with `BK-DI1`).

### Phase 4: Contract ❌
- [ ] lib: stop exporting `processWorkpiece`; keep `pooled` only if an `execute` station still uses it.

### Phase 5: Docs and tools ❌
- [ ] Site: rewrite `guides/process-workpieces`; update `handle-failures`, `hold-work`,
      `step-errors`, `run-command-line-tools`, `report-a-run`, `report-templates`; method
      `doing-bin`, `batches`, `verdicts` where they show code.
- [ ] lib README and CLAUDE.md; factory-template CLAUDE.md; skills.
- [ ] Grep `processWorkpiece`, `pooled(`, `attachWorkpieces(` in factory code: no hits in `each` stations.

### Phase 6: Release and checkpoint ❌
- [ ] Every line runs end to end; failed workpieces land in `failed/` with `error.txt`; routed
      workpieces reach the next station.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/utils/workpiece-station.js`, `src/utils/pooled.js`, `src/utils/workpiece-log.js`, `src/files.js`, `src/renderLocal.js`, `src/orchestrator.js`
- factories: `factory-alex/src/utils/job-bins.js`, `BK-DI1_01_classify_segment.js` in chisel and vrudhijain, `factory-template/src/steps/EX1__count_words/`
