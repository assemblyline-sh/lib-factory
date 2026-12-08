# Conveyor and Watchers

Three loops in the factory session move work along a line without a run: the conveyor moves
workpieces between stations, and two watchers ask the Orchestrator for a run when work waits.
`startBinWatcher()` starts all three once the [definitions](/docs/architecture/definitions.md)
are read; the watch-lists are fixed for the session's life.

| Loop | File | Every | Acts on |
|---|---|---|---|
| Conveyor | `src/conveyor.js` | 2 s, first pass at once | Stations with a `conveyor.from` |
| Bin watcher | `src/bin-watcher.js` | 10 s, first check after 10 s | `auto_drain_enabled` stations with a conveyor |
| Intake watcher | `src/intake-watcher.js` | 10 s, first check after 10 s | `auto_drain_enabled` stations with no conveyor and a `config.watch_path` |

`src/utils/watched-stations.js` builds the three lists from the definitions read at start. A
station that was disabled (`is_enabled: false`) or archived then is in none of them. The lists
don't change until the next start: a station disabled or archived later keeps getting
workpieces in its `input/`, and its watcher keeps asking for runs, which the Orchestrator
refuses; a station enabled later gets no conveyor or watcher. An auto-drain station with
neither a conveyor nor a `watch_path` is warned about and skipped.

## The conveyor pass

`conveyOnce` walks each station's `from` bins (`EM1/output/transaction` → `bin('EM1', 'output',
'transaction')`) and takes each workpiece (`listWorkpieces`: a non-dot folder with a
`pointer.json`) on its own:

1. **Settle guard:** if the newest mtime of the folder or anything in it is under 5 s old, it
   stays for a later pass, so a folder still being written never moves half-done.
2. **Move:** `moveWorkpiece` renames it into the station's `input/`, or merges it into a
   folder of the same name already there.
3. **Log:** appends `{ ts, station, event: "conveyed", from }` to its `log.jsonl` (no `wr`: no
   run is involved).

A move that fails logs `convey_failed` with `from` and `error` on the workpiece, if it is still
there, and the pass goes on. A workpiece that vanished between listing and moving (`ENOENT`) is
skipped. The pass is synchronous `fs` work: it holds the event loop while it runs.

## Triggering a run

Each watcher tick checks its stations one by one; an error on one is logged and the rest go on.

| Watcher | Work waiting when |
|---|---|
| Bin | `input/` holds at least one workpiece (`hasWorkpiece`: the same per-folder test as `listWorkpieces`, stopping at the first hit) |
| Intake | `watch_path` (relative to the factory root) is a file over 0 bytes, or a folder with a non-dot entry; a missing path holds none |

With work waiting, `src/utils/bin-watch-trigger.js` runs:

1. `hasInFlightRun(station_id)`: `GET /api/v1/work-records?station=<id>&status=pending&limit=1`,
   then the same with `status=running`. Either row means a run is coming; skip.
2. `triggerStationRun(station_id)`: `POST /api/v1/stations/<id>/run`, which queues a work
   record. The Orchestrator refuses a disabled or archived station with a 400, logged.

Both calls use the station's database id: the work-records filter doesn't resolve short codes.
The watcher never starts the handler. The session's [polling loop](/docs/architecture/polling-loop.md)
claims the queued run on a later poll, like any other. A run takes at most its batch, so a
backlog triggers the next run once this one is done.

## Startup warnings

- A defined station with no `src/stations/<CODE>__*` folder (its runs would fail as unknown)
- A station with neither `schedule_enabled` nor auto-drain that has a conveyor or feeds one
- An intake `watch_path` that doesn't exist yet

## Related Notes

- [definitions.md](/docs/architecture/definitions.md)
- [workpiece-loop.md](/docs/architecture/workpiece-loop.md)
- [intake.md](/docs/architecture/intake.md)
- [polling-loop.md](/docs/architecture/polling-loop.md)
- [runtime-folder.md](/docs/architecture/runtime-folder.md)
