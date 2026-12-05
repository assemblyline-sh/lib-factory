# Simplify: the docs describe what runs

## Status: IN PROGRESS (~10%): audit done (2026-12-05); fixes not started
## Priority: P2: the public site, API docs and READMEs still describe forms the spine removed; a reader following them hits errors
## Bet: assembly-line-public

Rule 4 of [the spine](spine.md) says docs move with the code at every stage. This WIP checks
that they did, across every repo the spine touched, and fixes what didn't. Source of truth:
decision records D1–D8 in `../../decisions/` and stage 6's WIP. Documentation only: no code
or behaviour changes (Alex, 2026-12-05: no more core architecture changes for now).

---

## Problem Statement

An audit on 2026-12-05 (four read-only passes, one per group of repos) found the code examples
and the method pages current, and most of the drift in architecture notes, ops docs, API
reference pages and READMEs:

- **Wrong for a reader today:** factory-template's README says `stations run` needs no account;
  the site's `test-a-station` expects `skipped_count` where the template returns `seen_count`;
  the orchestrator's `trigger-types.md` documents a `/trigger` route and `/webhooks/incoming`
  that don't exist; al-factory's deprecation banner points at `factory steps run`.
- **Leftovers of removed forms:** `ctx.attachWorkpieces`, `dependencies`, `step_queue`,
  `push`, item scope, `{{ }}` templating.
- **A bulk rename that went too far** in the orchestrator's ops docs: "worker" became "factory
  session" and "process" became "station" where they meant the job runner and the OS process.
- **Missing:** the Lines API reference; who schedules (D8) in any internal doc; where
  definitions come from (D7) in al-control, control-room and the orchestrator's own docs;
  `isolate` on the site.

## Scope

**In:** `README.md`, `CLAUDE.md`, `docs/` (not `decisions/` or `wip/`), user-facing `--help`
text, and public docs content, in: lib-factory, orchestrator.assemblyline.sh (`docs/`,
`content/docs/`), assemblyline.sh (`content/docs/`, `docs/positioning`, `llms.txt`), skills,
al-orc, al-control, control-room, factory-template, the workspace CLAUDE.md, al-factory's
banner.

**Out:**
- Decision records: immutable.
- The site's home page (`src/app/(site)/page.jsx` shows `defineStep`): tracked in
  assemblyline.sh `docs/issues/assemblyline-sh-home-page-shows-steps.md`, and a landing-page
  change, which goes to `landing-page-designer`.
- Positioning and copy decisions beyond swapping the old word: `marketer`.

**Shipping:** the orchestrator and assemblyline.sh deploy through CI/CD (`ship`); a docs change
there isn't done until production shows it. The libraries and CLIs need no release for
README changes; `--help` text changes ride the next release.

## Decide first

- [x] **`enabled: false` on `defineStation`: removed** (Alex, 2026-12-05; in `fa905ae`,
      Unreleased). Discovery skipped the station but the Orchestrator kept queuing its runs,
      which failed as `Unknown station`; no factory set it. `defineStation` now throws on
      `enabled`, naming `is_enabled`. The site's row goes in phase 4 once it's released.
- [ ] **Architecture notes for the lib's newer parts** (conveyor and watchers, definitions at
      start, `eachWorkpiece`, `seed`/`cursor`, `isolate`). The lib README covers them well.
      Add notes only if `docs/architecture/` is meant to be complete; otherwise link the
      README from `package-overview.md`. Recommended: link, don't duplicate.

**Paths: stage 9 moved the runtime to `.factory/`** (lib 0.52, [9-runtime-folder.md](9-runtime-folder.md)):
`.factory/factory.json` (was `.orchestrator/factory.json`), `.factory/stations/` (was
`temp/stations/`). Write the new paths below. Stage 9's phases 6 and 7 fix the same files for
the paths themselves; whichever reaches a file first does both, and ticks it in the other WIP.

## Implementation Phases

### Phase 1: Audit ✅
- [x] Four passes (2026-12-05): lib-factory; orchestrator; assemblyline.sh and skills; CLIs,
      control-room, factory-template and the workspace CLAUDE.md. Findings below.

### Phase 2: lib-factory ❌
- [ ] `docs/architecture/task-structure.md:23,28-30`: drop `ctx.attachWorkpieces`; list
      `eachWorkpiece`, `seed`, `cursor`; cut the `{{ }}` line to "sent as stored".
- [ ] `docs/architecture/temp-file-storage.md:12`: `workpieces.json` ← `eachWorkpiece` /
      `seed`; list `.factory/stations/<CODE>/intake-registry.jsonl` and `cursor.json`.
- [ ] `docs/architecture/polling-loop.md:25-27`: "unless the station sets `isolate: true`".
- [ ] `docs/architecture/package-overview.md:9-14`: add `eachWorkpiece`, `seed`/`cursor`,
      `isolate`, definitions read at start (`factory.json`).
