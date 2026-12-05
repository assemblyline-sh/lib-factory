# Issue: A Second Workpiece Report in One Run Replaces the First

## Status: OPEN
## Priority: P4: no station today reports twice in one run
## Bet: assembly-line-public
## App: lib-factory (`src/each-workpiece.js`, `src/seed.js`, `src/orchestrator.js`)

## Summary

`ctx.eachWorkpiece` reports its batch with `attachWorkpieces` at the end of each call, and
`ctx.seed` reports what it created when the run ends. The Orchestrator stores the map it gets,
replacing any earlier one, and the local `workpieces.json` is overwritten. A run that reports
twice keeps only the last report.

## What We Hit

Found while writing the architecture notes (docs audit, 2026-12-05):

- `attachWorkpieces` writes `workpieces.json` and POSTs `/api/factory/attach-workpieces`
  (`src/orchestrator.js:257-276`); the Orchestrator's route updates the work record's
  `workpieces`, `done_count` and `failed_count` with the new map.
- A station that calls `eachWorkpiece` twice keeps only the second batch's outcomes.
- A station that uses both `eachWorkpiece` and `seed` keeps only the seeded ones, since
  `seed`'s report comes after `execute` ends, and it is sent even when nothing was seeded
  (`{}`).

No station file in `factories/` calls `eachWorkpiece` twice or uses both.

## Why It Matters

The run's done and failed counts, and the workpieces it lists, would be wrong with no error.

## Workaround

One `eachWorkpiece` call, or one kind of report, per run, as every station does now.

## Proposal

Collect every report of a run and send one merged map when the run ends, or have the
Orchestrator merge maps for the same work record.
