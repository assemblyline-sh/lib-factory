# The Workpiece Loop

`ctx.eachWorkpiece(fn)` (`src/each-workpiece.js`) takes a batch from the station's `input/` and
runs `fn` on each workpiece under the doing-bin contract (`processWorkpiece` in
`src/utils/workpiece-station.js`). It reports the batch to the run once, at the end.

## The batch

- `config.batch_size` and `config.concurrency` must be positive integers, or the call throws
  before touching a bin.
- The batch is `listWorkpieceBatch(input/, batch_size)`: non-dot folders with a
  `pointer.json`, in name order, and it stops once it has `batch_size` of them. A workpiece
  the conveyor adds during the run waits for the next one.
- `pooled` (`src/utils/pooled.js`) starts `concurrency` drains; each takes the next workpiece
  when its last one ends. Results keep batch order.

## The doing-bin contract

For one workpiece:

1. Remove any stale `doing/<id>/`, then **copy** `input/<id>/` to `doing/<id>/`. The original
   stays in `input/` until the end.
2. Log `station_started` in the copy's `log.jsonl`.
3. Call `fn` with `wp.dir` set to the copy.
4. Route by what `fn` did:

| `fn` | `doing/<id>/` | `input/<id>/` | Row |
|---|---|---|---|
| Returns nothing or no `sub_bin` | Logs `station_complete`, renamed to `output/<id>/` | Renamed to `done/<id>/` | `done` |
| Returns `{ sub_bin: 'x' }` | Logs `station_complete` with `sub_bin`, renamed to `output/x/<id>/` | Renamed to `done/<id>/` | `done` |
| Returns `{ wait: '<reason>' }` | Removed | Stays | `waiting` |
| Throws | Logs `station_failed`, then removed | Renamed to `failed/<id>/`, with the copy's `log.jsonl`, `error.json` and `error.txt` | `failed` |
| Throws `StopError` | Removed | Stays | none |

A workpiece already at the destination (`output/`, `done/`, `failed/`) is replaced. An invalid
`sub_bin` (outside `[A-Za-z0-9_-]`) or an empty or non-text `wait` counts as a throw. So does a
bin the station's declared `outputs` don't list (`output/<sub_bin>`, or `output` when there's
no `sub_bin`), when the station has `outputs` (task.station.outputs, from the Orchestrator;
[D9](/docs/decisions/0009-stations-declare-their-outputs.md)). A failed
workpiece lands in `failed/` as it came in: what `fn` wrote to the copy is gone, except its log.
`error.json` holds the error's name, message, stack and own properties; `error.txt` is the same,
readable, with `body` cut at 500 characters.

## StopError

A `StopError` means the station is broken, not the workpiece. No new workpiece starts; ones
already running finish and are reported. After the report, `eachWorkpiece` rethrows it, and the
run fails as retryable like any throw. Any other failure stays with its workpiece; the batch
goes on.

## The report

When the pool ends, `attachWorkpieces({ <id>: 'done' | 'failed' })` sends one call for the
batch (waiting workpieces aren't in it) and writes `workpieces.json` in the run's work record
folder. It logs `[CODE] N done, F failed, W waiting of B` and returns `{ results, counts }`.

## Orphaned `doing/`

A workpiece left in `doing/` means the process stopped mid-run. `startFactory()` calls
`cleanupOrphanedDoing()` before its first poll: it removes every non-dot folder in every
station's `doing/`. The original is still in `input/`, so the next run redoes it from the start.

## Related Notes

- [conveyor-and-watchers.md](/docs/architecture/conveyor-and-watchers.md)
- [intake.md](/docs/architecture/intake.md)
- [runtime-folder.md](/docs/architecture/runtime-folder.md)
- [start-factory.md](/docs/architecture/start-factory.md)
