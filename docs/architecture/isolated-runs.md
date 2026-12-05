# Isolated Runs

A station with `isolate: true` runs each run in a child process, so its CPU work blocks only the
child and a crash ends only the run. The factory session still claims the run and reports it.

## Where it branches

`executeTask` in `src/factory.js` reads `isolate` from the station's definition:

| `isolate` | Runs |
|---|---|
| `false` (default) | `createStationHandler(definition)(task)` in the session's process |
| `true` | `runIsolated(task, definition._path, session_id)` in `src/isolated-run.js` |

`_path` is the absolute path of `station.js`, set by `discoverStations`. A definition without
it rejects with `isolate: true needs the station's file; pass stations from discoverStations`.
Either way, the station counts as running for `X-Exclude-Stations` until the promise settles.

## The child

`runIsolated` forks `src/isolated-run-child.js` once per run and sends one IPC message:

```javascript
{ task, station_path, session_id }
```

The child:

1. Sets the session id (`setSessionId`), so its attach calls send `X-Factory-Session`
2. Imports `station_path` fresh and takes its default export
3. Runs `createStationHandler(station)(task)`: config validation, `ctx`, `execute`, `finish`
4. Replies `{ output }` or `{ error: message }`, and calls `process.exit(0)` once it is sent

Exiting right after the reply means a timer or open connection the station left can't keep the
child alive. The child inherits the session's stdio, environment and working directory, so its
log lines land in the session's log and `.factory/` resolves to the same folder. Module-level
state starts empty on every run.

## Results

The session keeps the last message and settles on the child's `exit`:

| Child | `runIsolated` | Reported |
|---|---|---|
| Replied `{ output }` | Resolves with `output` | `/api/factory/complete` |
| Replied `{ error }` | Rejects with `new Error(error)` | `/api/factory/failed`, `retryable: true` |
| Exited without a reply (crash, `process.exit`, out of memory) | Rejects `Isolated run ended without a result (exit code <n>)` or `(signal <name>)` | `/api/factory/failed`, `retryable: true` |
| Failed to start (`error` event) | Rejects with that error | `/api/factory/failed`, `retryable: true` |

The reply crosses IPC as JSON: the output must serialise, and an error arrives as its message
only.

## Shutdown

The child exits with code 1 on `disconnect`, when its IPC channel to the session closes. A
session that stops, cleanly or not, takes its children with it; the run is cut off as
[graceful-shutdown.md](/docs/architecture/graceful-shutdown.md) describes.

## Local runs

`factory stations run` calls `createStationHandler(definition, { local: true })` directly and
never reads `isolate`: a local run is always in-process.

## Related Notes

- [handler-resolution.md](/docs/architecture/handler-resolution.md)
- [polling-loop.md](/docs/architecture/polling-loop.md)
- [graceful-shutdown.md](/docs/architecture/graceful-shutdown.md)
- [local-station-runner.md](/docs/architecture/local-station-runner.md)
