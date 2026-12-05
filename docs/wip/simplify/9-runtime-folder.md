# Simplify 9: The runtime gets a folder, `.factory/`

## Status: IN PROGRESS (~35%): phases 2 and 3 committed; al-control 0.9.0 and lib-factory 0.52.0 wait to be published
## Priority: P3: `temp/` mixes the runtime's state with scratch files, and nothing says which is which
## Bet: assembly-line-public

Everything the factory session and its stations write at runtime moves into one gitignored
folder at the factory root, `.factory/`: the definitions (`factory.json`, today in
`.orchestrator/`), the station folders with their bins and registries (today
`temp/stations/`), the work record copies (today `temp/work_records/`) and the output of local
runs (today `temp/<CODE>.json`). `.orchestrator/` goes. `temp/` goes back to being the
factory's and people's own scratch space: the lib never writes there. Part of
[the spine](spine.md); after stage 7.

---

## Problem Statement

A factory repo has two kinds of files: the ones you commit (code, docs, config) and the ones
the runtime creates as it runs. Today the runtime's files are split across two folders, and one
of them is shared with everything else:

- **`.orchestrator/`** holds one file, `factory.json` (stage 7). Its name says the orchestrator
  writes it; the factory session does.
- **`temp/`** was a stopgap: a place for files that weren't committed. In every factory it now
  mixes the lib's runtime state with scratch (surveyed 2026-12-05):
  - **The lib's:** `stations/` (bins, intake registries, cursors), `work_records/`, and the
    `<CODE>.json` outputs of `factory stations run`.
  - **Everything else:** screenshots and PDFs (factory-alex), `zoho-token.json` (chisel,
    vrudhijain), `inbox/`, `bank-statements/`, `dashboards/` (chisel), `actual-data/` (actual),
    `archive/`, `pilot-archive-2026-10-20/`, and leftover `lib-factory:move_files.json` files
    from before stage 4.
- Nothing tells a reader which part of `temp/` the runtime depends on. The name says "safe to
  delete", and the bins are the line's work in flight.

## Decisions (2026-12-05)

1. **The folder is `.factory/`.** In the workspace vocabulary the orchestrator is the remote
   app; every file here is written by the factory session on its own host. `.orchestrator/`
   goes, with nothing left in it.
2. **The layout:**
   ```
   .factory/
   ├── factory.json             definitions from the orchestrator, rewritten at every start
   ├── stations/<CODE>/         bins, intake-registry.jsonl, cursor.json, the station's own files
   ├── work_records/<id>/       copies of what a run attached
   └── runs/<CODE>.json         output of `factory stations run` (today temp/<CODE>.json)
   temp/                        the factory's and people's scratch; the lib never writes here
   ```
