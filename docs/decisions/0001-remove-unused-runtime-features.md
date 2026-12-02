# D1 — Remove the runtime features no factory uses; keep attachFile

- **Status:** Accepted — 2026-12-02 (released in lib-factory 0.37.0)
- **Scope:** lib-factory exports and step config handling; the orchestrator's `poll`
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 1

## Decision

Removed, from the lib, the orchestrator and the docs:

- **`{{env.X}}` and `{{step_slug.field}}` in step config.** Config reaches the step as stored. A
  step reads env vars in its code and gets earlier data from files in the workpiece folder.
- **Two-layer templates** (`renderTemplate`, `initTemplates`, a factory `src/templates/`
  overriding the lib's). Reports use `renderLocal`, with the template next to the step.
- **`clearTemp`.** The lib keeps writing local copies to `temp/work_records/{id}/` and never
  deletes them; a factory prunes old work record folders and completed workpieces itself.
- **Exports no factory imports**: `getStepHandler` (dead), and `validateEnv`,
  `isStepDefinition`, `runStepLocally`, `isLocalRun`, `workRecordDir`, `moveWorkpieces`,
  `isWorkpieceDir`, `cleanupOrphanedDoing`, `startIntakeWatcher` (still used inside the lib).
- **`item_id`** in the station run route's docs, left from the items model.

Kept: **`attachFile`**, though no Assembly Line factory calls it yet.

## Why

All of these came from FinOpsBricks' lib-worker (February–March 2026), when a "process" was a
chain of steps passing data through the orchestrator. worker-nowapps still uses them there; in
Assembly Line, steps pass data through workpiece files, and only factory-tech used one feature
(three `{{env.TECH_WORKSPACE_DIR}}`, moved to code).

- **`{{env.X}}` was a security hole, not just dead code.** The orchestrator filled it from its
  *own* environment at poll time, so any org that could push a station could read the
  orchestrator's secrets. And the session logged each step's config after filling it in, so a
  factory secret named this way landed in the log.
- **`{{step.field}}`** served multi-step data passing that workpiece files replaced, and that
  stage 4 removes.
- **`renderTemplate`** was replaced by `renderLocal` in May 2026; 0 of 94 report files used it.
- **`clearTemp`** was never called. Cleanup belongs to the factory, which also deletes bins.
- **`attachFile` stays** because stations will attach CSVs as supporting documents, and a file
  left in the workpiece folder can't be seen from the orchestrator; worker-nowapps proved the
  need (invoice PDFs, Tally output).

## Consequences

- A step logs its config once, as `[slug] Config: …`.
- `NODE_ENV` no longer changes lib behaviour.
- The two factories on the Ather laptop are migrated later, after stage 8
  ([ae-lp-factories.md](../wip/simplify/ae-lp-factories.md)); a `{{…}}` in their station
  config is now sent as a literal.
- `migrate-worker-to-factory` (skills) maps each removed feature for workers still on lib-worker.
