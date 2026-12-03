# D5 — The lib runs the workpiece loop; a station attaches through its context

- **Status:** Accepted — 2026-12-03 (lib-factory 0.44.0 adds `ctx.attach*` and
  `ctx.eachWorkpiece`, 0.45.0 adds `{ wait }`, 0.46.0 removes `processWorkpiece` and the
  imported attach calls; every factory, the site, the skills plugin)
- **Scope:** how a station works through the workpieces in its `input/`, where they go, and
  how it attaches anything to its run
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 5;
  [D4](0004-a-station-is-one-handler.md), which made every station one `execute`;
  [the waiting-work issue](../issues/method-waiting-work-sits-in-input.md), which decision 6
  below depends on

## Decision

1. **A station keeps one shape, `execute(config, ctx)`.** Work before and after the loop is
   plain code in it. No `each` key with setup and teardown hooks.
2. **`ctx.eachWorkpiece(fn)` runs the loop.** It takes up to `config.batch_size` workpieces
   from `input/` in name order, runs `fn(wp)` on each in `doing/` with up to
   `config.concurrency` at once, moves each by the doing-bin contract, reports every
   workpiece to the run once at the end, and returns `{ results, counts }`. A station
   declares `batch_size` and `concurrency` in its own `configSchema`; the lib adds no
   defaults and throws without them.
3. **`wp` has small helpers:** `id`, `dir`, `readJson`, `writeJson`, `readText`,
   `writeText`, `log`.
4. **What `fn` returns routes the workpiece:** nothing to `output/`; `{ sub_bin: 'x' }` to
   `output/x/`, the method's word for those folders.
5. **Failed workpieces don't fail the run.** A throw fails that workpiece; the run completes
   with the count. `throw new StopError(msg)` says the station itself is broken: the batch
   stops, that workpiece stays in `input/`, what finished is reported, and the run fails as
   retryable.
6. **A workpiece can wait, for now:** `{ wait: '<reason>' }` leaves it in `input/`,
   untouched and unreported, counted as waiting. Where waiting work should sit is open (P2
   issue); this return changes with that answer.
7. **Attaching goes through `ctx`,** bound to the run: `ctx.attachReport(content)`,
   `attachDocument`, `attachFile`, and `attachWorkpieces` for a line-head reporting the
   workpieces it created. A local run builds its handler with `{ local: true }`.
8. **Each station keeps its own report**, rendered from `results` and `counts`. No lib
   default report.

## Why

- **53 stations repeated the same 40 lines around a 20-line core:** list the input, batch,
  pool, run the doing-bin contract, route to a sub-bin, build the done/failed map, report.
  Each copy was a place to get the contract or the counts subtly wrong; 39 listed `input/`
  with `readdirSync` instead of `listWorkpieces`, and two hand-rolled the whole contract.
- **Every attach call repeated the run's id** (about 200 calls), and local runs worked by the
  lib recognising `local-` ids in every attach call.
- **Hooks were the alternative and cost more.** Setup, teardown and run-level work differ per
  station; as plain code around one call they need no new concepts.
- **A broken station must not empty `input/` into `failed/`.** Expired credentials used to
  fail a whole batch workpiece by workpiece, each needing a manual retry.

## Consequences

- **Station code shrank:** the template's `EX1` went from 50 lines to 23; factory-alex's
  `job-bins.js` and chisel and vrudhijain's hand-rolled `BK-DI1` contract are gone.
- **Behaviour changes, accepted:**
  - BK-DI1 sends a split bundle to `output/split/` (a sub-bin nothing takes from) as well as
    `done/`; vrudhijain's BK-EM1 trace reads it there.
  - EM3 appends one Sheets row per workpiece (header read once per run).
  - BK-BF1 processes statements in name order, not by period, so a successor may wait one
    extra run.
  - JB5 no longer writes `waiting_since.json`.
  - A workpiece whose own files can't be read now fails alone instead of crashing the run
    (TD2, BK-BF1).
- **One `eachWorkpiece` call per run.** The orchestrator replaces a run's workpiece map on
  each `attach-workpieces`, so a second call in one run would erase the first's. No station
  does it; noted, not guarded.
- **If the lib's own file moves fail mid-batch**, the error isn't a `StopError` and nothing
  of that batch is reported. Not seen; noted.
- **`pooled` stays exported:** AV1 and BL1 use it for work that isn't the workpiece loop.
- **Breaking for a factory on 0.45 or earlier that still imports them:** move station loops to `ctx.eachWorkpiece` and
  attach calls to `ctx`, then bump. The public skill `migrate-worker-to-factory` lists the
  changes.
