# Simplify 2: Remove scenarios

## Status: IN PROGRESS
## Priority: P2: removes a config source that stages 4 and 7 would otherwise have to migrate
## Bet: assembly-line-public

Delete `.orchestrator/scenarios/` and the code that reads it. Running a step locally takes
its config from its station file, with `--set key=value` for the few values a run needs to
change. Part of [the spine](spine.md).

---

## Problem Statement

A scenario is a saved config for running one step on its own (`factory steps run <slug>
--scenario <name>`). It exists because a step's code and its config live apart: code in
`src/steps/`, config in station JSON. So a step run alone needs a config from somewhere.

**Where scenarios exist today:**
- **Step scenarios** (`.orchestrator/scenarios/<slug>/<name>.json`), read by lib-factory's
  `factory steps run`:
  - factory-chisel: 8 folders, mostly `dry-run`/`live` pairs.
  - factory-vrudhijain: 6 folders.
  - factory-alex: 1 folder, `alex__send_email`, for a step that no longer exists.
- **Station scenarios** (`.orchestrator/scenarios/stations/<code>/<name>.json`), read by
  `al-orc stations run --scenario`: no factory has any.
- **The orchestrator** has no scenarios. No factory code or test reads them.

What they're used for in practice is flipping one or two values (dry run vs live). A flag
does that.

## Proposed Solution

- `factory steps run <slug>` takes its config from the station that runs the step, as
  `--station` does today. The picker shows stations, not scenarios.
- Add `--set key=value` (repeatable, JSON-parsed values) to override config keys for one run.
  `al-orc stations run` already accepts `--key=value` as `step_overrides`; keep the two
  spellings the same.
- `--empty` stays, for a step no station runs yet.
- Convert each chisel and vrudhijain `dry-run`/`live` pair into a `--set` line in that
  station's docs or its step's file comment, then delete the folders.

## Second-order impacts

- **Habits and docs that say `--scenario`.** The site's quickstart and test-a-step guide teach
  it, and so does the `migrate-worker-to-factory` skill.
- **A step that no station runs** loses its saved config. Today none exists except the dead
  `alex__send_email`.
- **`local-step-runner.md` WIP** (98%) documents `--scenario`. Finish it here.

## Implementation Phases

### Phase 1: Decide ✅
- [x] Flag spelling: `--set key=value`, repeatable, in both the lib CLI and `al-orc stations
      run`. The value is JSON-parsed (`true`, `2`, `"x"`), else taken as a string; keys are
      top-level only (no scenario sets a nested key). al-orc's bare `--key=value` goes: any
      typo became an override. Its one user is a plan, factory-alex's
      `transfer-reconciliation-line.md` (`--month=2026-10`), updated in phase 4.
- [x] What each scenario changes versus its station's config (key order ignored):

  | Step | Scenario | Changes | Factories |
  |---|---|---|---|
  | BK-BF1_01_import_feed | dry-run / live | `dry_run=true` / nothing | chisel |
  | BK-BR0_03_apply | dry-run / live | `dry_run=true` / nothing | chisel |
  | BK-DI3_01_check_documents | recheck | `recheck=true` | chisel, vrudhijain |
  | BK-DI5_01_post_to_zoho | dry-run | `dry_run=true batch_size=100` | chisel |
  | BK-DI5_01_post_to_zoho | small-batch | `batch_size=2` | chisel, vrudhijain |
  | BK-LS0_01_snapshot_gl | default | nothing | chisel, vrudhijain |
  | BK-LS1_01_sync_accounts | dry-run / live | `dry_run=true` / nothing | chisel, vrudhijain |
  | BK-LS1_02_post_transactions | dry-run | `dry_run=true batch_size=100` | chisel, vrudhijain |
  | BK-LS1_02_post_transactions | live-one | `batch_size=1` | chisel, vrudhijain |
  | BK-OD0_03_publish | dry-run / live | `dry_run=true` / nothing | chisel, vrudhijain |
  | alex/send_email | test-email | a whole config; no station runs the step, and the step is gone | alex |

  Every one is at most two top-level keys, so `--set` replaces them all. The `live` and
  `default` ones equal the station's config, so `--station` already does them.

### Phase 2: Lib and al-orc ✅
- [x] lib: add `--set`; remove `--scenario`, the scenario picker branch in `src/cli/steps.js`,
      and the scenario readers in `src/utils/orchestrator-files.js`; tests (113 pass).
- [x] al-orc: remove `stations run --scenario` and the `scenarios/stations/` reader; `--set`
      replaces bare `--key=value`, and strict parsing is back on for `run` (79 pass).

### Phase 3: Factories ✅
- [x] factory-chisel, factory-vrudhijain, factory-alex: delete `.orchestrator/scenarios/`; note
      the dry-run invocation where the scenario used to be. Where a doc named a scenario
      (CLAUDE.md, `docs/lines/BK-DI.md`, `BK-OD.md`) it now gives the `--set` line; the other
      steps' descriptions already name their `dry_run` key. Finished WIPs that mention
      scenarios are left as history.
- [x] Also: the srga and template CLAUDE.md example, factory-alex's TR0 plan
      (`--set month=2026-10`) and srga's open `recheck` item.
- Bumping and running one step per factory with `--set` needs the released lib: phase 5.

### Phase 4: Docs and tools ✅
- [x] Site: `quickstart`, `guides/test-a-step`, `guides/factory-repo`, `guides/redo-work`,
      `ai-agents`, and the homepage's run command. The quickstart now writes the `IN` line and
      `IN1` station files and runs `--station IN1`; its later `push --all` registers them.
- [x] lib-factory README, CLAUDE.md, `docs/architecture/local-step-runner.md`; closed and
      deleted `../local-step-runner.md` (the site docs were its last item).
- [x] factory-template CLAUDE.md (phase 3); al-orc README.
- [x] skills: `migrate-worker-to-factory/name-map.md`.
- [x] Grep `scenario` across the workspace: only unrelated hits remain (test helpers, the
      orchestrator's Storybook commands, finished WIPs, al-factory (archived), and positioning
      copy that means tests). Left for the marketer: claim 8 in
      `apps/assemblyline.sh/docs/positioning/claims.md` quotes `--scenario <name>`.

### Phase 5: Release and checkpoint ❌
- [ ] Release lib-factory and al-orc; `/bump-dependents`; restart sessions.
- [ ] Run one step per factory (chisel, vrudhijain) with `--station … --set dry_run=true`.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/cli/steps.js`, `src/cli/picker.js`, `src/utils/orchestrator-files.js`, `src/local-run.js`
- al-orc: `stations run`
- factories: `.orchestrator/scenarios/`
