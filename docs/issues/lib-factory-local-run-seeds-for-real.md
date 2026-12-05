# Issue: A Local Run of a Line Head Seeds Into the Real Line, Unreported

## Status: OPEN
## Priority: P3: a test run of a line head puts real workpieces on the line with no work record
## Bet: assembly-line-public
## App: lib-factory (`src/define-station.js`, `src/seed.js`)

## Summary

`factory stations run <CODE>` builds the handler with `{ local: true }`, which keeps the
attach calls on disk. `ctx.seed` and `ctx.cursor` don't take `local`: a local run writes the
station's real intake registry, `cursor.json` and `output/`, and the session's conveyor moves
what it seeded down the line. The Orchestrator has no record of those workpieces.

## What We Hit

Found while writing the architecture notes (docs audit, 2026-12-05): `createStationContext`
passes `local` to the attach calls only (`src/define-station.js:59-75`); `createSeed` writes
under `bin(code, …)` either way (`src/seed.js:156-158`). `ctx.eachWorkpiece` does the same
with `input/`, `output/`, `done/` and `failed/`.

## Why It Matters

Testing a line head with `factory stations run` on the host that runs the factory seeds for
real: the items are marked seen in the registry, the cursor moves, and the workpieces flow on
with no work record showing where they came from.

## Workaround

Run a line head locally only on a copy of the factory, or with config that points it at a
test source.

## Proposal

Decide what a local run is for. If it's a real run started by hand, say so in the docs and
leave the code. If it's a test, give it its own runtime folder (or a `--dry-run` that uses a
stand-in `ctx.seed`, like `scripts/check-intake.js`).
