# D3 — The conveyor is a station field (`conveyor.from`), not a step

- **Status:** Accepted — 2026-12-02 (lib-factory 0.39.0 adds it, 0.40.0 removes the step;
  al-control 0.6.0, al-orc 0.6.0, the orchestrator, control-room)
- **Scope:** the `lib-factory:move_files` step and every reader of its config; station files
  in every factory
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 3;
  [polling-loop.md](../architecture/polling-loop.md)

## Decision

- **A station names the bins it takes work from:** `"conveyor": { "from": "EM0/output" }`,
  or a list, sub-bins allowed. The target is always the station's own `input/`. Nothing else
  is configurable: no target, mode, report or batch size.
- **The factory session moves work, every 2 s, with no run.** The bin watcher starts the
  conveyor; it moves every finished workpiece from each enabled station's `from` bins. The
  orchestrator plays no part in moving, and a move makes no work record or document.
- **Only finished workpieces move:** one whose folder or files changed in the last 5 s waits
  for a later pass (the settle guard).
- **Each workpiece moves on its own.** Its `log.jsonl` gets `conveyed` (with `from`) or
  `convey_failed`; one failure doesn't hold back the rest.
- **Disabled and archived stations get nothing;** work waits in the bin it comes from.
- **One trigger rule:** a watched station starts when its own `input/` has work and nothing is
  in flight. JB1 (four sources) can now be watched.
- **The step is gone** (0.40.0): a station file that still has `lib-factory:move_files` stops
  the session at boot, naming `conveyor.from`, and the orchestrator refuses the slug on create
  and update.

## Why

- **The conveyor was a step because that was the easiest place to build it.** It used
  nothing a step brings: the target was always the station's `input` (61 of 61), `mode` was
  ignored, and the `report` option was unused.
- **Five readers dug `steps[0].config.source_bin` out of the steps array** (bin-watch,
  al-control, control-room housekeeping, the orchestrator graph, the docs). Now they read one key.
- **Two trips through the queue per run,** one at a time across the session (all 61 shared one
  slug), plus a "Move Files" document per run, all for a rename.
- **A batch size didn't protect anything:** a rename on one disk copies no bytes. The real risk
  was one bad workpiece stopping the rest, which `moveWorkpieces` did by throwing on the first
  failure. The batch belongs to the station, and every station now caps its own.
- **After this, every station has exactly one real step,** so stage 4 (remove steps) is a
  rename, not a merge.

## Consequences

- **Work waits one bin later:** in the next station's `input/`, not the previous `output/`.
- Old work records keep their "Move Files" documents; no backfill.
- The orchestrator stores `conveyor` (a column) so `al-orc stations push`/`pull` round-trip
  it; it reads it for nothing else.
- `dependencies` is unchanged and still kept by hand; the graph view moves to the
  orchestrator's `docs/wip/line-visualisation.md`.
- `scripts/migrate-conveyor.js` (lib repo, not in the package) rewrites station files. It stays
  until the Ather laptop's factories run it ([ae-lp-factories.md](../wip/simplify/ae-lp-factories.md)).
- Until then those factories can't push a station that still has the step: the orchestrator
  refuses it.