- [ ] `docs/architecture/start-factory.md`: definitions are loaded by `startBinWatcher`.
- [ ] `docs/architecture/local-station-runner.md`: a local run is in-process even with
      `isolate: true`.
- [ ] `README.md:14`: the install pin (`#v0.46.0`) → current or `#vX.Y.Z`.
- [ ] `README.md:61-63`: a watcher asks the Orchestrator for a run (D8); it skips disabled and
      archived stations. Add a short "three switches" section (`is_enabled`,
      `schedule_enabled`, `auto_drain_enabled`).
- [ ] `src/orchestrator.js:245-246` JSDoc: "`ctx.seed` reports what it created".
- [ ] `CLAUDE.md` package structure: add `utils/markdown.js`, `orchestrator-url.js`, `pooled.js`.
- [ ] `docs/issues/lib-factory-migration-scripts-outlive-their-note.md`: the refusal now comes
      from the Orchestrator API (`orchestrator-files.js` is gone); the README no longer
      mentions the scripts; add `check-intake.js` and `migrate-intake-registry.js`.
- [ ] `docs/issues/method-waiting-work-sits-in-input.md`: "never bin-watched" →
      "`auto_drain_enabled` off".

### Phase 3: orchestrator.assemblyline.sh ❌

**Public API docs (`content/docs/`):**
- [ ] Lines API reference: `endpoints/lines/` (list with `?location=` and `?include_archived`,
      create, get, update with `warnings`, archive, unarchive, tags), a Line object, `_meta.json`.
- [ ] `stations/create.mdx`, `update.mdx`: the full body (`short_code`, `line`, schedule
      fields), `warnings` in the response, the `watch_enabled`, `dependencies` and `location`
      refusals.
- [ ] `stations/get.mdx` example: `conveyor`, `auto_drain_enabled`, schedule fields.
- [ ] `stations/archive.mdx`, `unarchive.mdx`: the restart `warnings`; `process_watchers` →
      `station_watchers` (also `delete.mdx:56`); drop the garbled alias note (`index.mdx:17`,
      `archive.mdx:15`).
- [ ] `stations/run.mdx`: factory watchers call this endpoint (D8); drop the fan-out use case.
- [ ] `work-records/list.mdx:21-22`: the duplicated `station` row.
- [ ] `authentication.mdx:49-53`: `factory_sessions` (read-only); lines use the `stations` scope.
- [ ] `_meta.json`: tags, stations archive/unarchive/tags, factory attach-file and disconnect,
      factory-sessions.

**Internal docs (`docs/`):**
- [ ] D7 and D8 in `CLAUDE.md`, `README.md`, `architecture/factory-architecture.md` (the
      Orchestrator holds the only definition; the session reads `GET /api/v1/lines?location=`
      at start; restart warnings and the banner; the Orchestrator schedules every run, factory
      watchers call `/run`).
- [ ] `architecture/trigger-types.md`: rewrite around D8 (cron, run now, `POST
      /api/v1/stations/:id/run` for API and webhook, factory watchers).
