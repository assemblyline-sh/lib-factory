# D7 — The Orchestrator owns line and station definitions; push and pull go

- **Status:** Accepted — 2026-12-04 (Orchestrator `auto_drain_enabled` and restart warnings,
  then the `dependencies` column dropped; al-orc 0.10.0 adds `create`, `edit`, `export`,
  `import`, 0.11.0 removes `pull` and `push`; lib-factory 0.50.0 reads definitions at start,
  0.51.0 stops reading `watch_enabled`, 0.51.2 skips closed stations in the watchers;
  al-control 0.7.0 and 0.8.0; every factory, the site, the skills plugin)
- **Scope:** where a line or station is defined, how it is changed, and when a change reaches
  the factory session
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 7;
  [D3](0003-conveyor-as-station-field.md), which made `conveyor.from` the line's only link

## Decision

1. **The Orchestrator holds the only copy** of every line and station. Factory repos hold no
   definition files. Only the handler, its `configSchema` and `isolate` stay in code.
2. **Change a definition one object at a time,** in the Orchestrator's UI or with al-orc:
   `lines create|edit|archive|unarchive`, `stations create|edit` (`--set`, `--unset`,
   `--config`, `--from`, the schedule, the three switches, name, line, code). `edit` never
   takes a whole definition from a file. `lines export` and `import` copy a line once, like a
   database dump; factory-template ships its example line as one (`example-line.json`).
3. **The factory session reads its definitions at start:** this location's lines
   (`GET /api/v1/lines?location=`), their stations and the org, retrying until the
   Orchestrator answers. It writes them to `.orchestrator/factory.json`, a generated file:
   gitignored, kept out of Unison, read by al-control and control-room through the probe.
   `factory stations run` reads the station from the Orchestrator too.
4. **No live reload.** What the Orchestrator acts on (config, cron, `schedule_enabled`,
   `is_enabled` for runs) applies at once. What the session acts on (`conveyor.from`,
   `auto_drain_enabled`, a line-head's `config.watch_path`, a new, moved or renamed station,
   a line's location) applies at the next restart, and the write says so: the API returns
   `warnings`, al-orc prints them, the UI shows a banner.
5. **Three switches:** `is_enabled` (off: nothing runs it, not even by hand), `schedule_enabled`
   (cron), and `auto_drain_enabled`, renamed from `watch_enabled` (run whenever work waits, in
   `input/` or a line-head's `watch_path`). A write that sends `watch_enabled` is refused with
   a `400` naming the new field.
6. **`dependencies` is removed.** `conveyor.from` orders the line in the Orchestrator, the
   probe and control-room. A write that sends it is refused with a `400`.

## Why

- **An edit in the Orchestrator only partly took effect** until someone pulled and
  restarted: a station turned off kept receiving work, a changed `from` or `watch_path` kept
  its old behaviour, and a line moved to another location stayed watched by the old session.
  On 2026-09-04 a location mismatch left eight stations invisible to the bin watcher.
- **Push and pull reconciled nothing.** `push` overwrote changes made in the UI, `pull`
  overwrote local edits, and the tables have no `updated_at` to compare against.
- **The files carried database state** (`id`, `created_at`, `next_run_at`), and
  `dependencies` held raw ids in 34 of 107 files while no code path read it.
- **Alex wants the Orchestrator to have the final say** (2026-12-04), which rules out code
  owning the definition.

## Consequences

- **Drift settled before the switch:** no field the session acts on differed between the
  files and the Orchestrator; the leftovers (stale line copies, an empty line, an example line
  never created) kept the Orchestrator's value.
- **A restart is part of a change the session acts on.** Until then, a disabled station keeps
  receiving work and its watcher keeps trying it; after it (0.51.2), the conveyor and both
  watchers leave disabled and archived stations alone.
- **Unison's ignore list lives in `~/.unison/`, a copy of `device-setup/unison/common.prf`.**
  The first sync after the switch ran before the copy was refreshed and deleted the generated
  files on both machines; restarting the sessions rewrote them. The rule is scoped to
  `assemblyline/factories/*/.orchestrator`, because FinOpsBricks workers commit theirs.
- **Code that needs a station's config locally reads `.orchestrator/factory.json`,** so those
  tests pass only where a session has started (chisel and vrudhijain's BK-DI5 test, srga's
  DP-CT5 test).
- **lib-factory's `migrate-conveyor.js` and `migrate-to-stations.js` stay:** they convert the
  Ather laptop factories and FinOpsBricks workers, whose files are their input
  ([ae-lp-factories.md](../wip/simplify/ae-lp-factories.md), the skill
  `migrate-worker-to-factory`).
- **Breaking for a factory on lib-factory 0.49 or earlier:** bump, untrack and gitignore
  `.orchestrator/`, delete the files, restart. al-orc 0.10 and earlier send `watch_enabled`
  and `dependencies`, which the API now refuses.
- **Open, not decided here:** whether a definition stores values equal to the schema's
  defaults, and whether `create` and `edit` should check config against the handler's schema.
