# Handler Resolution

How a factory session turns the station code of an incoming task into the function that runs
it. Factory repos don't keep a registry: `discoverStations()` walks `src/stations/` once at
startup, and `startFactory()` takes the result.

```javascript
import 'dotenv/config';
import { startFactory, startBinWatcher, discoverStations } from '@assemblyline/lib-factory';

const stations = await discoverStations(new URL('./stations', import.meta.url));

startFactory({ stations, callerUrl: import.meta.url });
startBinWatcher();
```

This is factory-template's `src/index.js`; every factory uses the same shape.

## `discoverStations(stations_dir)`

`stations_dir` is a path or a file `URL`. Each folder directly under it is read, in name
order, and only its `station.js` is imported:

| Folder | Result |
|---|---|
| No `station.js` | Skipped |
| Import throws | Throws: the session doesn't start |
| Default export isn't a `defineStation()` result | Throws `<file>: the default export is not defineStation(...)` |
| `enabled: false` | `[Factory] Skipping disabled station: <code>` |
| Folder code (before `__`) isn't the handler's `code` | Throws `<file>: code '<code>' doesn't match its folder '<folder>'` |
| Code already registered | Throws `Two stations with code '<code>': …` |
| Otherwise | `stations[code] = definition`, with `_file` set to `<folder>/station.js` and `_path` to its absolute path |

It ends with `[Factory] Discovered N stations`. Other files in a station's folder (templates,
prompts, helpers) are not imported. A handler shared by two stations lives in `src/shared/`,
and each station's `station.js` wraps it.

## Running a task

The polling loop looks up `stations[task.station.code]` for each task and wraps it with
`createStationHandler(definition)`: the config is validated and defaulted with `configSchema`,
logged as `[<code>] Config:`, and passed to `execute` (`executeTask` in `src/factory.js`):

| Lookup | The loop |
|---|---|
| No handler for the code | Logs `[Factory] wr:<id> No handler for station: <code>`, reports the run failed with `Unknown station: <code>` and `retryable: false`, so it fails without retries |
| A handler | Calls `handler(task)`. A return value is reported to `/api/factory/complete`; a throw (an invalid config included) is logged as `[Factory] wr:<id> [<code>] error: <message>` and reported to `/api/factory/failed` with `retryable: true` |

A station with `isolate: true` runs in a child process instead (`runIsolated` in
`src/isolated-run.js`): the child imports `_path`, runs the same `createStationHandler`
handler with the session's id, so attach calls carry `X-Factory-Session`, sends back the
output or the error message, and exits. The start line reads `--- wr:<id> start (isolated)`. A
child that ends without replying (a crash, `process.exit`, out of memory) is reported to
`/api/factory/failed` as `Isolated run ended without a result (exit code <n>)` or `(signal
<name>)`, with `retryable: true`. A child exits when its session does.

Every thrown error is reported as retryable: the orchestrator queues the run again, up to 3
times, and `execute` runs again from the start. An `error.retryable` property is not read.

## Why discovery

A hand-kept registry (an index mapping codes to imports) drifts: a new station whose entry
was forgotten is dispatched and fails as unknown. With discovery, adding a station is adding
its folder. The folder-code check stops a renamed folder or a copied file from running under
the wrong station.

## Related Notes

- [task-structure.md](/docs/architecture/task-structure.md)
- [polling-loop.md](/docs/architecture/polling-loop.md)
- [start-factory.md](/docs/architecture/start-factory.md)
