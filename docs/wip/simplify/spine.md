# Simplify the factory pattern: the spine

## Status: IN PROGRESS (~85%): stages 1–5 and 7 done, 8 decided against; 6 at its checkpoint until 2026-12-11; 9 live on every factory (0.52.1, the ae-lp factories 0.53.0), its contract after their checkpoint
## Priority: P2: clearing tech debt that makes every new station harder to write than it needs to be
## Bet: assembly-line-public

The factory pattern grew from an era when a station (then a "process") had several shared
steps, configs lived apart from code, and the orchestrator dispatched every step. Lines have
now run in production long enough to show which parts earn their keep. This spine lists nine
separate cleanups (six done, one at its checkpoint, one decided against, one not started), the order to do them
in, and the rules that keep everything working between them. Each cleanup has its own WIP; this file only sequences and links them.

---

## The rules

1. **One cleanup at a time.** Start the next only when the current one is at its checkpoint.
2. **Each cleanup is a breaking change carried all the way through.** It ends with every
   repo on the new form and the old form removed: lib-factory, the orchestrator, al-orc,
   al-control, control-room, every factory, factory-template, the skills plugin, and every doc.
   No cleanup leaves two supported ways of doing one thing.
3. **Inside a cleanup, expand → migrate → contract.** When a change spans repos that deploy
   separately, first make the receiving side accept both forms, then move every factory,
   then delete the old form. The "both forms" state only ever exists inside an open cleanup.
