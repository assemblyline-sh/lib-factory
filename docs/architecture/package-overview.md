# Package Overview

`@assemblyline/lib-factory` is the runtime for Assembly Line factories. It handles
orchestrator communication, station handlers, bins and workpieces, and document
generation.

## What It Provides

- **Factory session** - Starts, polls the orchestrator for station runs, reports results
  ([start-factory.md](/docs/architecture/start-factory.md), [polling-loop.md](/docs/architecture/polling-loop.md),
  [graceful-shutdown.md](/docs/architecture/graceful-shutdown.md), [environment-variables.md](/docs/architecture/environment-variables.md))
- **Stations** - Discovered by code, one handler per task ([handler-resolution.md](/docs/architecture/handler-resolution.md),
  [task-structure.md](/docs/architecture/task-structure.md))
- **Isolated runs** - An `isolate: true` station's run in a child process ([isolated-runs.md](/docs/architecture/isolated-runs.md))
- **Definitions** - This location's lines and stations, read at start ([definitions.md](/docs/architecture/definitions.md))
- **Orchestrator integration** - Attaching documents, reports and workpiece outcomes to work records
  ([attach-document.md](/docs/architecture/attach-document.md), [attach-report.md](/docs/architecture/attach-report.md))
- **Template system** - EJS-based markdown document generation (`renderLocal`)
- **Bins and workpieces** - The runtime folder and station bins ([runtime-folder.md](/docs/architecture/runtime-folder.md))
- **The workpiece loop** - `ctx.eachWorkpiece` and the doing-bin contract ([workpiece-loop.md](/docs/architecture/workpiece-loop.md))
- **Intake** - `ctx.seed`, the intake registry and `ctx.cursor` ([intake.md](/docs/architecture/intake.md))
- **Conveyor and watchers** - Moving workpieces between stations, triggering auto-drain runs
  ([conveyor-and-watchers.md](/docs/architecture/conveyor-and-watchers.md))
- **The `factory` command** - Run and list a factory's stations locally ([local-station-runner.md](/docs/architecture/local-station-runner.md))

## Usage

```javascript
const stations = await discoverStations(new URL('./stations', import.meta.url));
startFactory({ stations, callerUrl: import.meta.url });
startBinWatcher();
```

The full entry point is in [handler-resolution.md](/docs/architecture/handler-resolution.md).

## Related Notes

- [start-factory.md](/docs/architecture/start-factory.md)
- [environment-variables.md](/docs/architecture/environment-variables.md)
