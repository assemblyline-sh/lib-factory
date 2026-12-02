# Simplify 1: Delete dead code

## Status: NOT STARTED
## Priority: P2: first stage of the simplification; shrinks what every later stage must touch
## Bet: assembly-line-public

Remove the features no factory uses: two-layer templates, `attachFile`, `clearTemp`, and
config templating. Remove the stale comments and names around them. No station changes
behaviour. Part of [the spine](spine.md).

---

## Problem Statement

These exist in the lib, the orchestrator and the docs, but no factory uses them. Each one is
still read, documented and kept working.

| Feature | Where | Use in factories |
|---|---|---|
| Two-layer `renderTemplate` / `initTemplates` | `src/utils/template-renderer.js`, `startFactory` calls `initTemplates` | 0 files; every report uses `renderLocal` (94 files) |
| `attachFile` | lib `src/orchestrator.js`; orchestrator `api/factory/attach-file`, `SupportingDocuments.file_content` | 0 |
| `clearTemp` | lib `src/orchestrator.js` | 0. factory-alex and factory-alex-mac wrote their own temp pruner instead. |
| `{{step.field}}` config templating | lib `src/utils/config-resolver.js`; orchestrator `src/utils/templates/resolveConfig.js`, called in `poll` | 0 |
| `{{env.X}}` config templating | the same two resolvers | 3 (`{{env.TECH_WORKSPACE_DIR}}` in factory-tech). The docs already say to read env in code. |
| `item_id` on `POST /api/v1/stations/:id/run` | orchestrator route | Documented in the route as "currently unused" |

**Stale text:**
- The `steps` comment in `Stations.model.js` (`{order, name}`) doesn't match the real shape.
- "process" naming lingers in jobs (`getProcess`, `processesChecked`) and in mocks (`processesData.js`, `processData.js`).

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
- **Supporting docs.** If any stored document has `file_content`, the download route must
  still serve it, or the data must be dropped deliberately. Check production before removing
  the column.
- **The factory-tech step.** Its config schema must accept the path from env. Check with
  `factory steps run`.

## Implementation Phases

### Phase 1: Confirm unused ❌
- [ ] Grep every factory (including factory-ather-warranty on the Ather laptop) for each
      export: `renderTemplate`, `initTemplates`, `attachFile`, `clearTemp`, `resolveConfig`,
      `getStepHandler`, `isStepDefinition`, `moveWorkpieces`. Add any other export with no use.
- [ ] Check production for supporting documents with `file_content`, and for stations whose
      config contains `{{`.

### Phase 2: Migrate the only user ❌
- [ ] factory-tech: read `TECH_WORKSPACE_DIR` from `process.env` in the 3 steps, remove
      `{{env…}}` from the station files, `al-orc stations push`, restart, run each station once.

### Phase 3: Delete ❌
- [ ] lib: `template-renderer.js` and the lib `templates/` dir, `initTemplates` call,
      `attachFile`, `clearTemp`, `config-resolver.js` and its call in `define-step.js`, the
      unused exports confirmed in phase 1, and their tests.
- [ ] orchestrator: `resolveConfig` templating in `poll`, `attach-file` route (and the
      `file_content` column if phase 1 found none), `item_id`, stale model comment,
      "process" names in jobs and mocks.
- [ ] al-orc: any client method for the removed endpoints.

### Phase 4: Docs and tools ❌
- [ ] lib-factory README, CLAUDE.md, and `docs/architecture/` (`two-layer-templates.md`,
      `template-helpers.md`, `start-factory.md`, `temp-file-storage.md`,
      `task-structure.md`, `local-step-runner.md`).
- [ ] Site guides: `keep-step-data`, `environment-and-secrets`, `test-a-step`, `debug-a-run`, `quickstart`.
- [ ] Orchestrator docs: `objects/station`, `objects/work-record`, `api/endpoints/factory/poll`, `complete`.
- [ ] factory-template README and CLAUDE.md.
- [ ] Close the stale `../config-based-step-discovery.md` WIP.
- [ ] Grep for each removed name across the workspace and the skills plugin; it comes back empty.

### Phase 5: Release and checkpoint ❌
- [ ] Deploy the orchestrator. Release lib-factory as a breaking version. `/bump-dependents`.
- [ ] Restart every factory session; one run per live line moves workpieces.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/utils/template-renderer.js`, `src/utils/config-resolver.js`, `src/orchestrator.js`, `src/define-step.js`, `src/factory.js`, `src/index.js`
- orchestrator: `src/app/api/factory/poll/route.js`, `src/app/api/factory/attach-file/`, `src/utils/templates/`, `src/database/models/core/Stations.model.js`, `src/jobs/`
