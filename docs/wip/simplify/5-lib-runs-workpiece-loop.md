# Simplify 5: The lib runs the workpiece loop

## Status: IN PROGRESS
## Priority: P2: 53 stations repeat the same 40 lines around a 20-line core
## Bet: assembly-line-public

A station that works through workpieces calls `ctx.eachWorkpiece(fn)` from its `execute`.
The lib takes the batch, runs it with concurrency under the doing-bin contract, moves each
workpiece to `output/<sub_bin>/`, and reports the workpieces. Everything a station attaches to
its run moves onto `ctx` too, so no station passes a work record id. Part of
[the spine](spine.md); after stage 4.

---

## Problem Statement

53 stations call `processWorkpiece` (alex 22, alex-mac 11, chisel 6, vrudhijain 6, tech 4,
actual 2, srga 1, template 1). Almost all wrap it in the same code; in
`factory-template`'s `EX1` the work is 4 lines inside 45. The repeated code:

1. **List the input.** 39 use `fs.readdirSync(bin(S,'input'))` instead of `listWorkpieces`.
2. **Batch.** Sort and slice to `batch_size`.
3. **Run in a pool.** 27 use `pooled(pending, concurrency, …)` around `processWorkpiece`.
4. **Route.** 9 in factory-alex move the result from `output/` into `output/<sub-bin>/`
   (`routeToOutcome` or an inline `renameSync`); chisel and vrudhijain `BK-DI1` hand-roll the
   whole doing-bin contract.
5. **Attach results.** Build a `{ id: 'done' | 'failed' }` map for `attachWorkpieces`.
6. **Report.** Count results by status and `attachReport(renderLocal(…, './report.md', …))`.

Each copy is a place to get the doing-bin contract or the counts subtly wrong.

