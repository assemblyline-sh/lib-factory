# Simplify: the docs describe what runs

## Status: IN PROGRESS (~99%): shipped (2026-12-05); left only al-factory's banner commit `e3feedd` (its GitHub repo is archived)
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

## Where each kind of doc lives (Alex, 2026-12-05)

| Reader | Needs | Lives in |
|---|---|---|
| **End user**: builds business logic with lines and stations | the method, how-to guides, and the reference for everything they call or run: `defineStation`, `ctx`, `wp`, env vars, the `factory` command, al-orc, al-control | the public docs, assemblyline.sh/docs (the Orchestrator's HTTP API stays in its own public docs, `content/docs/`, linked from the site) |
| **Anyone arriving at a repo** | what it is, install, one example, where the docs are | a thin `README.md`: H1 → one sentence → install → one real example → links to the docs and `llms.txt` |
| **Internal developer**: builds and maintains the repo | how it works inside, one mechanism per note | `docs/architecture/` (or a similar topic folder) in that repo |
| **The repo's agent** | repo rules for working in it | `CLAUDE.md` |

A README holds no reference: a long README changes for every feature and every internal
change, more than one change driver. Its reference moves to the site; its internals move to
`docs/architecture/`.

**Standards every note follows** (engineering-standards `principles/documentation/`):
- `structure/one-change-driver.md`, `single-idea-per-note.md`, `mece.md`: one mechanism or
  task per note; no content in two places (the site and a README, a README and a note).
- `structure/knowledge-notes-carry-no-history.md`: knowledge notes (site pages, architecture
  notes, READMEs) cite no decision record, WIP, date, version or "was X"; a `## Why` states
  the timeless reason. Logs link to notes, never the reverse.
- `structure/hub-spoke-doc-placement.md`: a doc lives where its reader reaches for it.
- `linking/cross-linking-notes.md` (root-relative links, a `## Related Notes` of 3–5 links at
  the end), `linking/cross-repo-links.md` (GitHub URLs across repos).
- `voice/brevity.md`, `meaningful-titles.md`, `actual-patterns-not-aspirational.md`.
- marketing-standards `discoverability/github-repo-metadata.md`, `npm-package-metadata.md`:
  the README's first screen.

## Scope

**In:** every `README.md`, `CLAUDE.md`, `docs/` (not `decisions/` or `wip/`), user-facing
`--help` text and public docs content, in: lib-factory, orchestrator.assemblyline.sh
(`docs/`, `content/docs/`), assemblyline.sh (`content/docs/`, `docs/positioning`,
`llms.txt`), skills, al-orc, al-control, control-room, factory-template, the workspace
CLAUDE.md, al-factory's banner.

**Out:**
- Decision records: logs, immutable.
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
      `enabled`, naming `is_enabled`. The site's row goes in phase 2 once it's released.
- [x] **Architecture notes for the lib's newer parts:** written, as internal notes (Alex,
      2026-12-05, the table above). Phase 4.
- [x] **The site's reference section** (Alex, 2026-12-05: as recommended). The site has the method and guides but no reference:
      no page lists `defineStation`'s fields, every `ctx` and `wp` member, the lib's env vars,
      or the `factory`, al-orc and al-control commands. Today those live only in READMEs.
      Recommended: a `reference/` section (`station-definition`, `station-context`,
      `workpiece`, `environment-variables`, `factory-command`, `al-orc`, `al-control`), one
      page each, linked from the guides; `llms.txt` lists them.
- [x] **No note in engineering-standards said "READMEs are thin"**: written,
      `principles/documentation/structure/thin-readme.md` (engineering-standards `938a939`). The rule follows from
      one change driver, MECE and the marketing README rule, but isn't written down. Propose
      `principles/documentation/structure/thin-readme.md` there (Alex decides; not this WIP's
      work).

