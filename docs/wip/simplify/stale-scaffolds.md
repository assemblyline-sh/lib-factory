# Stale scaffolds and examples outside the spine's repos

## Status: NOT STARTED
## Priority: P3: a new repo made with the old command starts on lib-worker
## Bet: assembly-line-public

Small leftovers of the old forms in places the spine's repo list doesn't cover: Claude Code
commands that scaffold a lib-worker repo, and one engineering-standards example. Each is under
an hour.

---

## Problem Statement

- **`worker-repo` command, two copies.** `~/.claude/commands/fob/new/worker-repo.md`
  (`/fob:new:worker-repo`) and this repo's `.claude/commands/worker-repo.md` (untracked) scaffold
  `worker-{ORG}` on `@fob/lib-worker` with `.orchestrator/processes/` and `src/steps/`. A new
  factory starts from `factory-template` now, and the FinOpsBricks orchestrator is deprecated, so
  neither copy should create anything.
- **engineering-standards `cli/command-grammar.md:156-158`** uses `temp/stations/` in its
  example; since stage 9 the bins are in `.factory/stations/`.

Not in this WIP (owned elsewhere):
- The FDE and platform handbooks still describe `defineStep`, `move_files` and `temp/stations/`
  for the FinOpsBricks workers. The FDE handbook's `docs/wip/handbook-content-inventory.md`
  owns that.
- The station libraries are still named `@fob/lib-worker-ai` and `-google` (5 factories use
  them). `engine-fork.md` → *Out of Scope* tracks porting them as `@assemblyline/` libraries.

## Implementation Phases

### Phase 1: Commands ❌
- [ ] Delete `.claude/commands/worker-repo.md` here
- [ ] Delete `~/.claude/commands/fob/new/worker-repo.md`, or replace it with a pointer to
      `factory-template` (ask Alex which)

### Phase 2: Example ❌
- [ ] `engineering-standards/cli/command-grammar.md`: `temp/stations/` → `.factory/stations/`
