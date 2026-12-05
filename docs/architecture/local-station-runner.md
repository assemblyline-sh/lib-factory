# Local Station Runner

`factory stations run <CODE>` runs one station on the developer's machine, outside a factory
session. It ships with lib-factory (`bin/factory.js`, code in `src/cli/` and
`src/local-run.js`), so a factory runs its stations with the lib-factory version it pins.

## Why it lives here

The station imports `@assemblyline/lib-factory`. The runner calls `discoverStations` and
`createStationHandler`, which builds the station's context (`ctx`). If the runner used a
different copy of the library from the stations, the station would run against another
version's context, and a `StopError` it imports would not be the class the runner's
`ctx.eachWorkpiece` checks for. A global CLI had to reach into the factory's `node_modules` by
path to avoid that. A `bin` inside the package imports the library by relative path, so it is
always the same copy.

## The local task

`runStationLocally()` gives the station a task shaped like the Orchestrator's:

```javascript
{
  station: { code, config },
  work_record: { id: 'local-wr-1792402757306' },
  org_id: 'local',
}
```

The runner builds the handler with `createStationHandler(definition, { local: true })`. The
`local-` id only names the run's folder: `local` is what makes `ctx.attachReport` and the other
attach calls write their file under `.factory/work_records/<id>/`, then return without calling
the Orchestrator. `ctx.seed` and `ctx.cursor` still write the station's real registry, cursor
and `output/` ([intake.md](/docs/architecture/intake.md)).

The handler runs in the command's own process, even for a station with `isolate: true`: the
runner never reads `isolate` ([isolated-runs.md](/docs/architecture/isolated-runs.md)).

## Config and conveyor

- The config is the station's `config` as the Orchestrator holds it (`GET
  /api/v1/stations/<CODE>`), or nothing (`--empty`). Without `--empty`, a station the
  Orchestrator doesn't define is an error. Each `--set key=value` then replaces one top-level key, its
  value read as JSON, else as text. `al-orc stations run --set` is spelt the same.
- The config is passed as is, like a factory session does, and validated by the station's
  `configSchema`.
- Before the handler runs, one conveyor pass moves the station's `conveyor.from` bins into
  its `input/`, as the factory session's conveyor would, without the settle wait.
- The output is written to `.factory/runs/<CODE>.json`.
- `.env` is loaded from the factory root before the stations are imported.
- The registry is the factory's `src/stations/`.

## Related Notes

- [task-structure.md](/docs/architecture/task-structure.md)
- [runtime-folder.md](/docs/architecture/runtime-folder.md)
- [isolated-runs.md](/docs/architecture/isolated-runs.md)
- [conveyor-and-watchers.md](/docs/architecture/conveyor-and-watchers.md)