**Paths: stage 9 moved the runtime to `.factory/`** (lib 0.52, [9-runtime-folder.md](9-runtime-folder.md)):
`.factory/factory.json` (was `.orchestrator/factory.json`), `.factory/stations/` (was
`temp/stations/`). Write the new paths below. Stage 9's phases 6 and 7 fix the same files for
the paths themselves; whichever reaches a file first does both, and ticks it in the other WIP.

## Implementation Phases

### Phase 1: Audit ✅
- [x] Four passes (2026-12-05): lib-factory; orchestrator; assemblyline.sh and skills; CLIs,
      control-room, factory-template and the workspace CLAUDE.md. Findings below.
- [x] History cited in knowledge notes (decision records, WIPs, dates): al-control
      `docs/architecture` 6 of 8 notes, control-room 3 of 3, orchestrator 4 of 15; lib-factory,
      the site and the Orchestrator's API docs none.

### Phase 2: The public docs (assemblyline.sh) 🔄 (`8998b00`, `9c709c2`, `3ae0519`)

**New: the reference, from the READMEs** (after the decision above):
- [x] lib-factory README → `reference/` (assemblyline.sh `8998b00`: 11 pages, adding
      `entry-point`, `factory-folder`, `station-helpers`): Exports (the factory session entry point, the
      conveyor and triggers, the station context, working through workpieces, creating
      workpieces, template rendering, paths, workpiece helpers), Env Vars, Isolated stations,
      Run a station locally. Merge with what the guides already say; no page repeats another.
