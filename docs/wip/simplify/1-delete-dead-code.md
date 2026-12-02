# Simplify 1: Delete dead code

## Status: IN PROGRESS (phases 1–4 done; release left)
## Priority: P2: first stage of the simplification; shrinks what every later stage must touch
## Bet: assembly-line-public

Remove the features no factory uses: two-layer templates, `clearTemp`, config templating
(`{{step.field}}` and `{{env.X}}`), and `item_id` on the station run route. Remove the stale
comments and names around them. No station changes behaviour. `attachFile` stays. Part of
[the spine](spine.md).

---

## Problem Statement

These exist in the lib, the orchestrator and the docs, but no factory uses them. Each one is
still read, documented and kept working.

| Feature | Where | Use in factories |
|---|---|---|
| Two-layer `renderTemplate` / `initTemplates` | `src/utils/template-renderer.js`, `startFactory` calls `initTemplates` | 0 files; every report uses `renderLocal` (94 files) |
| `clearTemp` | lib `src/orchestrator.js` | 0. factory-alex and factory-alex-mac wrote their own temp pruner instead. |
| `{{step.field}}` config templating | lib `src/utils/config-resolver.js`; orchestrator `src/utils/templates/resolveConfig.js`, called in `poll` | 0 |
| `{{env.X}}` config templating | the same two resolvers | 3 (`{{env.TECH_WORKSPACE_DIR}}` in factory-tech). The docs already say to read env in code. |
| `item_id` on `POST /api/v1/stations/:id/run` | orchestrator route | Documented in the route as "currently unused" |

**Stale text:**
- The `steps` comment in `Stations.model.js` (`{order, name}`) doesn't match the real shape.
- "process" naming lingers in jobs (`getProcess`, `processesChecked`) and in mocks (`processesData.js`, `processData.js`).

### Why each was added

All of these came from the FinOpsBricks era (February–March 2026), when a "process" was a chain
of steps that passed data through the orchestrator. worker-nowapps (`@fob/lib-worker` v0.22,
on the deprecated FinOpsBricks orchestrator) still uses most of them. No Assembly Line factory does.

- **`renderTemplate`** (lib `510f435`, 2026-02-07): templates in a central `src/templates/`,
  the factory's copy overriding the lib's, so the lib could ship shared report templates and
  partials. `renderLocal` (2026-05-21; the template sits next to the step) replaced it.
  Markdown reports keep working: `renderLocal`, then `attachReport` or `attachDocument`.
- **`clearTemp`**: every `attach*` call writes a local copy to `temp/work_records/{id}/` for
  inspection; `clearTemp` was meant to delete it after a run. Nothing ever called it.
- **`{{step.field}}`** (orchestrator `8aa3aebd` 2026-02-18, lib `24b3b1c` 2026-02-24): step 1
  returned output, the orchestrator stored it in `step_outputs`, and step 2's config named it
  (`"emails": "{{poll_email_inbox.emails}}"`); the orchestrator filled it in before
  dispatch. Steps now pass data through files in the workpiece folder, and stage 4 removes
  multi-step stations.
- **`{{env.X}}`** (same commits): station configs are JSON in git, pushed to the orchestrator's
  database. The placeholder let a config name a per-machine or secret value (a path, an API
  key) without storing it. It went wrong twice: the session logs every step's resolved
  config, so secrets reach the logs; and the orchestrator's `resolveConfig` fills `env.X` in
  `poll` from **its own** `process.env`, so a station config can pull the orchestrator's
  environment into a factory. Reading `process.env` in the step does the same job safely.
- **`item_id`**: left from the items model, removed elsewhere in the items deprecation (orchestrator `f0a2a3b4`).

### Kept: `attachFile`

`attachFile` (lib `d158a83`, orchestrator `530d8066`, 2026-03-12) uploads a binary file (CSV,
Excel, PDF, image) as a supporting document on the work record. No Assembly Line factory uses
it yet, but worker-nowapps used it for invoice PDFs and Tally output, and stations will attach
CSVs as supporting documents. A file left in the workpiece folder can't be seen from the
orchestrator, so there is no alternative. It stays, with its route, `file_content` column and docs.

## Proposed Solution

Delete each of these from every place it appears, with its docs. Move factory-tech's three
`{{env.TECH_WORKSPACE_DIR}}` to `process.env` reads in its steps.

`step_outputs` itself stays. The orchestrator still stores it and shows it in the step output
tab. Only templating *from* it goes here; storing it goes in stage 4.

## Second-order impacts

- **Template resolution in `poll`.** Removing it means a station config containing `{{` is
  sent as a literal. The grep shows only factory-tech's three uses, which this stage moves.
- **`initTemplates` and `startFactory`.** `startFactory` takes `callerUrl` to call
  `initTemplates`, and `buildUserAgent` also uses `callerUrl`. Keep the parameter and drop
  only the template call.
- **`clearTemp` and the temp copies.** Deleting `clearTemp` changes nothing, since nothing
  calls it. The `attach*` local copies and `workRecordFile` scratch files stay in
  `temp/work_records/{id}/`. A separate mechanism removes old work record folders and
  completed workpieces (the temp pruner in factory-alex and factory-alex-mac), so the lib
  needs no cleanup function (Alex, 2026-12-02).
- **The factory-tech step.** Its config schema must accept the path from env. Check with
  `factory steps run`.

## Implementation Phases

