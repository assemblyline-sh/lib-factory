# Move the VS Code extension to Assembly Line, on today's forms

## Status: NOT STARTED
## Priority: P3: it's broken on every factory since stages 4, 7 and 9; only Alex uses it
## Bet: assembly-line-public

`vscode-helper` (FinOpsBricks VS Code Helper, 0.5.1) is still in
`~/ec2code/finopsbricks/vscode/vscode-helper` (remote `finopsbricks/vscode-helper`). It was
built for lib-worker repos, so every lookup it makes reads a path or form the spine has removed.
This WIP moves it into the Assembly Line workspace and points it at what a factory session writes
today. The spine missed it: it isn't in the spine's repo list.

---

## Problem Statement

What the extension reads, and what replaced it:

| Feature | Reads today | Now |
|---|---|---|
| Work record hover, go to definition (`extension.js`, `workRecordLookup.js`) | `temp/work_records/<id>/` | `.factory/work_records/<id>/` (stage 9) |
| Workpiece hover, failed-bin watcher (`workpieceLookup.js`, `extension.js:521`) | `temp/stations/*/…` | `.factory/stations/*/…` (stage 9) |
| Station and line hover (`stationLookup.js`, `lineLookup.js`, `stepUsageLookup.js`) | `.orchestrator/stations/*.json`, `.orchestrator/lines/` | `.factory/factory.json` (stage 7; push and pull are gone) |
| Step go-to-definition (`stepLookup.js`) | `src/steps/*/<slug>.js`, `lib-worker:` slugs | `src/stations/<CODE>__<name>/station.js` (stage 4; no steps) |
| "Show full detail" link | `fob work-records show <id> --all` | `al-orc work-records show <id>` |
| Factory view (`factory/`, experiment) | `~/.fob/fob-factory/config.yml`, a copy of fob-factory's `probe.js` | al-control's `~/.al/al-control/config.yml` and `src/probe.js` |

Its names are FinOpsBricks and "worker" throughout: `finopsbricksHelper.*` commands,
`publisher: "finopsbricks"`, the "Open Worker in New Window" command, `worker` nodes in the
factory tree (workspace `CLAUDE.md`: never "worker").

`port-and-naming.md` (in `apps/assemblyline.sh/docs/wip/`) listed it under *Decide*: "follows
whatever fob-factory becomes". fob-factory became al-control, so it follows now.
`cli-architecture.md` counts its `factory/` as the third copy of the probe and line state.

## Proposed Solution

- **Where:** a new repo in the workspace. Recommended `apps/vscode-extension`, GitHub
  `assemblyline-sh/vscode-extension`. Decide with Alex (`apps/` is "one repo per app"; an editor
  extension fits there better than in `cli/` or `lib/`).
- **History:** start fresh at 0.1.0, as al-control and control-room did. The source's
  `docs/wip/` names a customer worker (`worker-nowapps2`); its history stays in
  `finopsbricks/vscode-helper`, which is archived once the new one works.
- **Factory view:** decide with Alex whether to keep it. It was an experiment to replace
  fob-watch; control-room is that replacement now. If kept, it imports or vendors al-control's
  probe instead of fob-factory's. If dropped, delete `factory/` before the move.
- **One form:** no fallback to `temp/` or `.orchestrator/` (spine rule 2). Every lookup reads
  `.factory/` and `src/stations/`.

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Repo name and folder (recommended `apps/vscode-extension`)
- [ ] Keep or drop the factory view

### Phase 2: Move ❌
- [ ] Copy into the workspace without `.git`, `node_modules`, `*.vsix`; fresh history at 0.1.0
- [ ] Create `assemblyline-sh/<repo>`, push; add the folder to the Unison profile
      (`device-setup/unison/ec2code-all.prf`)
- [ ] Rename: display name "Assembly Line", command prefix (e.g. `assemblyline.*`), publisher
      placeholder, "worker" → "factory" in commands, tree nodes and docs

### Phase 3: Today's forms ❌
- [ ] Work records and bins read from `.factory/` (`workRecordLookup.js`, `workpieceLookup.js`,
      the failed-bin watcher glob)
- [ ] Station and line hover read `.factory/factory.json`; drop `.orchestrator/`
- [ ] `stepLookup.js` + `stepUsageLookup.js` become a station lookup:
      a station code → `src/stations/<CODE>__<name>/station.js`
- [ ] "Show full detail" runs `al-orc work-records show <id>`
- [ ] Factory view (if kept): al-control's config and probe
- [ ] Grep for `temp/`, `.orchestrator`, `steps`, `lib-worker`, `fob`, `worker` comes back empty

### Phase 4: Check and retire ❌
- [ ] `vsce package`, install, check every hover on `factory-alex` (local) and one remote factory
- [ ] README (thin), CLAUDE.md, CHANGELOG; workspace `CLAUDE.md` layout lists the repo
- [ ] Archive `finopsbricks/vscode-helper`; remove it from the Unison profile; update
      `port-and-naming.md` and `cli-architecture.md` (the third probe copy)

## Related Files

- `~/ec2code/finopsbricks/vscode/vscode-helper/` — the extension today
- `~/ec2code/assemblyline/cli/al-control/src/{config,probe}.js` — config and probe to follow
- [9-runtime-folder.md](9-runtime-folder.md) — the `.factory/` layout