- [x] al-orc and al-control READMEs → `reference/al-orc`, `reference/al-control`, each matching
      `--help` (al-orc's README has no full command list today).
- [x] factory-template's README walkthrough: check it against `quickstart` and
      `guides/factory-repo`; what the site lacks moves there.
- [x] `isolate` documented (`write-a-station`'s definition table, `run-a-factory-session:75`).
- [x] `llms.txt` (`src/app/llms.txt/route.js`): the reference pages; `:13` al-orc doesn't push.

- [x] Still only in READMEs (assemblyline.sh `30240ca`; READMEs cut after): the al-orc library
      (`alOrc()`, its namespaces and return shapes) → a Library section in
      `reference/al-orc`; Control Room's user docs (install, first run, macOS quarantine and
      Windows SmartScreen) → a site page; how al-control, al-orc and `npx factory` divide the
      work → one line in `reference/index`. Then cut them from the READMEs.

**Fixes to existing pages:**
- [x] `guides/test-a-station.mdx:60-61`: `seen_count`, not `skipped_count`.
- [x] `guides/run-a-factory-session.mdx`: "what happens at start" reads definitions from the
      Orchestrator and writes `.factory/factory.json`; drop the "`enabled: false` → Skipped"
      row (`:65`) once the lib release without `enabled` is out. (Done: lib-factory 0.53.0 published, every factory bumped, row removed, assemblyline.sh `2c17635`.)
- [x] `guides/trigger-stations.mdx:9-16`: API and webhook rows (`POST /api/v1/stations/:id/run`).
- [x] `guides/debug-a-run.mdx`: "changed the station, nothing changed → restart the session".
- [x] `guides/process-workpieces.mdx:129,132`: `max_seed_per_run` must be in `configSchema`; a
      line head using `ctx.cursor` must give a `dedup_key`.
- [x] `guides/environment-and-secrets.mdx:75`: "the config the run got".
- [x] `CLAUDE.md:11`: lib-worker → lib-factory.
- [x] `docs/positioning/` (`frame`, `landing-page`, `manufacturing-analogy`, `claims` claim 19,
      `no-human-in-the-loop`): "step" → station, word swaps only; claim 19 rechecked with
      `stations run` or deleted. (Claim 19: the local half re-verified; the end-to-end half
      marked for re-verification with an account.)

### Phase 3: Thin READMEs ✅ (one commit per repo; 286→61 lines in lib-factory)
Each: H1 → one sentence → install → one real example → links to the site's docs and
`llms.txt`. Reference goes to phase 2, internals to the repo's `docs/architecture/`.
- [x] lib-factory (286 lines today). Also: the install pin `#v0.46.0` goes with the rest.
- [x] al-orc (144), al-control (104): the `factory.json` explanation goes to the site's
      reference and al-control's architecture notes; the `⚠` vs `!` mismatch is fixed where
      the conventions land.
- [x] control-room (144), factory-template (134; `:45` "`stations run` needs no account" is
      wrong, `:130-132` bins live in `.factory/stations/`), skills (76), orchestrator (36).
- [x] al-factory `README.md:5-7`: the deprecation banner points at `npx factory stations
      list|run <CODE>`.

### Phase 4: Internal notes ✅ (lib-factory `81c74df`, `9f0f70a`; al-control `abf01a1`; control-room `3cc08bc`)

**lib-factory `docs/architecture/`:**
- [x] New notes, one mechanism each (`81c74df`, with `package-overview.md`): `conveyor-and-watchers.md` (2 s and 10 s loops, the settle
      guard, one workpiece at a time, `conveyed`/`convey_failed`, the in-flight check, closed
      stations skipped, the watcher asks the Orchestrator for a run), `definitions.md` (read
      at start with retries, `.factory/factory.json`, no live reload), `workpiece-loop.md`
      (the doing-bin contract, batch and pool, `StopError`, orphan clean-up, one report at the
      end), `intake.md` (the dot-folder build, one seed at a time, the order of registry
      writes, the cursor saved only on a clean run), `isolated-runs.md` (a fork per run, a
      crash fails retryable, the session id in the child, local runs in-process).
- [x] `task-structure.md:23,28-30`: drop `ctx.attachWorkpieces`; list `eachWorkpiece`, `seed`,
      `cursor`; cut the `{{ }}` line to "sent as stored".
- [x] `temp-file-storage.md:12`: `workpieces.json` ← `eachWorkpiece` / `seed`; the registry and
      `cursor.json` under `.factory/stations/<CODE>/` (stage 9 may already have replaced
      this note with `runtime-folder.md`).
- [x] `polling-loop.md:25-27`: "unless the station sets `isolate: true`".
- [x] `package-overview.md:9-14`: every mechanism, linking its note.
- [x] `start-factory.md`: definitions are loaded by `startBinWatcher`.
- [x] `local-station-runner.md`: in-process even with `isolate: true`.
- [x] Links: root-relative, a `## Related Notes` section on each note.
- [x] `src/orchestrator.js:245-246` JSDoc: "`ctx.seed` reports what it created".
- [x] `CLAUDE.md` package structure: add `utils/markdown.js`, `orchestrator-url.js`, `pooled.js`.
- [x] `docs/issues/lib-factory-migration-scripts-outlive-their-note.md`: the refusal now comes
      from the Orchestrator API (`orchestrator-files.js` is gone); the README no longer
      mentions the scripts; add `check-intake.js` and `migrate-intake-registry.js`.
- [x] `docs/issues/method-waiting-work-sits-in-input.md`: "never bin-watched" →
      "`auto_drain_enabled` off".

**al-control, control-room `docs/architecture/`:**
- [x] Strip history (decision records, WIPs, dates) from al-control's 6 notes and
      control-room's 3; a `## Why` keeps the timeless reason.
- [x] al-control `probe-does-io-client-does-logic.md`: lines and stations come from
      `.factory/factory.json`, written at session start; none until the session has started
      once. control-room `CLAUDE.md:15,58`: the same, and the watcher asks the Orchestrator for
      a run for `auto_drain_enabled` stations.
- Also: control-room's notes were wrong against the code (no `local.rs`, the probe runs on every
  host, the query cache exists) and were rewritten; five issue files in lib-factory
  `docs/issues/` for the code behaviour found on the way (below).

### Phase 5: orchestrator.assemblyline.sh ✅ (`78433169`, `61ad1548`)

