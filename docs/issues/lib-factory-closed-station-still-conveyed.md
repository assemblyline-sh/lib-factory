# Issue: A Station Disabled or Archived After Start Keeps Getting Workpieces

## Status: OPEN
## Priority: P3: turning a station off doesn't stop work piling into it until the session restarts
## Bet: assembly-line-public
## App: lib-factory (`src/utils/watched-stations.js`, `src/bin-watcher.js`)

## Summary

The factory session builds its conveyor and watcher lists once, from the definitions it reads
at start. `is_enabled` and archiving apply at once only to runs: the Orchestrator refuses to
queue a run of a disabled or archived station. The conveyor and the watchers keep the state
they read at start.

## What We Hit

Found while writing the architecture notes (docs audit, 2026-12-05):

- `resolveConveyorStations` and `resolveWatchedStations` skip closed stations
  (`src/utils/watched-stations.js:41-43`), but are called once in `startBinWatcher`
  (`src/bin-watcher.js:81-82`).
- A station disabled or archived after start keeps getting workpieces moved into its
  `input/`. While it has work, its bin watcher calls `POST /api/v1/stations/:id/run` every 10 s
  and logs the Orchestrator's 400 (`Station is disabled` / `Station is archived`).
- A station enabled after start gets no conveyor or watcher until the next restart.
- The README says the opposite (`README.md:80-81`: "Config, cron and `is_enabled` are the
  Orchestrator's and take effect at once"). The Orchestrator's restart warnings don't cover
  `is_enabled`.

## Why It Matters

Turning a station off is how someone stops a line that's misbehaving. Work keeps arriving at
the station anyway, and its log fills with a refusal every 10 seconds.

## Workaround

Restart the factory session after disabling, enabling or archiving a station.

## Proposal

Either re-read `is_enabled` and `archived_at` while the session runs (re-fetch the stations on
an interval, or check before each convey and trigger), or add `is_enabled` and archiving to
the Orchestrator's restart warnings and the docs. The first is a lib change; the second is
documentation and an Orchestrator change.
