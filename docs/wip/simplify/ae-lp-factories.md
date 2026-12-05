# Simplify: carry the changes to the ae-lp factories

## Status: IN PROGRESS (~80%): both factories on lib-factory 0.53.0 and restarted (2026-12-05); the checkpoint waits on two fixes at the laptop
## Priority: P3: done once, after the last open stage lands
## Bet: assembly-line-public

Two factories live only on the Ather laptop (`ae-lp-3643`): `factory-ather-warranty` and
`factory-alex-ather`. They are not in this workspace. The [simplification stages](spine.md)
migrated only the factories in the workspace; this WIP carried every stage's changes to the laptop
factories in one pass, from a session here over SSH (`ssh alex.vazhatharayil@ae-lp-3643`), and
committed there.

---

## Problem Statement

The stage WIPs listed `ather-warranty` beside the workspace factories, but a session here
can't grep, migrate or restart it, so each stage would stall on it. The laptop also holds
`factory-alex-ather`, which no stage listed.

## Proposed Solution

On the laptop, move both factories from lib-factory 0.36.3 straight to the final form (0.53.0),
with the stages' decision records and WIPs as the spec. Eleven stations is few enough to write each
one in its final form by hand, after the matching stations in the workspace, so the stage scripts
(`migrate-conveyor.js`, `migrate-to-stations.js`, which expect the in-between forms) weren't
run; only `migrate-intake-registry.js` was. Restart, then run each line once.

## Second-order impacts

- **The orchestrator changed before the laptop factories did.** Accepted (Alex, 2026-12-02): both
  sessions failed on every poll from stage 4 (the 0.36.3 lib read `steps` the orchestrator no
  longer sends) until this pass.
- **The orchestrator's half-way definitions.** Stages 3 and 4 had left each conveyor station's
  config as its old move step's (`source_bin`, `target_bin`) with no `conveyor.from`; the
  station's own config was only in the deleted `.orchestrator/stations/*.json`. Each was rewritten
  from that file.
- **SM is rebuilt from zero** (Alex, 2026-12-05). SM0's registry wasn't at
  `temp/stations/SM0/` (factory-ather-warranty's `align-line-sm-with-the-handbook.md` moved the
  code there on 2026-11-30 and deferred the data), so SM0 starts with an empty `ctx.seed`
  registry and cursor and re-seeds from `created_after` (2026-09-01), 5,000 a run. The bins
  weren't cleared: a VIN reaching a bin that holds it replaces it, and SM5 upserts by VIN.

## Implementation Phases

### Phase 1: Survey ✅
- [x] Both on lib-factory 0.36.3, run by pm2 (`~/.nvm/versions/node/v24.19.0/bin`; plain SSH
      finds Homebrew's node 26, not pm2's). Both sessions down since stage 4
      (`Cannot read properties of undefined (reading 'slug')`).
- [x] factory-alex-ather (org alex, al-orc profile `alex-j-v`): line VMA, VMA0 (line head,
      cron 3 h, registry of 59 lines keyed on `unique_id`) → VMA2 → VMA3 (local Whisper over SSH)
      → VMA4 → VMA5 (Claude CLI), each conveyor station on a cron every minute. 57 memos done.
- [x] factory-ather-warranty (org Ather, profile `ather`, branch
      `wip/source-probing-and-sap-prior-art`): line SM, SM0 (line head, Databricks, watermark
      on `createdAt`) → SM1–SM5 (auto-drain, batched lookups through `enrichBin`), 97,265 VINs
      in each `done/`. Scenarios for SM0, SM1, SM5. Line EX is empty.

### Phase 2: Apply each stage's changes ✅
- [x] Stages 1 and 2: no removed export was used beyond those stages 4 and 5 replace;
      `.orchestrator/scenarios/` deleted with `.orchestrator/`.
