# Issue: A Seed Cut Off Before Its Registry Line Is Seeded Again Once the Conveyor Has Moved It

## Status: OPEN
## Priority: P4: needs a crash in a window of one synchronous file append
## Bet: assembly-line-public
## App: lib-factory (`src/seed.js`)

## Summary

`ctx.seed` renames the workpiece into `output/` and then appends its registry line. If the
process stops between the two, the next seed of that key recovers by finding the workpiece in
`output/`. Once the conveyor has moved it on, the recovery can't find it, and the item is
seeded again.

## What We Hit

Found while writing the architecture notes (docs audit, 2026-12-05): the recovery in
`src/seed.js:216-223` looks only at `output/<id>/`. With `workpiece_prefix`, the next id is one
past the highest in the registry, which lacks the lost line, so the second workpiece gets the
same id as the first one, now further down the line. With `workpiece_id`, it gets the same id
too, since the station names it.

## Why It Matters

The line gets the same item twice, under the same id. The conveyor's merge on a name clash
(`moveWorkpiece`) could then fold the two folders together further down.

## Workaround

None needed so far: no case has been seen.

## Proposal

Leave it until it's seen. If it is, write the registry line before the rename and treat a
line with no folder as "seeded, look for it down the line", or have recovery search every
station's bins for a `pointer.json` with the key.
