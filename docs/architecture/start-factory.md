# startFactory Function

The entry point of a factory session: checks the environment, recovers from a crash, and runs
the polling loop until the process is stopped or the orchestrator ends the session.

```javascript
import { startFactory } from '@assemblyline/lib-factory';

startFactory({
  stations,                      // Required: station handlers by code, from discoverStations()
  callerUrl: import.meta.url     // Required: finds the factory's package.json for the user agent
});
```

Factory repos build `stations` with `discoverStations()`; see
[handler-resolution.md](/docs/architecture/handler-resolution.md). Station discovery and
`startBinWatcher()` are not part of `startFactory`: the factory's `src/index.js` calls them.
`startFactory` reads the definitions only for the pre-start check below; `startBinWatcher()`
shares the same read ([definitions.md](/docs/architecture/definitions.md)), and each task carries
its own config.

## Startup Sequence

1. `validateEnv()`: exits with code 1, naming each missing variable, if `ORCHESTRATOR_API_KEY`,
   `ORCHESTRATOR_API_SECRET` or `FACTORY_LOCATION` is unset
2. `moveOldRuntimeFolders()`: moves an old `temp/` runtime into `.factory/`
   ([runtime-folder.md](/docs/architecture/runtime-folder.md))
3. `buildUserAgent({ callerUrl })`: builds the `X-Factory-User-Agent` string once
4. Prints the start banner (orchestrator URL, location, poll interval, user agent)
5. The pre-start check: `checkOutputs()` on the location's stations
   ([D9](/docs/decisions/0009-stations-declare-their-outputs.md)). On any problem it prints each
   one and exits with code 1, before the first poll, so no run is claimed.
6. `cleanupOrphanedDoing()`: empties every station's `doing/` bin, left by a crashed run, and
   logs each workpiece it discarded. The originals are still in `input/`.
7. Registers `SIGTERM` / `SIGINT` handlers: [graceful-shutdown.md](/docs/architecture/graceful-shutdown.md)
8. Enters the [polling loop](/docs/architecture/polling-loop.md)

## Session

The orchestrator assigns a session id on the first poll (`[Factory] Session established: <id>`);
the factory sends it back as `X-Factory-Session` on every later request. Two poll answers end
the process:

| Answer | Meaning | Exit |
|---|---|---|
| `409` | Another session already holds this org and location (one session per org and location) | Logs why, then exits `1`: a restart would be refused again, so a supervisor's restart loop shows as failing instead of spinning quietly |
| `session_closed: true` | The orchestrator ended this session (an admin closed it, or it was evicted) | Exits `0`, so pm2 restarts it and a fresh session registers |

## Related Notes

- [polling-loop.md](/docs/architecture/polling-loop.md)
- [handler-resolution.md](/docs/architecture/handler-resolution.md)
- [environment-variables.md](/docs/architecture/environment-variables.md)
- [graceful-shutdown.md](/docs/architecture/graceful-shutdown.md)
- [definitions.md](/docs/architecture/definitions.md)
