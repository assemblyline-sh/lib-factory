# Simplify 9: The runtime gets a folder, `.factory/`

## Status: IN PROGRESS (~90%): live and pushed everywhere (2026-12-05); left: a day of runs (checkpoint), then the contract after the ae-lp factories, and D9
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

### Phase 2: Expand: the readers ✅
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
- [x] 0.52.1 published (Alex).
- [x] Pushed with tags `v0.52.0`, `v0.52.1` (lib-factory) and `v0.9.0` (al-control), with
      control-room, the orchestrator, skills, device-setup and every factory but tech, which
      has no remote ([factory-tech issue](../../../../factories/factory-tech/docs/issues/factory-tech-no-git-remote.md)).

### Phase 4: Sync rules ✅ (device-setup `fd85ab3`)
- [x] `unison/common.prf`: ignore `assemblyline/factories/[^/]+/\.factory` next to the
      `.orchestrator` rule (that one stays until phase 8).
- [x] `unison/what-to-sync.md`: the `.factory/` row, and factory-alex's paragraph in "running
      on both machines".
- [x] Installed on the Mac: `cp unison/common.prf ~/.unison/` (Unison reads the installed copy;
      the first sync after the repo change still copied three empty `.factory/stations/` trees
      to Linux, now removed). A sync afterwards left `.factory/` alone.
- Sync both factory folders on both machines right before each deploy in phase 5.

### Phase 5: Migrate every factory ✅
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

