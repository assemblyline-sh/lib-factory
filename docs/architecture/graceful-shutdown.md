# Graceful Shutdown

A factory session registers handlers for `SIGTERM` and `SIGINT` (pm2 sends `SIGINT` on
restart).

## Behavior

1. POST `/api/factory/disconnect`, which frees the location for the next session
2. Exits. Tasks still running stop with the process; an isolated station's child process
   exits when it loses its connection to the session

The next session empties every `doing/` bin at boot, so a workpiece whose run was cut
off is redone from `input/` by the station's next run. The run itself stays `running` on
the orchestrator until it times out (240 minutes), and the station's schedule and watchers
start no new run of it until then.

## Why It Matters

- The location is free for the restarted session immediately, not after the 5-minute expiry

## Related Notes

- [polling-loop.md](/docs/architecture/polling-loop.md)
- [start-factory.md](/docs/architecture/start-factory.md)
- [isolated-runs.md](/docs/architecture/isolated-runs.md)