**Public API docs (`content/docs/`):**
- [x] Lines API reference: `endpoints/lines/` (list with `?location=` and `?include_archived`,
      create, get, update with `warnings`, archive, unarchive, tags), a Line object, `_meta.json`.
- [x] `stations/create.mdx`, `update.mdx`: the full body (`short_code`, `line`, schedule
      fields), `warnings` in the response, the `watch_enabled`, `dependencies` and `location`
      refusals.
- [x] `stations/get.mdx` example: `conveyor`, `auto_drain_enabled`, schedule fields.
- [x] `stations/archive.mdx`, `unarchive.mdx`: the restart `warnings`; `process_watchers` →
      `station_watchers` (also `delete.mdx:56`); drop the garbled alias note (`index.mdx:17`,
      `archive.mdx:15`).
- [x] `stations/run.mdx`: factory watchers call this endpoint (D8); drop the fan-out use case.
- [x] `work-records/list.mdx:21-22`: the duplicated `station` row.
- [x] `authentication.mdx:49-53`: `factory_sessions` (read-only); lines use the `stations` scope.
- [x] `_meta.json`: tags, stations archive/unarchive/tags, factory attach-file and disconnect,
      factory-sessions.

**Internal docs (`docs/`):**
- [x] Strip history from the 4 architecture notes that cite it.
- [x] D7 and D8 in `CLAUDE.md`, `README.md`, `architecture/factory-architecture.md` (the
      Orchestrator holds the only definition; the session reads `GET /api/v1/lines?location=`
      at start; restart warnings and the banner; the Orchestrator schedules every run, factory
      watchers call `/run`).
- [x] `architecture/trigger-types.md`: rewrite around D8 (cron, run now, `POST
      /api/v1/stations/:id/run` for API and webhook, factory watchers).