**Deployed (2026-12-05, 16:45–16:58):** every factory on 0.52.1 (`chore: lib-factory 0.52.1`
in each), synced, `npm install` and `pm2 restart` on its host, in the order tech, actual, srga,
vrudhijain, chisel, alex (alex-linux-pc), alex-mac (the Mac). Each start log shows the move:
whole folders, or merged station by station where station modules had made empty folders on
load (tech 5, vrudhijain 11, chisel 12, alex 33); no `Both temp…` warning anywhere, no
`temp/stations` or `temp/work_records` left or recreated. Station files checked in place:
chisel `gl-snapshot.json`, `fed.jsonl`; alex TC0 `run-registry.jsonl`, JB3 `task-registry.jsonl`;
vrudhijain BK-DI0 registry; srga 16 stations and 3,495 workpieces. al-control reads tech and
alex as before (tech 18 + 11 finished). Errors in the logs predate the restarts (vrudhijain and
chisel's Zoho 10-year range, known) or are the factory's usual ones (alex JB0c LinkedIn 429).
The configs were changed with the session stopped: alex TC0, TC2 `run_registry`; vrudhijain
BK-EM0, BK-EM1 `intake_registry` → `.factory/stations/…`. Every host's `.orchestrator/` deleted.
The sync then removed the other machine's copies of each factory's `temp/stations`.
factory-template runs nowhere; its `temp/stations` moves on its next start.

- [x] Code, tests, configs, scripts, `.gitignore`, `jsconfig.json`, `.env.example`: all 8.
- [x] Deploy and check, in order.
- [ ] One run of every live line end to end on the new layout (phase 8 checkpoint).

### Phase 6: Internal docs ✅
- [x] lib-factory: README, CLAUDE.md, `docs/architecture/` (`runtime-folder.md`), the stage 6
      WIP and `ae-lp-factories.md` (stage 9 added).
- [x] orchestrator (`6c590bfb`): glossary, `workpiece-bundle-locality.md`, `lines.js`
      comment, `StationHeader` story. (The `Lines` story had no path.)
- [x] al-control: `docs/architecture/` (README names no path). control-room: `CLAUDE.md`,
      `docs/architecture/`, `docs/wip/fork-and-reshape.md` (`15b00f3`).
- [x] Each factory: `CLAUDE.md`, `README.md`, `docs/lines/`, open WIPs and issues
      (mechanical), in its stage 9 commit.
- [x] skills (`0db2df2`): `migrate-worker-to-factory` copies a worker's `temp/stations` into the
      factory's `.factory/stations`, lands on `v0.52.1`; CHANGELOG.
- [x] Workspace `CLAUDE.md`: **Runtime folder** in the vocabulary.
- [x] docs-audit (the lib-factory-d8 session) told the stage 9 files are committed.

### Phase 7: Public docs (assemblyline.sh) ✅
- [x] `content/docs` (`7c8d600` on `origin`): concepts, quickstart, ai-agents, method/bins,
      method/line-head-registry, guides factory-repo (the `.factory/` tree, not committed or
      synced), keep-station-data, redo-work, report-a-run, test-a-station, work-with-pdfs.
- [x] Shipped: CI and Deploy Main green for `9909341`; production smoke OK on `/`,
      `/docs/method/bins`, `/docs/guides/factory-repo`, `/docs/quickstart` (iPhone 13 WebKit,
      desktop Chromium); each page shows `.factory/` and no `temp/stations`. The local build
      failure (`docAsMarkdown` not exported) was a stale `node_modules` and `.next`, not code.
- Moved to an issue: the landing page (`Page.jsx`, `example-line.js`) and claim 20 still show
  `temp/` paths: [assemblyline-sh-landing-shows-temp-paths.md](../../../../apps/assemblyline.sh/docs/issues/assemblyline-sh-landing-shows-temp-paths.md)
  (landing-page-designer, marketer).
- The orchestrator's doc commit shipped too: CI and Deploy Main green for `790f7b9`.

### Phase 8: Checkpoint, contract, D9 🔄
- [ ] **Checkpoint (spine rule 5):** one completed run of every live line on `.factory/`.
      Recounted 2026-12-06 10:30 IST, runs since the deploys (11:15Z): completed runs on actual
      TA, TU; alex EM, JB, JR, SI, TC (TC0's `run_registry` has 2026-12-06's line); chisel
      BK-BF, BK-DI; srga DP-CT, DP-HV, MI-CT, MI-HV; tech TD, TF; vrudhijain BK-DI, BK-EM,
      BK-LS; alex-mac VM, Y. No failure is caused by the move, and no factory recreated
      `temp/stations` or `temp/work_records` (factory-template's are from 2026-12-02: it runs
      nowhere). al-control 0.9.0 reads factory-alex's bins (the `al-control` on the Mac's PATH
      is 0.4.1: use the workspace's or update it). Failures, all from before stage 9 or
      outside it:
      - chisel BK-LS0, BK-OD0 and vrudhijain BK-OD0 (`0QycG1WjPpyt`, `0eUlwpxcOlxV`): Zoho's
        10-year range.
      - alex JB0c: LinkedIn's `http_429`. alex-mac VM0: Full Disk Access.
      - srga MI-CT1 `fa7GhxX7l0Cg` timed out: a network outage at 18:16Z (`fetch failed` on
        upload, report and poll); one workpiece waits in `MI-CT1/failed/`.
      - alex-mac AR0 `Z2E20WuzU1GD` timed out, CAR0 and M0 timed out pending (00:00Z cron): the
        Mac was in maintenance sleep; the claim arrived as it went back to sleep (05:35 IST).

      Still to see: alex-mac AR, CAR, M (next cron 00:00Z with the Mac awake, or run by hand;
      AR0 archives to B2), and alex BK-SR, whose head is run by hand only (cron off). The VMA
      lines belong to [ae-lp-factories.md](ae-lp-factories.md). Recount:
      `al-orc work-records list --line <L>` per line (the alex org's last 500 records cover
      only a few hours: the VMA crons run every minute).
- [x] al-control shows the bins (checked on tech and alex).
- [x] control-room shows the bins: the Mac ran 0.5.0 (every factory `0/0/0/0`); 0.6.0 built
      and installed in `/Applications` (2026-12-05) shows them (factory-alex 196 in input,
      232 failed, as al-control). 0.6.0 isn't released yet: control-room's
      `docs/wip/nextjs-security-upgrade.md`.
- [ ] Contract, after [ae-lp-factories.md](ae-lp-factories.md) runs (it has the stage 9 step):
      remove `moveOldRuntimeFolders` and its calls from the lib; the `temp/stations` and
      `.orchestrator/factory.json` fallbacks from al-control's probe and control-room
      (`stations_root()`, `strip_stations_prefix()`'s `temp/` branch, the saved-tab regex);
      the `.orchestrator` fallback in `check-intake.js`, `migrate-intake-registry.js` and the
      srga, chisel and vrudhijain tests; the `.orchestrator` rule in `common.prf` (and
      `~/.unison/`) and each factory's `.gitignore`. Release lib-factory, al-control (then
      control-room's pin).
- [ ] Grep the workspace for `temp/stations`, `temp/work_records`, `'temp', 'stations'`,
      `.orchestrator/factory.json`, `temp/<CODE>.json`: empty outside decision records,
      CHANGELOGs, `cli/al-factory`, and `scripts/migrate-conveyor.js` and
      `migrate-to-stations.js`.
- [ ] Decision record D9 (`docs/decisions/0009-…`); delete this WIP; the spine's stage 9 row ✅.

Issues opened by this stage (2026-12-05), not part of its work:
- [factory-tech has no git remote](../../../../factories/factory-tech/docs/issues/factory-tech-no-git-remote.md)
- srga, chisel, vrudhijain: a test reads the generated `factory.json`, so it fails off the host
  (`docs/issues/<factory>-config-test-needs-the-host.md` in each).
- alex-mac's whisper test fails for its own reason, already in
  `factory-alex-mac/docs/issues/factory-alex-mac-whisper-test-out-of-date.md`.

## Related Files

- `src/factoryPaths.js` - the one place the runtime paths are built
- `src/definitions.js` - writes `factory.json`
- `src/utils/workpiece-station.js`, `src/seed.js`, `src/local-run.js`, `src/orchestrator.js` - build paths today
- `../../cli/al-control/src/probe.js`, `../../apps/control-room/src-tauri/` - read bins on a host
- `~/ec2code/alex/device-setup/unison/common.prf`, `what-to-sync.md` - what syncs