- [x] Stages 3 and 4: `src/steps/<CODE>_01__…/<slug>.js` became
      `src/stations/<CODE>__<name>/station.js` with `defineStation`; `moveFilesStep` and
      `discoverSteps` left `src/index.js`. Each conveyor station's `--from` and config written
      with `al-orc stations edit` (VMA2–VMA5, SM1–SM5). `npm run step` became `npm run station`.
- [x] Stage 5: every loop is `ctx.eachWorkpiece`, every attach is `ctx.attachReport`. SM1–SM3
      keep one batched Databricks lookup: `enrichBin(ctx, …)` lists the batch `eachWorkpiece`
      takes next, looks it up, and a workpiece the conveyor adds in between waits (`{ wait }`).
- [x] Stage 6: VMA0 and SM0 use `ctx.seed`; SM0's watermark is `ctx.cursor`. VMA0's registry
      migrated (`migrate-intake-registry.js VMA0 --key unique_id`: 59 lines → 57, two repeated
      keys); SM0's starts empty (above).
- [x] Stage 7: `.orchestrator/` deleted (`git rm`) and gitignored; the session writes
      `.factory/factory.json`.
- [x] Stage 9: `.factory/` gitignored and excluded in `jsconfig.json`; factory-alex-ather's temp
      pruner sweeps `.factory/` (copied from factory-alex-mac); ather-warranty's `sm-status.mjs`
      reads `.factory/` and the conveyors in `factory.json`. The scooter master stays in
      `temp/master/`: the factory's own scratch.
- [x] Docs: both CLAUDE.md and README; ather-warranty's data-model notes and its align WIP
      (the rebuild). `docs/reference/` in factory-alex-ather is design history, left as written.
- [x] Tests pass (37 and 73). Typecheck fails on two errors that every factory on 0.53 has:
      [lib-factory-workpiece-result-fails-typecheck.md](../../issues/lib-factory-workpiece-result-fails-typecheck.md).
- [x] Committed on the laptop: factory-alex-ather `043147a` (main), factory-ather-warranty
      `affb3c4` (its checked-out branch). Neither repo has a remote.

### Phase 3: Run ⏳
- [x] Restarted on 0.53.0: both logged `Moved temp/stations` and `Moved temp/work_records into
      .factory/`, `Session established` and their definitions (VMA 5 stations, SM 6); `temp/`
      holds only each factory's scratch. VMA2–VMA5 run every minute (0 of 0).
- [ ] **SM: log Databricks in again.** SM0's run `bnOrQC5wjBIA` failed at its first query: "the
      refresh token is invalid". On the laptop: `databricks auth login --profile ather` (opens a
      browser), then `al-orc --profile ather stations run SM0`. Its cron (07:00, 19:00 IST)
      fails the same way until then; nothing is seeded and no cursor saved.
- [ ] **VMA0: give pm2's node Full Disk Access.** VMA0 fails with "authorization denied" on
      `CloudRecordings.db`. It last seeded on 2026-11-06, and pm2's LaunchAgent dates from
      2026-11-18, so this predates the move: TCC holds the grant per binary, and the LaunchAgent's
      `node` has none (factory-alex-ather's README, "Running"). Grant it to
      `~/.nvm/versions/node/v24.19.0/bin/node` in System Settings → Privacy & Security, then
      `pm2 restart factory-alex-ather`.
- [ ] One run of each line moves workpieces end to end: SM0 seeds and SM5 upserts; the next new
      voice memo reaches VMA5. Then mark this WIP's row in [spine.md](spine.md), and stage 9's
      contract can start ([9-runtime-folder.md](9-runtime-folder.md)).
- [ ] Delete this WIP.

## Related Files

- Lines in the Orchestrator: SM (SM0–SM5) and EX, profile `ather`; VMA (VMA0, VMA2–VMA5),
  profile `alex-j-v`; all at location `ae-lp-3643`
- On `ae-lp-3643`: `~/ec2code/assemblyline/factories/factory-ather-warranty`,
  `~/ec2code/assemblyline/factories/factory-alex-ather`
- factory-alex-mac's VM line: the model for VMA
- The stage WIPs in this folder, and decisions D1–D7
