# CLAUDE.md

> **Assembly Line fork** of FinOpsBricks' lib-worker (remote `finopsbricks`). History starts
> fresh at 0.1.0; the history before it is in the private repo
> `assemblyline-sh/lib-factory-archive` (remote `archive`). Fixes from lib-worker carry over
> with `git cherry-pick` (unrelated histories apply as patches).
> Workspace rules and vocabulary: `CLAUDE.md` in the workspace folder above this repo (`../..`).

Guidance for Claude Code when working with this package.

## Overview

`@assemblyline/lib-factory` is the runtime every factory repo depends on. It provides:

- **Factory session** — `startFactory()` polls the orchestrator for station runs, runs them,
  reports results, and holds one session per org and location
- **Stations** — `defineStation()` with Zod config validation; `discoverStations()` finds
  `src/stations/<CODE>__<name>/station.js` by code
- **Orchestrator integration** — attaching documents, files, reports and workpiece outcomes
  to a run's work record, through the station context (`ctx.attachReport(…)`)
- **Template rendering** — `renderLocal`: an EJS template next to the station
- **Bins and workpieces** — station bin paths, `ctx.seed` (a line head creates workpieces; the lib
  keeps its intake registry), `ctx.eachWorkpiece` (a batch of `input/`
  under the 5-bin doing-bin contract), workpiece movement, `log.jsonl`
- **Conveyor** — moves workpieces into a station's `input/` from the bins its
  `conveyor.from` names, every 2 s, in the factory session
- **Watchers** — bin watcher (conveyor stations, on `input/`) and intake watcher (line-heads)

### Related Repositories

Part of **Assembly Line** (GitHub org `assemblyline-sh`; in the workspace, paths are relative to `../..`):

- **`apps/orchestrator.assemblyline.sh`** — dispatches station runs to factory sessions and keeps
  work records.
- **`factories/*`** — factory repos that consume this package; `factory-template` is the
  starter.
- **`cli/al-control`** — the control room CLI: bins, workpieces and processes of any factory,
  on any host. Running stations locally is this package's `factory` command (`bin/factory.js`);
  `cli/al-factory`, which did both, is deprecated.
- **`cli/al-orc`** — the orchestrator's CLI: lines, stations, runs, work records.

Optional station libraries (AI, Google, email) live outside this repo; they don't import this
one, so factories use them unchanged.

## Package Structure

```
bin/
└── factory.js                # `factory` command (stations list/run)
scripts/                      # One-off migrations, run in a factory's root (--dry-run first)
├── migrate-conveyor.js       # Stage 3: a move_files step 0 becomes conveyor.from
├── migrate-to-stations.js    # Stage 4: src/steps → src/stations, steps → config
├── migrate-intake-registry.js # Stage 6: an intake registry → { workpiece_id, dedup_key, seeded_at }
└── check-intake.js           # Stage 6: a line head with a stand-in ctx.seed that only looks keys up
src/
├── index.js                  # Main exports
├── cli/                      # The `factory` command: index (args), run-station, errors (CliError)
├── factory.js                # startFactory — factory session loop
├── validate-env.js           # Fail-fast env validation
├── orchestrator.js           # The attach calls; internal, a station uses ctx.attachX
├── define-station.js         # defineStation, createStationHandler, the station context (ctx)
├── isolated-run.js           # runIsolated — an `isolate: true` station's run in a child process
├── isolated-run-child.js     # The child: imports the station, runs its handler, replies, exits
├── each-workpiece.js         # ctx.eachWorkpiece — a batch of input/ under the doing-bin contract
├── seed.js                   # ctx.seed, ctx.cursor — a line head creates workpieces; the lib keeps the intake registry
├── discover-stations.js      # discoverStations — by code, from src/stations/
├── local-run.js              # runStationLocally — a `local: true` handler; attachments stay on disk
├── renderLocal.js            # Co-located EJS template rendering
├── factoryPaths.js           # .factory/: bin(), workRecordDir(), workRecordFile(); moveOldRuntimeFolders (called by the entry points)
├── files.js                  # moveWorkpiece(), listWorkpieces(), isWorkpieceDir()
├── conveyor.js               # conveyOnce, startConveyor — conveyor.from into input/
├── definitions.js            # loadDefinitions — this location's lines and stations from the orchestrator, at start; writes .factory/factory.json
├── bin-watcher.js            # startBinWatcher — starts the conveyor, triggers auto_drain_enabled stations
├── intake-watcher.js         # startIntakeWatcher — triggers auto_drain_enabled line-heads
└── utils/
    ├── watched-stations.js   # Stations this session's location watches
    ├── bin-watch-trigger.js  # In-flight check + station run trigger
    ├── workpiece-station.js  # Internal: one workpiece's doing-bin run (for eachWorkpiece), StopError, cleanupOrphanedDoing
    ├── workpiece-log.js      # logEvent → {wp}/log.jsonl
    ├── pooled.js             # pooled — an async function over items, bounded concurrency
    ├── markdown.js           # stripFrontmatter, countWords
    ├── orchestrator-url.js   # orchestratorUrl — ORCHESTRATOR_URL, else the hosted Orchestrator
    └── build-user-agent.js   # Factory session user-agent string
```

## Usage

Factory repos consume this package:

```javascript
import 'dotenv/config';
import { startFactory, startBinWatcher, discoverStations } from '@assemblyline/lib-factory';

const stations = await discoverStations(new URL('./stations', import.meta.url));
startFactory({ stations, callerUrl: import.meta.url });
startBinWatcher();
```

## Environment Variables

This package uses `process.env` directly. No config abstraction. Required vars are
validated at startup by `validateEnv()`. See `.env.example`.

## Releasing

Releases are git tags (`v0.1.0`) and npm versions of `@assemblyline/lib-factory`. After
`/release` updates the version, tag, push and `npm publish`, then run `/bump-dependents` to
move every factory repo in the workspace to the new version.

## Key Principles

1. **No config object** - Use `process.env` directly throughout
2. **Fail fast** - Missing required env vars cause immediate exit
3. **Defaults in .env.example** - Not in code

## Documentation

- [assemblyline.sh/docs](https://assemblyline.sh/docs) — concepts, quickstart, using agents
- `docs/` in this repo — architecture notes, decisions and work in progress
