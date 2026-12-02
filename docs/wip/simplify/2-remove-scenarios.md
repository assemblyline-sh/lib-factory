# Simplify 2: Remove scenarios

## Status: NOT STARTED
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

### Phase 1: Decide ❌
- [ ] Flag spelling: `--set key=value` in the lib CLI; align al-orc's `--key=value` to the same.
- [ ] Read every chisel and vrudhijain scenario and list what each one changes versus its
      station config.

### Phase 2: Lib and al-orc ❌
- [ ] lib: add `--set`; remove `--scenario`, the scenario picker branch in `src/cli/steps.js`,
      and the scenario readers in `src/utils/orchestrator-files.js`; tests.
- [ ] al-orc: remove `stations run --scenario` and the `scenarios/stations/` reader.

### Phase 3: Factories ❌
- [ ] factory-chisel, factory-vrudhijain, factory-alex: delete `.orchestrator/scenarios/`; note
      the dry-run invocation where the scenario used to be.
- [ ] factory-ather-warranty: same (it has scenarios).
- [ ] Bump each factory to the new lib; run one step per factory with `--set`.

### Phase 4: Docs and tools ❌
- [ ] Site: `quickstart`, `guides/test-a-step`, `guides/factory-repo`, `guides/redo-work`, `ai-agents`.
- [ ] lib-factory README, CLAUDE.md, `docs/architecture/local-step-runner.md`; close `../local-step-runner.md`.
- [ ] factory-template CLAUDE.md; al-orc README.
- [ ] skills: `migrate-worker-to-factory/name-map.md` and any other mention.
- [ ] Grep `scenario` across the workspace: only unrelated hits remain.

### Phase 5: Release and checkpoint ❌
- [ ] Release lib-factory and al-orc; `/bump-dependents`; restart sessions.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/cli/steps.js`, `src/cli/picker.js`, `src/utils/orchestrator-files.js`, `src/local-run.js`
- al-orc: `stations run`
- factories: `.orchestrator/scenarios/`
