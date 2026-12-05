# Polling Loop

The loop that claims runs from the orchestrator and runs them. Runs of different stations
run side by side; a station never runs twice at once.

## Flow

1. GET `/api/factory/poll` with auth headers and the codes of the stations running now
2. If a task comes back, start its handler without waiting for it, and note its station as running
3. Wait `POLL_INTERVAL_MS` (default 2000ms), then poll again
4. When a handler finishes, report success or failure, and the station is free again

The orchestrator hands out the oldest queued, unclaimed run at the session's org and
location. A long run (a multi-GB upload) holds only its own station. Other stations keep
claiming and running, and the session keeps polling, so it never goes quiet long enough to
expire.

## One run per station

Two runs of one station would pick up the same workpieces from its input bin. So each poll
sends `X-Exclude-Stations` with the codes running now, and the orchestrator doesn't hand out
another run of those stations. (Moving work between stations is not a run: the conveyor
runs in the session, see [conveyor-and-watchers.md](/docs/architecture/conveyor-and-watchers.md).)

Stations share one Node process unless the station sets `isolate: true`
([isolated-runs.md](/docs/architecture/isolated-runs.md)). A station that does long synchronous
work in the session's process (`execFileSync`, a `readdirSync` walk) holds up the others while
it runs; one that awaits does not.

## Poll Request Headers

```
api-key: {ORCHESTRATOR_API_KEY}
api-secret: {ORCHESTRATOR_API_SECRET}
X-Location: {FACTORY_LOCATION}
X-Factory-User-Agent: {user agent}
X-Factory-Session: {session id, after the first poll}
X-Exclude-Stations: {code,code — only while stations run}
```

## After Execution

- Success: POST `/api/factory/complete` with `{ work_record_id, output }`
- Failure: POST `/api/factory/failed` with `{ work_record_id, error, retryable }`. A
  retryable failure is queued again (up to 3 retries) and keeps its place in the queue.

## Related Notes

- [task-structure.md](/docs/architecture/task-structure.md)
- [handler-resolution.md](/docs/architecture/handler-resolution.md)
- [graceful-shutdown.md](/docs/architecture/graceful-shutdown.md)
- [isolated-runs.md](/docs/architecture/isolated-runs.md)
