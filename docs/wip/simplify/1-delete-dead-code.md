# Simplify 1: Delete dead code

## Status: NOT STARTED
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
      `fob-devops`, `chisel` and `srga` orgs (85 stations, archived included). The tech ops
      org (factory-tech) has no `al-orc` profile here; its station files, pulled from that org
      in `c3e436c`, hold the only three, which phase 2 moves.

### Phase 2: Migrate the only user 🔄
- [x] factory-tech (`add7c1d`): `syncClone` reads `TECH_WORKSPACE_DIR` and throws if unset;
      TD1, TF1 and TF2 drop `workspace_dir` from their schema and station file. Tests and
      typecheck pass; `syncClone` checked against the standards clone; session restarted.
      The old config's extra `workspace_dir` is dropped by zod, so restart-before-push is safe.
- [ ] `al-orc stations push` the three files. Needs an `al-orc` profile for the tech ops org
      (`al-orc login`); none is configured on alex-linux-pc.
- [ ] Run TD1, TF1 and TF2 once (or let their next watch-triggered runs do it) and check
      each work record.

### Phase 3: Delete ❌
- [ ] lib: `template-renderer.js` and the lib `templates/` dir, `initTemplates` call,
      `clearTemp`, `config-resolver.js` and its call in `define-step.js`, `getStepHandler`,
      the exports listed in phase 1, and their tests.
- [ ] orchestrator: `resolveConfig` templating in `poll`, `item_id`, stale model comment,
      "process" names in jobs and mocks.
- [ ] al-orc: any client method for the removed endpoints.

### Phase 4: Docs and tools ❌
- [ ] lib-factory README, CLAUDE.md, and `docs/architecture/` (delete `two-layer-templates.md`
      and `template-helpers.md`; update `start-factory.md`, `temp-file-storage.md` (drop the
      Cleanup section), `task-structure.md`, `local-step-runner.md`).
- [ ] Site guides: `keep-step-data`, `environment-and-secrets`, `test-a-step`, `debug-a-run`, `quickstart`.
- [ ] Orchestrator docs: `objects/station`, `objects/work-record`, `api/endpoints/factory/poll`, `complete`.
- [ ] factory-template README and CLAUDE.md.
- [ ] Close the stale `../config-based-step-discovery.md` WIP.
- [ ] Grep for each removed name across the workspace and the skills plugin; it comes back empty.

### Phase 5: Release and checkpoint ❌
- [ ] Deploy the orchestrator. Release lib-factory as a breaking version. `/bump-dependents`.
- [ ] Restart every factory session; one run per live line moves workpieces.
- [ ] Decision record (including why `attachFile` stays); delete this WIP.

## Related Files

- lib: `src/utils/template-renderer.js`, `src/utils/config-resolver.js`, `src/orchestrator.js`, `src/define-step.js`, `src/factory.js`, `src/index.js`
- orchestrator: `src/app/api/factory/poll/route.js`, `src/utils/templates/`, `src/database/models/core/Stations.model.js`, `src/jobs/`, `src/app/api/v1/stations/[id]/run/route.js`
