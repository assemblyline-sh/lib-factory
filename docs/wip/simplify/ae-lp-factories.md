# Simplify: carry the changes to the ae-lp factories

## Status: NOT STARTED
## Priority: P3: done once, after the last open stage lands
## Bet: assembly-line-public

Two factories live only on the Ather laptop (`ae-lp-3643`): `factory-ather-warranty` and
`factory-alex-ather`. They are not in this workspace, and a session here can't reliably reach
them over SSH. The [simplification stages](spine.md) migrate only the factories they can
reach. When the last open one has landed (stage 8 was decided against, D8), this WIP carries their changes to the laptop factories
in one pass, in a Claude Code session on the laptop, and commits there.

---

## Problem Statement

The stage WIPs listed `ather-warranty` beside the workspace factories, but a session here
can't grep, migrate or restart it, so each stage would stall on it. The laptop also holds
`factory-alex-ather`, which no stage listed.

## Proposed Solution

Wait until stage 6 is done (its checkpoint ends 2026-12-11). Then, on the laptop, bump both
factories from their current lib version to the final one, and make every stage's factory changes in order. Each stage's WIP
(or its decision record, once the WIP is deleted) is the spec. Restart and run each line once.

## Second-order impacts

- **The orchestrator changes before the laptop factories do.** The lib is pinned per factory,
  but the orchestrator is shared. Each stage that removes orchestrator behaviour (config
  templating in stage 1, scenarios in stage 2, and so on) can break a laptop factory still
  on the old lib. Accepted (Alex, 2026-12-02): these factories may stop working until this
  WIP runs. Each stage should note what it breaks for them, so this pass knows what to fix.
- **One big jump.** Going through seven breaking versions at once is harder to debug than one
  at a time. Apply the stages in order, and run the factory between stages if it helps.

## Implementation Phases

### Phase 1: Survey ❌
- [ ] For both factories: the current lib version, their lines and stations, and which
      stations still run.

### Phase 2: Apply each stage's changes ❌
- [ ] Stage 1: replace any use of the removed exports (`renderTemplate`, `initTemplates`,
      `clearTemp`, `resolveConfig`, `getStepHandler`, `isStepDefinition`, `moveWorkpieces`
      and the others stage 1 lists); move any `{{env.X}}` or `{{step.field}}` in station
      files to code.
- [ ] Stage 2: delete `.orchestrator/scenarios/` (factory-ather-warranty has them); note a
      `--station … --set key=value` line where a doc named one (decision D2).
- [ ] Stage 3 (decision D3, lib 0.40.0): first give every station that loops over all of
      `input/` a `batch_size` (`listWorkpieces(...).slice(0, config.batch_size)`, default the
      old move step's batch). Then run `node <lib-factory repo>/scripts/migrate-conveyor.js`
      (`--dry-run` first) in each factory, write each changed station to the Orchestrator
      (`al-orc --profile ather stations edit <code> --from <bin> --config '<json>'`; `push` is
      gone since al-orc 0.11), and drop `moveFilesStep` from `src/index.js`. The Orchestrator
      already holds the half-way form: SM1's config is the old move step's
      (`source_bin`, `target_bin`) and it has no `from` (2026-12-05).
- [ ] Stage 4 (decision D4, lib 0.42/0.43): merge any station with more than one step into one,
      then run `node <lib-factory repo>/scripts/migrate-to-stations.js` (`--dry-run` first),
      write each station's config with `al-orc stations edit <code> --config`, and move to lib
      0.43. The orchestrator already refuses
      `steps` and needs `work_record_id`, so their sessions on the old lib can't run until then.
- [ ] Stage 5 ([D5](../../decisions/0005-the-lib-runs-the-workpiece-loop.md)): every
      `attachX(work_record.id, …)` becomes `ctx.attachX(…)`; each `processWorkpiece` loop
      becomes `ctx.eachWorkpiece` (with `batch_size` and `concurrency` in the schema,
      `{ sub_bin }` for routing, `{ wait }` for holds). Then lib-factory 0.46.
- [ ] Stage 6 (D6, lib 0.48): every line head uses `ctx.seed`; migrate each registry with
      `scripts/migrate-intake-registry.js` and check with `scripts/check-intake.js`.
- [ ] Stage 7 ([D7](../../decisions/0007-the-orchestrator-owns-definitions.md), lib 0.51):
      once the Orchestrator holds every station's final form, delete `.orchestrator/`,
      gitignore it, and restart; the session reads its definitions from the Orchestrator.
- [ ] Stage 9 ([9-runtime-folder.md](9-runtime-folder.md), lib 0.52.1): station code reaches its
      own files through `bin(<CODE>)`, never `'temp', 'stations'`; tests and docs use
      `.factory/`; `.gitignore` gets `.factory/`, `jsconfig.json` excludes it. A station config
      that holds a path into the station folders changes to `.factory/stations/…` with
      `al-orc --profile ather stations edit`, with the session stopped. The first start on 0.52.1
      moves `temp/stations` and `temp/work_records` into `.factory/` (check the log for
      `Moved`); then delete `.orchestrator/`. Run the stage 6 scripts before this bump: they
      read either layout.
- Stage 8 was decided against ([D8](../../decisions/0008-the-orchestrator-keeps-scheduling.md)):
  nothing to do.

### Phase 3: Run ❌
- [ ] Bump to the final lib, restart, run each line once; crons fire for a day.
- [ ] Delete this WIP.

## Related Files

- Lines in the Orchestrator (profile `ather`): EX, SM (SM0–SM5), at location `ae-lp-3643`
- On `ae-lp-3643`: `~/ec2code/assemblyline/factories/factory-ather-warranty`,
  `~/ec2code/assemblyline/factories/factory-alex-ather`
- The stage WIPs in this folder