- [x] `architecture/station-scope.md`: delete (item scope doesn't exist) and its links.
- [x] `architecture/glossary.md:20`: order from `conveyor.from`; repoint or drop the
      FinOpsBricks handbook "canonical" links; the dead `../wip/station-to-station.md` link.
- [x] `architecture/how-things-work/station-run-cli.md:150,291-292,332-333`: "push" and
      `step_queue_id`.
- [x] `architecture/how-things-work/station-run-ui.md:157,169,187`: "step" → "task".
- [x] `architecture/scheduled-station-execution.md`: `isStationDue`, the `proc_` id,
      `startJobRunner.js`, the `is_enabled` and `archived_at` filters.
- [x] `architecture/factory-sessions.md`: `user_agent`, `factory_package`/`factory_version`,
      "process" where it means the OS process, `startJobRunner.js`.
- [x] `architecture/workpiece-bundle-locality.md:3,14,41`: "factory session station".
- [x] `data-models/README.md:10,12`: `conveyor` and the three switches; drop the `step_queue` row.
- [x] `operations/` (`deployment`, `environment-setup`, `monitoring`, `troubleshooting`): "job
      runner", not "factory session"; MODE values `server`/`jobs`/`both`; `factoryAuth.js`.
      `troubleshooting`: "a change didn't take effect → restart the session".
- [x] `operations/import-finopsbricks.md`: steps, `step_queue`, `stations push`; extend its
      open issue (the script also writes `dependencies` and `watch_enabled`).
- [x] `security/authorization.md`: `factoryAuth.js`; the real scopes, not items.
- [x] `.claude/commands/spar.md`, `review/test-coverage.md`: MODE `jobs`, `startJobRunner.js`.

**Not from the spine, found on the way** (fix if cheap, else add to the leftovers issue):
`guides/README.md` dead link and Items examples in `testing-patterns.md`;
`security/multi-tenancy.md` Items and a dead link; `security/README.md` NextAuth → BetterAuth;
`operations/README.md` dead link; the `.claude/agents/parser-*` agents inherited from FinOpsBricks.
- Also: Factory Sessions, factory attach-file and disconnect pages written; `stations/list`
  (`?is_enabled=`, `?line=`), the Station object and archive fixed against the routes; the
  4 inherited `.claude/agents/parser-*` deleted. Code leftovers added to the orchestrator's
  `docs/issues/orchestrator-small-leftovers-in-docs-and-code.md`.

### Phase 6: skills ✅ (skills `feb678f`)
- [x] `SKILL.md:181-182`, `cutover.md:76`: items already captured show as `seen`, not skipped.
- [x] `name-map.md:12`: `v0.51.2`. `:31`: add the removed APIs to `scan-worker.sh` and
      `apply-renames.sh`'s greps, or reword. `:102`: `<old key field>` placeholder in the jq.
- [x] `troubleshooting.md:16`: the other cause of a re-seed (registry copied but not rewritten).
- [x] `scan-worker.sh:90`: also list `*-registry.jsonl` and `watermark.json`.
- [x] `CHANGELOG.md:32-34`: the stale `v0.2.0` / `steps list` bullet.
- Also fixed: two dead links to the renamed name-map heading; `apply-renames.sh` doesn't flag
  `defineStep` (it runs before `migrate-to-stations.js`).

### Phase 7: CLI help, UI text, CLAUDE.md files ❌
- [x] al-orc `--help` and README examples name an internal host (`alex-linux-pc`) and an org
      (`chisel`): use fictional ones (`my-laptop`, `acme`).
- [x] factory-template `CLAUDE.md`: `ctx.cursor`, `isolate`, `--empty`, a local run conveys first.
- [x] al-orc `--help` (`src/cli/index.js:57`): `stations` creates, edits, runs and queries.
      Comment `:9`: "running a station locally".
- [x] al-control `--help` (`src/cli/index.js:139`): "conveyor order". Comment
      `workpieces/show.js:64`: "station".
- [x] control-room tooltip `src/views/workpiece/ViewWorkpiece.jsx:162`: "Start the factory
      session to link work records" (UI text: a one-line change, not a layout change).
- [x] Workspace `CLAUDE.md:39,47-48`: a factory repo holds handlers, not definitions; the
      Orchestrator holds every definition and schedules every run.

### Found on the way (code, not docs: issue files, no fix now)
- `is_enabled` and archiving apply at once only for runs; the conveyor and watcher lists are
  fixed at session start (`src/utils/watched-stations.js:41-43`).
- `StopError` doesn't stop seeds already queued (`src/seed.js:277-278`).
- Seed crash recovery works only while the workpiece is still in `output/`; after the conveyor
  moves it, the next run can seed the same key again with the same number (`src/seed.js:216-223`).
- A local `factory stations run` writes a line head's real registry, cursor and `output/`
  (`src/define-station.js:64`).
- `attachWorkpieces` is sent more than once when a run uses both `eachWorkpiece` and `seed`,
  each overwriting the local `workpieces.json` (`src/orchestrator.js:259`).
- `.factory/factory.json` is written by the watchers, not `startFactory`: a factory that only
  calls `startFactory` never writes it.

### Phase 8: Ship and check ❌
- [x] Commit per repo; `ship` the orchestrator and assemblyline.sh and check the pages live
      (2026-12-05: assemblyline.sh `9909341`, orchestrator `790f7b95`; CI and deploy green;
      smoke OK on mobile WebKit and desktop Chromium, public pages only). Every other repo
      pushed, except al-factory: its GitHub repo is archived, so its banner commit `e3feedd`
      stays local until Alex unarchives it or drops it.
- [x] Re-run the old-form grep in every repo in scope; it comes back empty or only history.
- [x] No knowledge note cites a decision record, WIP or date; no README holds reference.
- [ ] Delete this WIP; mark the docs stage done in the spine.

## Related Files

- [spine.md](spine.md) rule 4; decision records `../../decisions/0001`–`0008`
- assemblyline.sh `docs/issues/assemblyline-sh-home-page-shows-steps.md` (out of scope here)
- orchestrator `docs/issues/` (the leftovers and import issues to extend)
