# Issue: A `StopError` in One Seed Doesn't Stop the Seeds Queued Behind It

## Status: OPEN
## Priority: P4: no station seeds concurrently today
## Bet: assembly-line-public
## App: lib-factory (`src/seed.js`)

## Summary

`ctx.seed` runs seeds one at a time on a promise queue. The queue swallows each seed's
rejection, so a `StopError` thrown by one seed rejects only that call. Seeds already queued
behind it still run.

## What We Hit

Found while writing the architecture notes (docs audit, 2026-12-05): `src/seed.js:277-278`
chains each call with `queue = run.then(() => undefined, () => undefined)`. A station that
starts several seeds at once (`Promise.all` over `ctx.seed(…)`) and hits a broken source in
the first keeps calling `fn` for the rest. None of the 28 files in `factories/` that call
`ctx.seed` starts seeds concurrently: each awaits one before the next.

## Why It Matters

`StopError` means "the station is broken, stop". With concurrent seeds it doesn't stop: every
queued seed calls the broken source again, and each fails.

## Workaround

Await each `ctx.seed` before calling the next, as every station does now.

## Proposal

After a `StopError`, have the queued seeds reject with the same error without calling `fn`
(a `stopped` flag in `createSeed`, as `eachWorkpiece` has).