### Phase 1: Confirm unused ✅
- [x] Grep every factory in the workspace for each export (the laptop factories wait for
      [ae-lp-factories.md](ae-lp-factories.md)). Word match in the 121 factory files that import
      the lib, plus `cli/`, `apps/` and `skills/`. No factory uses these exports:
  - Removed with their code: `renderTemplate`, `initTemplates`, `clearTemp`,
    `resolveConfig`, `getStepHandler` (nothing in the lib calls it either). The only other
    callers are in the archived `cli/al-factory` and the orchestrator's own `resolveConfig`.
  - Used only inside the lib, so only the export goes: `validateEnv`, `isStepDefinition`,
    `runStepLocally`, `isLocalRun`, `workRecordDir`, `moveWorkpieces`, `isWorkpieceDir`,
    `cleanupOrphanedDoing`, `startIntakeWatcher` (started by `startBinWatcher`). Their rows
    leave the README's API table; the architecture notes that describe them stay.
  - Kept: `attachFile` (see above); `createHandler` (4 factory tests use it).
- [x] Check production for stations whose config contains `{{`: none in the `alex`,
      `fob-devops`, `chisel` and `srga` orgs (85 stations, archived included); the tech ops
      org held factory-tech's three, which phase 2 moved. The Ather org waits for
      [ae-lp-factories.md](ae-lp-factories.md).

### Phase 2: Migrate the only user ✅
- [x] factory-tech (`add7c1d`): `syncClone` reads `TECH_WORKSPACE_DIR` and throws if unset;
      TD1, TF1 and TF2 drop `workspace_dir` from their schema and station file. Tests and
      typecheck pass; `syncClone` checked against the standards clone; session restarted.
- [x] Pushed with the new `tech-ops` profile. The tech ops org's 6 stations held exactly these
      three placeholders; none remain.
- [x] Ran TD1, TF1 and TF2 once with empty bins (no GitHub side effects): all completed, and
      each step's config arrived without `workspace_dir`.

### Phase 3: Delete ✅
- [x] lib (`b88899e`): `template-renderer.js`, `config-resolver.js` and their calls in
      `startFactory`, `createHandler` and `runStepLocally`; `clearTemp`; `getStepHandler`; the
      exports listed in phase 1. Steps log their config once (`Config:`). The fixture step B1
      reads `FIXTURE_SUFFIX` in code, so the tests still cover `.env` loading. 115 tests pass.
      (There was no lib `templates/` dir.)
- [x] orchestrator (`f3172946`): `src/utils/templates/` and its test; `poll` sends the stored
      config. `item_id` was only in the run route's doc comment. Fixed the `Stations.steps`
      comment; "process" names were in `checkScheduledStations` (now `stationsChecked`,
      `stationsQueued`; nothing reads them) and the story mocks (`stationsData.js`,
      `stationData.js`). 528 tests, typecheck and lint pass.
- [x] al-orc: no client code for anything removed; no change.

### Phase 4: Docs and tools ✅
- [x] lib (`b32b127`, `d17336a`): README tables, CLAUDE.md, `docs/architecture/` (deleted
      `two-layer-templates.md` and `template-helpers.md`; updated `start-factory`,
      `temp-file-storage`, `task-structure`, `local-step-runner`, `handler-resolution`).
- [x] Site guides (`0d2b567`): `keep-step-data`, `environment-and-secrets`, `test-a-step`,
      `debug-a-run`, `quickstart`, `ai-agents`. Steps now log one `Config:` line, so every
      `Raw config` / `Resolved config` example changed.
- [x] Orchestrator docs (`0e3f0415`): `objects/station`, `api/endpoints/factory/poll`,
      `step-data-flow`, `factory-architecture`, `station-run-cli`, glossary.
      (`complete` and `work-record` had nothing.) Its P0 WIP
      `stop-env-templates-leaking-secrets.md` is marked fixed in code, pending deploy.
- [x] factory-template: nothing to change. factory-actual (`6aba569`, `1947e6b`),
      factory-srga (`5271bfa`), factory-alex (`58e2809`), factory-alex-mac (`f89c79d`): docs and
      comments.
- [x] Skills (`92ba929`): `migrate-worker-to-factory/name-map.md` maps each removed feature.
- [x] Deleted the finished `../config-based-step-discovery.md` WIP.
- [x] Workspace grep comes back clean outside history (WIPs, changelogs, decisions) and these
      kept on purpose: the landing page's frozen `/landing/v2` example log (`Raw config`; a
      landing-page-designer change if wanted) and local `.claude/settings.local.json`.
- Not done, out of scope: the orchestrator's architecture notes still describe the old items
  model (`item_id` on work records, in `station-run-*.md`, `trigger-types.md`,
  `debugging-executions.md`, `troubleshooting.md`, `testing-patterns.md`). A separate cleanup.

### Phase 5: Release and checkpoint 🔄
- [x] Orchestrator deployed (CI and Deploy Main green for `0e3f0415`); a TD1 run on the old
      lib completed against it.
- [x] lib-factory 0.37.0 committed, tagged `v0.37.0` and pushed (`ac4df60`).
- [ ] `npm publish` (needs `npm login` on alex-linux-pc), then `/bump-dependents`.
- [ ] Skills `name-map.md` line 3 names lib-factory 0.1.0 as the target; set the released version.
- [x] Deleted the orchestrator's `stop-env-templates-leaking-secrets.md` WIP (`c3c5793c`).
- [ ] Restart every factory session; one run per live line moves workpieces.
- [ ] Decision record (including why `attachFile` stays); delete this WIP.

## Related Files

- lib: `src/utils/template-renderer.js`, `src/utils/config-resolver.js`, `src/orchestrator.js`, `src/define-step.js`, `src/factory.js`, `src/index.js`
- orchestrator: `src/app/api/factory/poll/route.js`, `src/utils/templates/`, `src/database/models/core/Stations.model.js`, `src/jobs/`, `src/app/api/v1/stations/[id]/run/route.js`
