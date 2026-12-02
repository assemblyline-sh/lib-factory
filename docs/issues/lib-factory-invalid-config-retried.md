# Issue: An Invalid Config Is Retried Three Times

## Status: OPEN
## Priority: P3: a config that can never fit costs three extra runs and a delay before the run fails
## Bet: assembly-line-public
## App: lib-factory (`src/define-station.js`, `src/factory.js`)

## Summary

`createStationHandler` throws `[CODE] Invalid config: …` when the config doesn't fit
`configSchema`. The factory session reports every thrown error as retryable, so the
orchestrator queues the run again, up to 3 times, though no retry can succeed.

## What We Hit

Noticed while documenting station errors (2026-12-03): `reportFailed(work_record_id, error,
retryable = true)` in `src/factory.js`, and nothing marks the config error otherwise.

## Why It Matters

The run fails only after four attempts, and its activity shows three retries of an error
a person must fix.

## Workaround

Read the error after the first attempt and fix the station's config.

## Proposal

Throw a non-retryable error for an invalid config (an error class or a `retryable: false`
property the session reads), so the run fails on the first attempt. The same mark could let
a handler fail a run without retries.
