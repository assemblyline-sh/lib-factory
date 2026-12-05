# factory-scene reads today's definitions

## Status: NOT STARTED
## Priority: P4: the rendered explainer is unaffected; only rendering a new line from a factory is broken
## Bet: assembly-line-public

`factory-scene` (`~/ec2code/finopsbricks/lib/factory-scene`, `@fob/factory-scene`) draws an
assemblyline.sh line in 3D and renders the explainer video on the assemblyline.sh landing page.
Its transform builds a line from a worker's `.orchestrator/` folder and orders stations by their
`lib-worker:move_files` steps, two forms the spine removed. The spine missed it: it isn't in the
spine's repo list.

---

## Problem Statement

- `scripts/transform-line.mjs <worker>/.orchestrator <LINE_CODE>` reads `.orchestrator/stations/`
  and `lines/`. Since stage 7 a factory has no `.orchestrator/`; definitions are in
  `.factory/factory.json` (stage 9).
- `src/transform/fromOrchestrator.js` orders stations by the `lib-worker:move_files` step's
  `source_bin` → `target_bin` (`CONVEYOR_SLUG`). Since stage 3 that is the station's
  `conveyor.from`; since stage 4 there are no steps.
- The README and the fixtures (`tests/fixtures/orchestrator/stations/RX*.json`) show `steps`.
- It's still a FinOpsBricks repo (`finopsbricks/factory-scene`, `@fob/`) though it's
  Assembly Line's picture. `engine-fork.md` left it out of scope; `port-and-naming.md` lists it
  under *Port* (note: Remotion needs a company licence above 3 people).

## Proposed Solution

Make the transform read `.factory/factory.json` and order stations by `conveyor.from`, with no
`.orchestrator/` or `move_files` path left. Moving the repo to `assemblyline-sh` is a separate
choice for Alex; do it in the same pass only if he agrees (fresh history, as al-control).

## Implementation Phases

### Phase 1: Today's definitions ❌
- [ ] `transform-line.mjs` takes a factory root (or `factory.json`) and a line code
- [ ] `fromOrchestrator.js` orders stations from `conveyor.from`; drop `CONVEYOR_SLUG`
- [ ] Fixtures in the station shape (`conveyor`, `config`, no `steps`); tests pass
- [ ] README; grep for `move_files`, `steps`, `.orchestrator` comes back empty

### Phase 2: Home ❌
- [ ] Decide with Alex: move to `lib/factory-scene` under `assemblyline-sh` (`@assemblyline/`),
      or leave it with FinOpsBricks
- [ ] If moved: fresh history, Unison profile, workspace `CLAUDE.md` layout, `port-and-naming.md`

## Related Files

- `~/ec2code/finopsbricks/lib/factory-scene/scripts/transform-line.mjs`
- `~/ec2code/finopsbricks/lib/factory-scene/src/transform/fromOrchestrator.js`
- [decision D3](../../decisions/0003-conveyor-as-station-field.md), [D7](../../decisions/0007-the-orchestrator-owns-definitions.md)
