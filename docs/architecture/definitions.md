# Definitions Read at Start

The Orchestrator holds every line and station. A factory session reads the ones at its location
once, when it starts (`loadDefinitions` in `src/definitions.js`), and works from that copy until
it restarts.

## Who calls it

`startFactory()` (for the pre-start check of outputs), `startBinWatcher()` and
`startIntakeWatcher()`. The first call fetches; every later call in the process gets the same
promise, so they share one read. The polling loop gets each run's config and outputs with its
task.

## What it reads

| Request | For |
|---|---|
| `GET /api/v1/me` | The org (`{ id, name }`) |
| `GET /api/v1/lines?location=<FACTORY_LOCATION>` | The lines at this location |
| `GET /api/v1/stations` | Every station, kept when its `line` is one of those lines' codes |

Lists are read in pages of 500 until `page_context.has_more` is false. The stations call is
skipped when there are no lines. The Orchestrator leaves archived stations out of the list by
default.

## Retry

A failed read logs `[Factory] Could not read definitions …; retrying in Ns` and tries again
after 2, 5, 10, 30, then 60 s, repeating 60 s until the Orchestrator answers. Until then
`startBinWatcher()` doesn't resolve: the conveyor and watchers wait, while `startFactory()`'s
polling loop already claims and runs work.

## `.factory/factory.json`

Each successful read is written whole, replacing the file:

```javascript
{ location, fetched_at, orchestrator_url, org, lines: [...], stations: [...] }
```

| Reader | Uses it for |
|---|---|
| al-control (`src/probe.js`, run over SSH on a remote host) | The location's lines and stations, and links to the Orchestrator |
| control-room (its bundled copy of the probe) | The same |
| `scripts/check-intake.js` | A line head's config |

`factory stations run` doesn't read it: it fetches the one station's config and conveyor from
`GET /api/v1/stations/<CODE>` ([local-station-runner.md](/docs/architecture/local-station-runner.md)).

## No live reload

| Change in the Orchestrator | Applies |
|---|---|
| A station's `config` | At once: each task carries its config snapshot |
| Cron, `schedule_enabled` | At once: the Orchestrator queues scheduled runs |
| `is_enabled`, archiving | At once for runs: the Orchestrator queues none for a disabled or archived station. The conveyor and watcher lists keep the state read at start until the next start |
| `conveyor.from`, `auto_drain_enabled`, a line-head's `watch_path` | Next start |
| A line's location, a new station | Next start |
| A station's `outputs` | At once for the run-time refusal (each task carries them); the pre-start check sees them at the next start |

## Related Notes

- [conveyor-and-watchers.md](/docs/architecture/conveyor-and-watchers.md)
- [runtime-folder.md](/docs/architecture/runtime-folder.md)
- [task-structure.md](/docs/architecture/task-structure.md)
- [start-factory.md](/docs/architecture/start-factory.md)