4. **Docs move with the code, at every stage.** We may stop after any stage (say, after #5),
   and the docs, skills, READMEs, CLAUDE.md files and the site must then describe exactly
   what runs. A stage isn't done until a grep for the old form comes back empty.
5. **Checkpoint = working, not merged.** A stage is done when every factory session has
   restarted on its host on the new lib version, one run of every live line has moved
   workpieces end to end, control-room and al-control show the right lines, and the
   orchestrator's production smoke check is green.
6. **Record the decision.** Each stage ends with a decision record
   (`engineering-standards/git-workflow/decision-records.md`), and its WIP is deleted.

## The sequence

| # | Cleanup | WIP | Why here |
|---|---|---|---|
| 1 | Delete dead code ✅ (0.37.0) | [decision D1](../../decisions/0001-remove-unused-runtime-features.md) | Pure deletions, no behaviour change. Shrinks the surface every later stage has to touch. |
| 2 | Remove scenarios ✅ (0.38.0) | [decision D2](../../decisions/0002-remove-scenarios.md) | Small and independent. Removes a config source that stages 4 and 7 would otherwise have to migrate. |
| 3 | Conveyor becomes a station field ✅ (0.40.0) | [decision D3](../../decisions/0003-conveyor-as-station-field.md) | Takes `move_files` out of the `steps` array, so after it every station has exactly one real step, and stage 4 becomes a rename, not a merge. |
| 4 | Remove steps ✅ (0.43.0) | [decision D4](../../decisions/0004-a-station-is-one-handler.md) | Needs 3. A station has one handler and one config; the work record replaces the step queue. |
| 5 | The lib runs the workpiece loop; attaching moves onto ctx ✅ (0.46.0) | [decision D5](../../decisions/0005-the-lib-runs-the-workpiece-loop.md) | After 4, so 57 files are rewritten once, in the station shape. |
| 6 | The lib owns line-head intake | [6-lib-owns-intake.md](6-lib-owns-intake.md) | After 4 for the same reason (28 files). Independent of 5. |
| 7 | The orchestrator owns station and line definitions; push and pull go ✅ (0.51.2) | [decision D7](../../decisions/0007-the-orchestrator-owns-definitions.md) | Needs 4: one handler per station, so a definition is only the orchestrator's row. Decided 2026-12-04: the orchestrator, not code, has the final say. |
| 8 | The factory session schedules its own runs ✖ decided against | [decision D8](../../decisions/0008-the-orchestrator-keeps-scheduling.md) | Needs 4 and 7. Not agreed (Alex, 2026-12-02): runs must stay triggerable from the orchestrator by API and webhook. Decided 2026-12-04: the orchestrator keeps scheduling and stays the system of record; stations stop blocking each other through `isolate: true` (0.49.0) instead. |
| 9 | The runtime gets a folder, `.factory/` (0.52.1, live 2026-12-05) | [9-runtime-folder.md](9-runtime-folder.md) | Needs 7 (`factory.json`). Decided 2026-12-05: everything the session writes (definitions, bins, work records, local run output) in one gitignored, unsynced folder; `temp/` is scratch again. |

```
1 dead code ─┐
2 scenarios ─┤   independent, quick
             ▼
3 conveyor ──► 4 steps ──┬─► 5 eachWorkpiece ─┐
                         ├─► 6 seed()         ├─► (stop here and still be consistent)
                         └─► 7 orchestrator owns definitions ──► 9 .factory/   (8 scheduling: decided against, D8)
```

5, 6 and 7 can go in any order after 4. The order above does the ones that shorten station
code first.

## What is true if we stop after a stage

| Stop after | A station looks like |
|---|---|
| 2 | Today's model, minus dead exports and scenarios. |
| 3 | Station JSON with `conveyor: { from }`; a `steps` array of one step. |
| 4 | Station JSON with one `config`; one handler file per station, keyed by station code. |
| 5 | `execute(config, ctx)` calls `ctx.eachWorkpiece(wp => ({ sub_bin }))`; attaching is `ctx.attachReport(…)`. |
| 6 | Line-heads call `ctx.seed()`. |
| 7 | Definitions live only in the orchestrator; the session reads them at start and writes a generated, uncommitted `.orchestrator/factory.json`. |
| 9 | The runtime's files live in `.factory/` (`factory.json`, `stations/`, `work_records/`, `runs/`); the lib never writes to `temp/`. |

## Everything each stage must reach

**Repos** (workspace `~/ec2code/assemblyline`):
- `lib/lib-factory`: runtime and the `factory` CLI.
- `apps/orchestrator.assemblyline.sh`: API, jobs, UI, `content/docs`. Deploys through CI/CD (`ship`).
  This is the only orchestrator going forward. orchestrator.finopsbricks.com is deprecated:
  no stage changes it, and no stage keeps anything working against it.
- `cli/al-orc`, `cli/al-control`, `apps/control-room`.
- `apps/assemblyline.sh`: the public docs `content/docs` (method, guides, quickstart, concepts, ai-agents).
- `skills/`: the public plugin (`migrate-worker-to-factory` references steps, `move_files`,
  scenarios, `watch_enabled`).
- The workspace `CLAUDE.md` (vocabulary) and each repo's `CLAUDE.md` and README.
- Outside the workspace: the VS Code extension (`finopsbricks/vscode/vscode-helper`),
  `finopsbricks/lib/factory-scene`, and Claude Code commands that scaffold repos.

**Factories**, each migrated and restarted on its own host:
- `factory-template`: the starter, and the docs' examples come from it.
- `factory-actual`, `factory-alex`, `factory-alex-mac`, `factory-chisel`, `factory-srga`,
  `factory-tech`, `factory-vrudhijain`.
- `factory-ather-warranty` and `factory-alex-ather` live on the Ather laptop, not in this
  workspace. The stages skipped them; [ae-lp-factories.md](ae-lp-factories.md) moved them from
  0.36.3 to 0.53.0 in one pass (2026-12-05).

**Release mechanics, per stage:**
1. Deploy the orchestrator first when it must accept a new field (the expand step).
2. Release lib-factory (`/release`, tag, `npm publish`) and run `/bump-dependents`.
3. For factories on `alex-linux-pc`: commit, `sync.sh <folder>`, `pm2 restart`. For the
   others, deploy on their own hosts.
4. Contract: remove the old form from the orchestrator and lib, then release and deploy again.

## What is left (2026-12-05)

- **Stage 6:** its week-long checkpoint ends 2026-12-11; then D6 and its WIP closes.
- **Stage 9:** [9-runtime-folder.md](9-runtime-folder.md): every factory runs on `.factory/`
  (lib-factory 0.52.1, 2026-12-05). Left: the pushes, the landing strings and the site ship,
  then its contract (remove the move and the readers' `temp/` fallback) after the ae-lp
  factories, and D9.
- **The Ather laptop factories:** [ae-lp-factories.md](ae-lp-factories.md): both on 0.53.0
  and restarted (2026-12-05). Their checkpoint waits on a Databricks login and a Full Disk Access
  grant on the laptop; stage 9's contract follows it.
- **The docs catch up** with every stage (rule 4): done 2026-12-05. Reference on
  assemblyline.sh/docs, thin READMEs, internal notes in each repo's `docs/architecture/`
  (engineering-standards `principles/documentation/structure/thin-readme.md`). The WIP,
  `docs-audit.md`, is in git history; the code behaviour it found is in `docs/issues/`.
- **Repos the list above missed** (found 2026-12-05), each still on the old forms:
  - [vscode-extension.md](vscode-extension.md): the VS Code extension, still
    `finopsbricks/vscode-helper`, reads `temp/`, `.orchestrator/` and `src/steps`; it moves to
    the workspace.
  - [factory-scene.md](factory-scene.md): the explainer's 3D scene builds a line from
    `.orchestrator/` and `move_files` steps.
  - [stale-scaffolds.md](stale-scaffolds.md): the `worker-repo` commands that scaffold a
    lib-worker repo, and an engineering-standards example on `temp/stations/`.
- Then this spine is done: delete it.

Apart from stage 9, no new change to the core architecture is planned (Alex, 2026-12-05). The ideas below stay
parked until a failure shows they're needed.

## Parked (seen, not in this round)

- **How a line is shown:** shipped 2026-12-05, the orchestrator's D5 (each line drawn from
  `conveyor.from`, with splits and merges). End bins and bin counts wait on declared station
  outputs: the orchestrator's issue `orchestrator-pages-cannot-see-bins.md`.
- **Copied code across factories.** chisel, vrudhijain and srga each carry copies of the BK
  and DP steps and utils (23 differing util files between chisel and vrudhijain).
- **The orchestrator and control-room overlap** on line and station views. Revisit after 7,
  when both read the same definitions.
- **`factory start`:** one lib command instead of the 4 `src/index.js` variants across the
  factories, with the temp pruner moved into the lib. Left open by stage 7.
- **Pull when free, and the hybrid.** Each station takes the next workpiece from `input/` as
  soon as a slot is free, owned by the session, with no watcher, `/run` round trip or batch
  edge. The hybrid does this only for conveyor stations and leaves line-heads, cron, API and
  webhook triggers with the Orchestrator, so it stays within D8. It raises what a run is (one
  per batch, per workpiece or per shift). The analysis was `session-runtime-model.md`
  (deleted 2026-12-05; in git history).
- **Isolation by default.** `isolate: true` (0.49.0) runs a station in its own process, so its
  CPU work or crash can't stall the session. It's opt-in; only alex-mac's BL1 sets it, and the
  BL line has been disabled since 2026-11-14, so no isolated run has happened in production
  yet. Watch BL1's first run when BL is turned back on.

## Evidence

Counts from a survey of the 8 factories in the workspace, 2026-12-02: 98 stations and 101
step files.
- **Station shapes:** 34 one-step line-heads; 59 stations are `move_files` plus one step;
  5 have three steps.
- **Lib usage:** `attachReport` 94 files, `processWorkpiece` 57, `attachFile` 0,
  `renderTemplate` 0, `{{step.field}}` 0.
- **Repeated intake:** 28 files use an intake registry.

Each stage WIP cites its own numbers.