3. **Everything under `temp/stations/<CODE>/` moves,** not only the bins: a station's own files
   kept next to its bins (chisel's `gl-snapshot.json` and `fed.jsonl`, tech's `schedule.jsonl`,
   alex's `task-registry.jsonl`, `review-log.jsonl`, `.render/`, `rejected/`) are runtime state
   of that station. Other `temp/` folders (`inbox/`, `zoho-token.json`, `actual-data/`…) stay;
   each factory decides about its own.
4. **`.factory/` doesn't sync between machines** (Alex, 2026-12-05). The bins and work records
   stay on the factory floor, the host where the session runs; Unison skips `.factory/` as it
   skips `.orchestrator/` today. al-control and control-room already read a host's bins over
   SSH, not from a synced copy.
5. **The lib moves the old folders itself,** first thing in each entry point:
   `startBinWatcher`, `startIntakeWatcher`, `startFactory` and the `factory` command (0.52.1).
   It renames `temp/stations` and `temp/work_records` into `.factory/`; if `.factory/stations`
   already holds only empty station folders (station modules call `bin()` when they load), it
   moves each station's folder into it. Never on import: 0.52.0 did, and a factory's test run
   on the Mac moved the synced copies of six factories' bins (2026-12-05, see phase 5). Run the
   session and the `factory` command only on the host that runs the factory. A rename on one disk is instant and loses nothing,
   so each host migrates the first time it restarts on the new version. The move is our change's
   own risk (a host restarted without it would see empty bins), so it is built, not noted. It
   goes in the contract phase, once the Ather laptop factories have moved.
6. **Factories stop building the path by hand.** About 30 factory files join
   `process.cwd(), 'temp', 'stations', …`. They use the lib's exported `bin(CODE, …)` instead,
   so the next move is a change in one file. No new helper.

**Out of scope:** the FinOpsBricks workers and their handbooks (platform-handbook
`system-reference.md`, fde-handbook `GLOSSARY.md`): lib-worker keeps `temp/`.
`cli/al-factory` is archived. Decision records and CHANGELOGs keep the old paths as history.
The pruner's `TEMP_TTL_*` names stay (factory-alex, alex-mac); they go when the pruner moves
into the lib (spine, parked: `factory start`).

## Second-order impacts

- **Work in flight must not be lost or duplicated.** A session started on the new lib without
  the move would see empty bins and empty intake registries, and line heads would seed every
  item again. Decision 5 covers it; phase 3 tests it, including a crash before the rename.
- **Readers deploy before the lib.** al-control and control-room look in `.factory/stations`,
  then `temp/stations`, from the expand phase until the contract phase.
- **Unison and the move.** factory-alex runs on Linux and alex-mac on the Mac; both machines
  hold a synced copy of the other's `temp/stations`. When the host renames it, Unison removes
  the mirror on the other machine, which is the wanted end state. Sync both factory folders
  first, so no conflict is pending at the switch.
- **The other machine loses its local copy** of the bins. Anything that read them there (a
  Claude session on the Mac opening factory-alex's bins) goes through al-control instead.
- **`jsconfig.json`** excludes `temp` in every factory so the editor doesn't index the bins;
  it must exclude `.factory` too.

## Implementation Phases

### Phase 1: Decide ✅
- [x] Decisions 1–6 (2026-12-05).

### Phase 2: Expand: the readers ✅ (push pending)
- [x] **al-control 0.9.0** (`a72fe7c`, `b7eee92`): the probe's `stationsRoot()` and
      `factoryJsonPath()` prefer `.factory/`, else `temp/stations/` and
      `.orchestrator/factory.json`; `state` and `factories` return `stations_root`, and the client
      builds workpiece folders from it. Tests cover both layouts. Checked over SSH against
      factory-tech (old layout): lines and workpieces as before.
- [x] **control-room** (`36e0a04`): Rust `stations_root()` (the probe's rule) for local
      folders; remote terminal and workpiece folder from the probe's `stations_root`. Workpiece
      files are named `.factory/stations/…` (`STATIONS_DIR` in `resource-id.js`);
      `strip_stations_prefix()` also takes `temp/stations/…`, so a saved tab still opens. Pins
      al-control 0.9.0 and bundles its probe. Known: "Copy path" on a local factory not yet
      restarted shows the `.factory/` path (until it restarts).
- [x] al-control 0.9.0 published (Alex). control-room 0.6.0: lock on 0.9.0, `check:probe`
      matches. To push: al-control (`v0.9.0`) and control-room's release commit.

### Phase 3: The lib ✅ (0.52.0, `a41ab0f`)
- [x] `src/factoryPaths.js`: `FACTORY_DIR`, `bin()`, `stationsDir()`, `workRecordDir()` under
      `.factory/`, and `moveOldRuntimeFolders()`, run at import (decision 5). Both folders
      present: it warns and moves nothing.
- [x] `workpiece-station.js`, `orchestrator.js`, `seed.js`, `definitions.js`
      (`.factory/factory.json`), `local-run.js` (`.factory/runs/<CODE>.json`), `cli/index.js`
      (help): through `factoryPaths`.
- [x] `scripts/check-intake.js` (`.factory/`; its header warns that importing the lib moves
      the folders), `scripts/migrate-intake-registry.js` (`.factory/stations`, else
      `temp/stations`). `migrate-conveyor.js` and `migrate-to-stations.js` unchanged.
- [x] Tests: the move (both, one, none, already moved, both present) and the `factory` command
      moving an old `temp/stations`; 142 pass. Checked on a copy of factory-template: its
      `temp/stations` and `temp/work_records` moved, `temp/EX*.json` stayed.
- [x] `.gitignore`: `.factory/`. README, CLAUDE.md, `docs/architecture/` (`runtime-folder.md`
      replaces `temp-file-storage.md`).
- [x] Published 0.52.0 (Alex). **No `/bump-dependents`:** each factory moves to 0.52 in
      phase 5 together with its own paths (a station that reads `temp/stations/…` by hand
      would lose its files).
- [x] **0.52.1** (`67f74a4`): the move runs at the entry points, not on import, and merges
      into empty station folders; `check-intake.js` reads either layout and moves nothing.
- [ ] **Alex:** publish 0.52.1; push lib-factory and al-control with tags `v0.52.0`, `v0.52.1`,
      `v0.9.0` (pushing was blocked for Claude).

### Phase 4: Sync rules ✅ (device-setup `fd85ab3`)
- [x] `unison/common.prf`: ignore `assemblyline/factories/[^/]+/\.factory` next to the
      `.orchestrator` rule (that one stays until phase 8).
- [x] `unison/what-to-sync.md`: the `.factory/` row, and factory-alex's paragraph in "running
      on both machines".
- [x] Installed on the Mac: `cp unison/common.prf ~/.unison/` (Unison reads the installed copy;
      the first sync after the repo change still copied three empty `.factory/stations/` trees
      to Linux, now removed). A sync afterwards left `.factory/` alone.
- Sync both factory folders on both machines right before each deploy in phase 5.

### Phase 5: Migrate every factory 🔄
**Incident (2026-12-05, no loss):** running the factory test suites on the Mac with 0.52.0
installed moved `temp/stations` and `temp/work_records` into `.factory/` in actual, alex, chisel,
srga, tech and vrudhijain: the Mac's synced copies of factories that run on alex-linux-pc
(alex-mac and template were untouched). Unison skips `.factory/`, so the next sync would have
deleted those folders on the host. No sync ran; they were renamed back and checked against
the host with `rsync -n` (no file differs on the Mac, nothing added). Fixed in 0.52.1. Until
0.52.1 is installed on the Mac, don't run a factory's tests or `factory` command there.

**Code committed in all 8 factories (2026-12-05):** template `40a2b88`, tech `5ad7482`, actual
`35a964c`, srga `cc980a7`, vrudhijain `253e5f9`, chisel `fe75378`, alex `01b590b`, alex-mac
`8032e55`; synced to Linux. Each has `^0.52.0` in `package.json`; the Mac's `node_modules` holds
a local 0.52.1 (`npm install --no-save` of its tarball). Tests on 0.52.1: all pass but four that
failed before too: srga `post-to-tally`, vrudhijain and chisel `bk-di5-post` (no `factory.json`
on the Mac for factories that run on Linux) and alex-mac `openrouter-whisper`. `.orchestrator/`
stays in each `.gitignore` until phase 8. Linux still runs 0.51 (its `node_modules`); the new
code reaches its files through `bin()`, so it works on either version until the deploy.

Before deploying: publish 0.52.1, `npm install @assemblyline/lib-factory@^0.52.1` in each
factory and commit (0.52.0 moves on import).

For each factory, in its repo, then on its host:
- [ ] Code: every `'temp', 'stations'` and `'temp', 'work_records'` path through `bin()`
      (decision 6). From the 2026-12-05 grep:
      - **alex:** `JB3`, `JR2`, `SI0`, `SV3`, `TC0`, `TC2` stations, `BK-SR1/report.md`,
        `utils/temp-pruner.js`; tests `em3`, `jb1`, `jb5`, `si-line`, `email-client`.
      - **alex-mac:** `utils/temp-pruner.js`; test `url-line-heads`.
      - **chisel:** `BK-DI0`–`DI2`, `BK-LS0`; `utils/bank/{fed-registry,read-books,run-files}`,
        `utils/ops-dashboard/{read-books,run-files}`; `scripts/bkdi4-redo/*`; test `bk-di5-post`.
      - **vrudhijain:** `BK-DI0`–`DI2`, `BK-EM1`, `BK-LS0`; `utils/bkdi-trace.js`,
        `utils/ops-dashboard/*`; tests `bk-di5-post`, `bk-em0-seed`.
      - **tech:** `lib/tracker.js`, `TD0`; tests `TD0`, `TD2`.
      - **actual:** `utils/watermark.js`. **srga:** `scripts/backfill-vendor-ids.js`; test
        `post-to-tally`. **template:** none in code.
- [ ] Tests that build `tmp/temp/stations/…` or read `.orchestrator/factory.json` move to
      `.factory/` in the same commit as the bump to 0.52 (they follow the installed lib).
- [ ] Station configs in the orchestrator that point into the station folders (2026-12-05):
      alex TC0 and TC2 `run_registry`, vrudhijain BK-EM0 and BK-EM1 `intake_registry`
      (`temp/stations/…` → `.factory/stations/…`), changed with `al-orc` at that factory's
      deploy, and their `configSchema` defaults. `inbox_dir`, `watch_path` (`temp/inbox`) and
      actual's `data_dir` (`temp/actual-data`) are the factory's scratch: unchanged.
- [ ] Scripts that read `.orchestrator/factory.json` or `temp/stations`: chisel
      `scripts/bkdi4-redo/lib.js`, srga `scripts/backfill-vendor-ids.js`.
- [ ] `.gitignore`: `.factory/` replaces `.orchestrator/`; `temp/` stays.
      `jsconfig.json`: exclude `.factory`. `.env.example` comments (alex, alex-mac).
- [ ] Deploy (alex-linux-pc: commit, `sync.sh`, `pm2 restart`; the Mac for alex-mac). Check
      the start log shows the move, delete the host's `.orchestrator/`, run each live line once.
- [ ] Order: template, tech, actual, srga, vrudhijain, chisel, alex-mac, alex (busiest last).

### Phase 6: Internal docs ❌
Every doc that a builder or operator reads describes `.factory/`:
- [ ] **lib-factory:** `README.md` (paths, the `.gitignore` advice, intake registry, cursor,
      local runs), `CLAUDE.md` (overview, structure), `docs/architecture/attach-report.md`,
      `attach-document.md`, `local-station-runner.md`; `temp-file-storage.md` becomes
      `runtime-folder.md` (the layout of decision 2, what stays in `temp/`, who prunes) and the
      links to it follow.
- [ ] **orchestrator:** `docs/architecture/glossary.md`, `workpiece-bundle-locality.md`; the
      comment in `src/utils/api/lines.js`; the paths in the `Lines` and `StationHeader` stories.
- [ ] **al-control:** `docs/architecture/clearing-workpieces-safely.md`,
      `probe-does-io-client-does-logic.md`, README if it names a path.
- [ ] **control-room:** `CLAUDE.md`, `docs/architecture/clearing-and-triage-parity.md`,
      `remote-data-vs-vscode.md`.
- [ ] **Each factory:** `CLAUDE.md`, `README.md` (template, actual), `docs/lines/*.md` (alex JB,
      chisel BK-DI/LS/OD, vrudhijain BK-DI/EM/LS/OD), open WIPs and issues that name a live
      path (mechanical replace).
- [ ] **skills plugin** (public, fictional examples only): `migrate-worker-to-factory`
      `SKILL.md`, `cutover.md`, `name-map.md`, `run-plan.md`, `troubleshooting.md`, and the
      scripts `apply-renames.sh`, `build-definitions.sh`, `scan-worker.sh` (a migrated worker's
      `temp/stations` lands in `.factory/stations`).
- [ ] **Workspace:** `../../CLAUDE.md` vocabulary: add `.factory/` (the runtime folder).
      `engineering-standards/cli/command-grammar.md` uses `temp/stations/` only as an example
      of help-text alignment: unchanged.
- [ ] [docs-audit.md](docs-audit.md) is fixing the same files for earlier stages: tell it this
      stage's paths, so a file isn't fixed twice against different forms.

### Phase 7: Public docs (assemblyline.sh) ❌
What a customer reads must show `.factory/` from the day the lib ships it:
- [ ] `content/docs/concepts.mdx`: a factory repo's files, committed vs runtime.
- [ ] `content/docs/method/bins.mdx`, `method/line-head-registry.mdx`: the bin and registry
      paths.
- [ ] `content/docs/guides/factory-repo.mdx`: the repo layout, `.gitignore` (`.factory/`,
      `temp/`), what `.factory/` holds and that it isn't committed or synced.
- [ ] `guides/keep-station-data.mdx`: a station's own files live in `.factory/stations/<CODE>/`
      through `bin()`.
- [ ] `guides/redo-work.mdx`, `report-a-run.mdx`, `test-a-station.mdx` (`.factory/runs/`),
      `work-with-pdfs.mdx`, `quickstart.mdx`, `ai-agents.mdx`.
- [ ] Landing: `src/landing/v2/Page.jsx` and `landing-kit/example-line.js` show paths; change
      the strings only (a copy change through `landing-page-designer` if the layout must move).
- [ ] `docs/positioning/claims.md` and the open WIPs there that name the path (mechanical).
- [ ] Ship the site (`ship`) and check the changed pages in production.

### Phase 8: Contract and checkpoint ❌
- [ ] [ae-lp-factories.md](ae-lp-factories.md) gains this stage; after it runs: remove the move
      (decision 5) from the lib, the `temp/stations` fallback from al-control and
      control-room, and the `.orchestrator` rule from `common.prf`. Release all three.
- [ ] Grep the workspace for `temp/stations`, `temp/work_records`, `'temp', 'stations'`,
      `.orchestrator/factory.json`, `temp/<CODE>.json`: empty outside decision records,
      CHANGELOGs, `cli/al-factory`, and `scripts/migrate-conveyor.js` and
      `migrate-to-stations.js` (phase 3).
- [ ] Checkpoint (spine rule 5): every session restarted on the new version, one run of every
      live line end to end, control-room and al-control show the bins, the orchestrator's smoke
      check green.
- [ ] Decision record D9; delete this WIP.

## Related Files

- `src/factoryPaths.js` - the one place the runtime paths are built
- `src/definitions.js` - writes `factory.json`
- `src/utils/workpiece-station.js`, `src/seed.js`, `src/local-run.js`, `src/orchestrator.js` - build paths today
- `../../cli/al-control/src/probe.js`, `../../apps/control-room/src-tauri/` - read bins on a host
- `~/ec2code/alex/device-setup/unison/common.prf`, `what-to-sync.md` - what syncs
