# D2 — Remove scenarios; `--set key=value` changes config for one run

- **Status:** Accepted — 2026-12-02 (lib-factory 0.38.0, al-orc 0.5.0)
- **Scope:** lib-factory's `factory steps run`, al-orc's `stations run`, the factories'
  `.orchestrator/scenarios/`
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 2;
  [local-step-runner.md](../architecture/local-step-runner.md)

## Decision

- **Scenarios are gone.** `factory steps run --scenario`, `.orchestrator/scenarios/<slug>/`,
  `al-orc stations run --scenario` and `.orchestrator/scenarios/stations/` are no longer read.
  The factories' scenario folders are deleted.
- **A local run takes its config from a station** (`--station <CODE>`, or the picker, which
  now lists only stations) or none (`--empty`).
- **`--set key=value` changes one config key for that run**, in both CLIs, spelt the same.
  Repeatable; the value is read as JSON (`true`, `2`, `"x"`), else kept as text; top-level
  keys only. al-orc's bare `--key=value` overrides are gone, and `stations run` parses
  strictly again.

## Why

- **A scenario was a second copy of a station's config.** It existed because a step's code
  and its config live apart, so a step run alone needed config from somewhere. The station
  file already is that somewhere.
- **In practice scenarios flipped one or two keys.** Of the 26 files in chisel and
  vrudhijain, every one changed at most two top-level keys (`dry_run`, `batch_size`,
  `recheck`) or none; factory-alex's one was for a step that no longer exists. Some carried
  a full copy of the station's config (chisel's BK-DI5 account map), which had to be kept in
  step by hand.
- **One less config source** for stages 4 (remove steps) and 7 (definitions in code) to
  migrate.
- **`--set` over bare `--key=value`:** with bare flags any typo became an override sent to
  every step. A named flag lets both CLIs parse strictly.

## Consequences

- The docs that named a scenario now give the `--set` line (chisel and vrudhijain
  `docs/lines/BK-DI.md`, `BK-OD.md`, CLAUDE.md). A step's `dry_run` key is documented in its
  description, and `--station <CODE> --set dry_run=true` runs it dry.
- The quickstart writes the `IN` line and `IN1` station files, and runs `--station IN1`.
- A step that no station runs yet runs with `--empty --set …`.
- factory-ather-warranty, on the Ather laptop, still has scenarios: deleted in
  [ae-lp-factories.md](../wip/simplify/ae-lp-factories.md).
- `migrate-worker-to-factory` (skills) maps scenarios and `--key=value` to `--set`.