Separately, every attach call repeats the run's id: `attachReport(work_record.id, md)` in 95
files, `attachWorkpieces` in 90, `attachDocument` in 6, `attachFile` in 1 (counts include
srga's 7 `src/shared/*/handler.js`). Local runs work by the lib spotting `local-` ids.

## Decisions

1. **Keep `execute`; add `ctx.eachWorkpiece(fn)`** (decided 2026-12-03). Not an `each` key
   with `setup`/`after` hooks: work before and after the loop stays plain code in `execute`,
   so there are no hooks to invent and a station reads top to bottom. Every station keeps
   one shape, `execute(config, ctx)`.
2. **`processWorkpiece` moves one layer down,** unchanged: `eachWorkpiece` calls it per
   workpiece, and the contract phase stops exporting it. `pooled` stops being exported unless
   an `execute` station still uses it for something other than workpieces.
3. **Attaching moves onto `ctx`** (decided 2026-12-03), in this stage but its own phases and
   commits: `ctx.attachReport(md)`, `ctx.attachDocument(title, md)`, `ctx.attachFile(title,
   path)`. `ctx` is built per run, so these close over the work record; a local run hands in
   a `ctx` that writes to `temp/work_records/` instead of checking for `local-` ids. Helpers
   that attach from deep inside (`SV1`'s `fetchData`) take `ctx` instead of the id.
   `ctx.attachWorkpieces(map)` stays, for any station: a line-head reports the workpieces
   it created with it. A station using `eachWorkpiece` doesn't call it: `eachWorkpiece`
   calls it once per run, after the batch, with every workpiece in one map.
   The imported `attachX(work_record_id, …)` forms are removed in the contract phase.

4. **Failed workpieces don't fail the run** (decided 2026-12-03). The run completes and
   reports the failed count; each failed workpiece is in `failed/` with `error.txt`. A station
   that is itself broken (expired credentials) throws a stop error: the batch stops, the
   current workpiece stays in `input/`, and the run fails as retryable. Any other error
   fails only its workpiece. The error's name is settled in phase 3.
5. **`wp` has small helpers** (decided 2026-12-03): `id`, `dir`, `readJson`, `writeJson`,
   `readText`, `writeText` (names relative to `wp.dir`) and `log(event)`. Anything else uses
   `path.join(wp.dir, …)`.
6. **The handler returns `{ sub_bin, …fields }`** (decided 2026-12-03). The lib moves the
   workpiece to `output/<sub_bin>/`; no `sub_bin` means `output/`. "Sub-bin" is the method's
   word for these folders. The other fields become the workpiece's row in `results`;
   `counts` is keyed by `sub_bin` (and `failed`). Stations that return `status` or `outcome`
   for this today rename it.
7. **Stations build their own report** (decided 2026-12-03). Each keeps its `report.md`,
   rewritten to the `{ results, counts }` shape, and attaches it with `ctx.attachReport`.
   No lib default report.
8. **Stations declare `batch_size` and `concurrency`** in their own `configSchema`
   (decided 2026-12-03). `eachWorkpiece` reads both from the config and throws if either is
   missing; the lib adds no defaults.
9. **`MI0__take_in_mail` uses `eachWorkpiece`** (decided 2026-12-03): it creates workpieces
   in its `input/` as now, then calls `ctx.eachWorkpiece` like any station. Nothing waits
   for stage 6.
10. **A workpiece can wait** (decided 2026-12-03, for now): `return { wait: '<reason>' }`
    discards the `doing/` copy, leaves the workpiece in `input/` untouched, doesn't report it,
    and counts it as `waiting`. JB5, TD2, BK-BF1, BK-EM1 and the dry runs of BK-LS1 and
    BK-BF1 need it. Where waiting work should sit is an open modelling question:
    [issue](../../issues/method-waiting-work-sits-in-input.md) (P2); this return is revisited
    with it. BK-DI1 routes split bundles to `output/split/`; BK-LS1's ids already sort in
    the order it needs; EM3 appends one row per workpiece.

## Proposed shape

```js
export default defineStation({
  code: 'JB2',
  configSchema: z.object({
    resume_root: z.string(),
    batch_size: z.number().int().positive().default(10),
    concurrency: z.number().int().positive().default(1),
  }),
  async execute(config, ctx) {
    const profile = loadProfile(config.resume_root);         // before: plain code

    const { results, counts } = await ctx.eachWorkpiece(async (wp) => {
      const pointer = wp.readJson('pointer.json');
      // …score against profile…
      wp.writeJson('score.json', score);
      return { sub_bin: 'fit', score: score.total };   // → output/fit/
    });

    await ctx.attachReport(renderLocal(import.meta.url, './report.md', { results, counts }));
    return counts;                                           // after: plain code
  },
});
```

## Second-order impacts

- **Every per-workpiece station declares `batch_size` and `concurrency`**; those that run
  serially today declare `concurrency` with default 1.
- **`eachWorkpiece` calls `attachWorkpieces` once per run**, as stations do today; a
  crash mid-batch reports none of the batch, as today.
- **`factory stations run`** must give the local `ctx` both `eachWorkpiece` and the attach
  functions from the first release.
- **Reruns get safer:** `eachWorkpiece` only takes what is still in `input/`.

## Implementation Phases

Each phase is its own commit in each repo it touches.

### Phase 1: Decide ✅
- [x] Decisions 1–9.

### Phase 2: Expand: attaching on ctx ✅
- [x] lib (`e3a16fd`): `ctx.attachReport`, `attachDocument`, `attachFile`, `attachWorkpieces`; the
      local runner hands in a disk-writing `ctx`. Imported forms still work. Tests.

### Phase 3: Expand: `ctx.eachWorkpiece` ✅
- [x] lib (`329194d`): `eachWorkpiece` (`src/each-workpiece.js`), the `wp` helper, `sub_bin`
      routing in `processWorkpiece`, `batch_size` and `concurrency` read from config, and
      `StopError`. 129 tests. Released 0.44.0 (`70a986a`, tag `v0.44.0`).
- `counts` is `{ done, failed, sub_bins: { [sub_bin]: n } }`; a row is `{ ...fields,
  workpiece_id, status: 'done' }` or `{ workpiece_id, status: 'failed', error }`.

### Phase 4: Migrate every factory to `ctx.attach*` ⏳
- [x] Committed in all 8 (a codemod, then SV1 and AV1 helpers and srga's shared handlers by
      hand); BK-DI3 (chisel, vrudhijain), BK-EM1 (vrudhijain) and srga DP3 keep the name
      `context` because they already have a local `ctx`. Push waits for the 0.44.0 bump.
- [ ] One commit per factory: every `attachX(work_record.id, …)` becomes `ctx.attachX(…)`,
      helpers take `ctx`. Factories: template, actual, alex, alex-mac, chisel, srga
      (`src/shared/`), tech, vrudhijain.

### Phase 5: Migrate every per-workpiece station to `eachWorkpiece` ❌
- [ ] One commit per factory: the loop becomes `ctx.eachWorkpiece`; factory-alex's
      `routeToOutcome` (`job-bins.js`) is deleted; chisel and vrudhijain `BK-DI1` drop their
      hand-rolled contract. Restart, run each line once, compare reports with the last run's.

### Phase 6: Contract ❌
- [ ] lib: stop exporting `processWorkpiece`, `attachReport`, `attachDocument`, `attachFile`,
      `attachWorkpieces` (and `pooled` if unused); drop the `local-` id check. Release, bump.

### Phase 7: Docs and tools ❌
- [ ] Site: `guides/process-workpieces`, `handle-failures`, `hold-work`, `station-errors`,
      `run-command-line-tools`, `report-a-run`, `report-templates`; method `doing-bin`,
      `batches`, `verdicts` where they show code.
- [ ] lib README and CLAUDE.md; factory-template CLAUDE.md; skills.
- [ ] Grep factory code for `processWorkpiece`, `pooled(`, `attach\w+\(work_record`: no hits.

### Phase 8: Checkpoint ❌
- [ ] Every line runs end to end; failed workpieces land in `failed/` with `error.txt`;
      routed workpieces reach the next station.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/define-station.js` (builds `ctx`), `src/utils/workpiece-station.js`,
  `src/utils/pooled.js`, `src/utils/workpiece-log.js`, `src/files.js`, `src/renderLocal.js`,
  `src/orchestrator.js`, `src/local-run.js`
- factories: `factory-alex/src/utils/job-bins.js`, `BK-DI1__classify_segment` in chisel and
  vrudhijain, `factory-template/src/stations/EX1__count_words/station.js`,
  `factory-alex/src/stations/SV1__fetch_and_check/station.js`
