# Intake: How a Line Head Seeds Workpieces

`ctx.seed(options, fn)` (`src/seed.js`) creates one workpiece in a line head's `output/`. The
lib keeps the intake registry, so an item taken in once is never seeded again.

## Files

Both live in `.factory/stations/<CODE>/`, next to the bins:

| File | Holds |
|---|---|
| `intake-registry.jsonl` | One line per item: `{ workpiece_id, dedup_key, seeded_at }`; a skip adds `reason`, with `workpiece_id: null` |
| `cursor.json` | The value of `ctx.cursor.set()`, as JSON |

The registry is read on the first seed that needs it, kept in memory with a set of its keys,
and appended to with `appendFileSync`. A line that doesn't parse (a crash mid-append) is skipped
with a warning. A seed without `dedup_key` writes no line.

## One seed

Seeds run one at a time, in call order: each call chains onto a promise queue, so even
`Promise.all` over seeds runs them in turn. Options are checked first, and a bad one throws
from `ctx.seed` itself (exactly one of `workpiece_prefix` or `workpiece_id`; a prefix needs a
`dedup_key`; the name isn't empty, has no `/` or `\`, doesn't start with `.`).

1. **Limit:** with `config.max_seed_per_run`, once that many are seeded this run, return `limit`.
2. **Dedup:** a `dedup_key` in the registry returns `seen`; `fn` isn't called.
3. **Id:** `workpiece_id` as given, or `<workpiece_prefix>-<N>`, N one past the highest
   `<prefix>-<N>` in the registry. Skip lines have no id, so a skip uses no number.
4. **Clash:** `output/<id>/` already there returns `failed`, unless its `pointer.json` has the
   same `dedup_key` (below).
5. **Build out of sight:** `fn(wp)` fills `output/.<id>/`. Dot folders aren't workpieces, so
   the conveyor doesn't see it.
6. **Finish:** the lib writes `pointer.json` (`{ workpiece_id, dedup_key, seeded_at,
   ...pointer }`, the first three not overridable), logs `workpiece_created`, renames the
   folder into `output/<id>/`, **then** appends the registry line.

A crash between the rename and the append leaves a workpiece with no line. The next seed of
that key computes the same id, finds `output/<id>/` with its `dedup_key`, writes the missing
line and returns `seen`. This works only while the workpiece is still in `output/`.

## Outcomes

| `fn` | Folder | Registry | Result |
|---|---|---|---|
| Returns nothing | Renamed into `output/` | Line written | `seeded` |
| Returns `{ skip: '<reason>' }` | Removed | Line with `reason`, `workpiece_id: null` | `skipped` |
| Throws, writes `pointer.json`, or returns a bad `skip` | Removed | Nothing | `failed`; the next run tries it again |
| Throws `StopError` | Removed | Nothing | Rethrown |

## End of the run

`createStationHandler` calls `finish` when `execute` ends, even with a throw. It waits for the
queue, then, if `seed` was called, sends one `attachWorkpieces` with every seeded id as `done`
and logs `[CODE] N seeded, M skipped, K seen, F failed`.

`ctx.cursor.set(value)` only holds the value in memory; `get()` returns it, else reads
`cursor.json` (null when absent). `finish` writes it only when `execute` didn't throw and no
seed failed, so a window with a failure in it is read again.

A local run (`factory stations run`) seeds the same way: only its `attachWorkpieces` stays on
disk, so it writes the real registry, `output/` and cursor.

## Related Notes

- [workpiece-loop.md](/docs/architecture/workpiece-loop.md)
- [conveyor-and-watchers.md](/docs/architecture/conveyor-and-watchers.md)
- [runtime-folder.md](/docs/architecture/runtime-folder.md)
- [local-station-runner.md](/docs/architecture/local-station-runner.md)