- [ ] `architecture/station-scope.md`: delete (item scope doesn't exist) and its links.
- [ ] `architecture/glossary.md:20`: order from `conveyor.from`; repoint or drop the
      FinOpsBricks handbook "canonical" links; the dead `../wip/station-to-station.md` link.
- [ ] `architecture/how-things-work/station-run-cli.md:150,291-292,332-333`: "push" and
      `step_queue_id`.
- [ ] `architecture/how-things-work/station-run-ui.md:157,169,187`: "step" → "task".
- [ ] `architecture/scheduled-station-execution.md`: `isStationDue`, the `proc_` id,
      `startJobRunner.js`, the `is_enabled` and `archived_at` filters.
- [ ] `architecture/factory-sessions.md`: `user_agent`, `factory_package`/`factory_version`,
      "process" where it means the OS process, `startJobRunner.js`.
- [ ] `architecture/workpiece-bundle-locality.md:3,14,41`: "factory session station".
- [ ] `data-models/README.md:10,12`: `conveyor` and the three switches; drop the `step_queue` row.
- [ ] `operations/` (`deployment`, `environment-setup`, `monitoring`, `troubleshooting`): "job
      runner", not "factory session"; MODE values `server`/`jobs`/`both`; `factoryAuth.js`.
      `troubleshooting`: "a change didn't take effect → restart the session".
- [ ] `operations/import-finopsbricks.md`: steps, `step_queue`, `stations push`; extend its
      open issue (the script also writes `dependencies` and `watch_enabled`).
- [ ] `security/authorization.md`: `factoryAuth.js`; the real scopes, not items.
- [ ] `.claude/commands/spar.md`, `review/test-coverage.md`: MODE `jobs`, `startJobRunner.js`.

**Not from the spine, found on the way** (fix if cheap, else add to the leftovers issue):
`guides/README.md` dead link and Items examples in `testing-patterns.md`;
`security/multi-tenancy.md` Items and a dead link; `security/README.md` NextAuth → BetterAuth;
`operations/README.md` dead link; the `.claude/agents/parser-*` agents inherited from FinOpsBricks.

### Phase 4: assemblyline.sh ❌
- [ ] `content/docs/guides/test-a-station.mdx:60-61`: `seen_count`, not `skipped_count`.
- [ ] `guides/run-a-factory-session.mdx:75`: `isolate: true`; "what happens at start": reads
      definitions from the Orchestrator, writes `.factory/factory.json`.
- [ ] `guides/write-a-station.mdx`: `isolate` in the definition table.
- [ ] `guides/run-a-factory-session.mdx:65`: drop the "`enabled: false` → Skipped" row, once the
      lib release without `enabled` is out.
- [ ] `guides/trigger-stations.mdx:9-16`: API and webhook rows (`POST /api/v1/stations/:id/run`).
- [ ] `guides/debug-a-run.mdx`: "changed the station, nothing changed → restart the session".
- [ ] `guides/process-workpieces.mdx:129,132`: `max_seed_per_run` must be in `configSchema`; a
      line head using `ctx.cursor` must give a `dedup_key`.
- [ ] `guides/environment-and-secrets.mdx:75`: "the config the run got".
- [ ] `src/app/llms.txt/route.js:13`: al-orc doesn't push.
- [ ] `CLAUDE.md:11`: lib-worker → lib-factory.
- [ ] `docs/positioning/` (`frame`, `landing-page`, `manufacturing-analogy`, `claims` claim 19,
      `no-human-in-the-loop`): "step" → station, word swaps only; claim 19 rechecked with
      `stations run` or deleted.

### Phase 5: skills ❌
- [ ] `SKILL.md:181-182`, `cutover.md:76`: items already captured show as `seen`, not skipped.
- [ ] `name-map.md:12`: `v0.51.2`. `:31`: add the removed APIs to `scan-worker.sh` and
      `apply-renames.sh`'s greps, or reword. `:102`: `<old key field>` placeholder in the jq.
- [ ] `troubleshooting.md:16`: the other cause of a re-seed (registry copied but not rewritten).
- [ ] `scan-worker.sh:90`: also list `*-registry.jsonl` and `watermark.json`.
- [ ] `CHANGELOG.md:32-34`: the stale `v0.2.0` / `steps list` bullet.

### Phase 6: CLIs, control-room, factory-template, workspace ❌
- [ ] factory-template `README.md:45`: `stations list` needs no account; `stations run` reads
      the Orchestrator (`--empty` runs without it). `:130-132`: bins live in `.factory/stations/`.
      Step 7: point at EX0 (`ctx.seed`), EX1 (`eachWorkpiece`), `conveyor.from`.
- [ ] factory-template `CLAUDE.md`: `ctx.cursor`, `isolate`, `--empty`, a local run conveys first.
- [ ] al-orc `README.md`: a command table matching `--help`; warnings print `⚠`, not `!`
      (`:47` vs `:132`). `--help` (`src/cli/index.js:57`): `stations` creates, edits, runs and
      queries. Comment `:9`: "running a station locally".
- [ ] al-control `README.md`, `docs/architecture/probe-does-io-client-does-logic.md`: lines and
      stations come from `.factory/factory.json`, written at session start; no lines until
      the session has started once. `--help` (`src/cli/index.js:139`): "conveyor order".
      Comment `workpieces/show.js:64`: "station".
- [ ] control-room `README.md`, `CLAUDE.md:15,58`: definitions come from `factory.json`; the
      watcher asks the Orchestrator for a run for `auto_drain_enabled` stations. Tooltip
      `src/views/workpiece/ViewWorkpiece.jsx:162`: "Start the factory session to link work
      records" (UI text: a one-line change, not a layout change).
- [ ] al-factory `README.md:5-7`: the banner points at `npx factory stations list|run <CODE>`.
- [ ] Workspace `CLAUDE.md:39,47-48`: a factory repo holds handlers, not definitions; the
      Orchestrator holds every definition (D7) and schedules every run (D8).

### Phase 7: Ship and check ❌
- [ ] Commit per repo; `ship` the orchestrator and assemblyline.sh and check the pages live.
- [ ] Re-run the old-form grep in every repo in scope; it comes back empty or only history.
- [ ] Delete this WIP; mark the docs stage done in the spine.

## Related Files

- [spine.md](spine.md) rule 4; decision records `../../decisions/0001`–`0008`
- assemblyline.sh `docs/issues/assemblyline-sh-home-page-shows-steps.md` (out of scope here)
- orchestrator `docs/issues/` (the leftovers and import issues to extend)
