# Simplify 7: The orchestrator owns station and line definitions

## Status: IN PROGRESS: phases 1–8 done; the checkpoint waits on the al-orc and al-control publishes and the restart-warning test (2026-12-05)
## Priority: P3: removes the second copy of every station and the pull/push that keeps them in step
## Bet: assembly-line-public

Every station and line is defined twice today: in the orchestrator's database and in the
factory repo's committed `.orchestrator/` files, kept in step by `al-orc pull` and `push`.
After this stage the orchestrator is the only definition, like any other system of record:
- **You change it** through its UI or `al-orc` commands.
- **The factory session reads it** from the orchestrator when it starts.
- **`.orchestrator/` becomes a generated runtime folder,** like `.next`: not committed, not
  synced.

`push` and `pull` go away. Part of [the spine](spine.md); needs stage 4.

---

## How we got here

1. **January 2026: the orchestrator was a "process engine"** (engine.fobrix.com, built from
   txn.fobrix.com). A process was a JSON array of reusable step types configured in the web
   UI, so the database owned the definition.
2. **22 Jan: custom workers.** Steps such as `alex/fetch_data` ran in a customer's repo, so part
   of every definition lived in code from then on.
3. **The generic model faded:** Items and `applies_to` (June), processes renamed stations
   (June), scenarios (stage 2), the steps array (stage 4). The database row stayed the master
   throughout.
4. **July 2026: `fob-orc stations pull/push`** (al-orc `c1108d0`) put definitions into git as
   `.orchestrator/stations/*.json`, editable by hand and by agents. It bridged two masters
   without choosing one.
5. **September 2026: lines became a table** (orchestrator D3), adding `.orchestrator/lines/`.
6. **October 2026: `.orchestrator/worker.json`, later `factory.json`** (`orchestrator_url`,
   `org`; fob-factory `90a8509`). Committed so the desktop app could link to the orchestrator
   without reading `.env`, which holds secrets. The session never read it.

## How it works today

Which copy counts depends on the field:

| Field | Read from | By |
|---|---|---|
| A dispatched run's config | database, frozen into the work record's `config_snapshot` | `executeStation.js` |
| Cron: `schedule_cron`, `schedule_enabled`, `is_enabled` | database | the orchestrator's scheduler |
| A line's `location`: which stations this session serves | `.orchestrator/lines/*.json` | `watched-stations.js` |
| The conveyor: `conveyor.from`, `is_enabled`, `archived_at` | `.orchestrator/stations/*.json` | `resolveConveyorStations` |
| Watching: `watch_enabled`, a line-head's `config.watch_path` | station files | `resolveWatchedStations`, `resolveIntakeWatchedStations` |
| The station id the watchers trigger by | station files | the bin and intake watchers |
| Config for a local `factory stations run` | station files | `src/cli/run-station.js` |
| Lines and stations shown; orchestrator links | station, line and `factory.json` files | al-control `probe.js`, control-room (the same probe) |
| Order within a line | `dependencies` | the orchestrator's line view, the probe's line graph |

The session reads the files once, at start.

## Problem Statement

- **An edit in the orchestrator only partly takes effect** until someone pulls and restarts:
  - Turn a station off: dispatch stops, but the conveyor keeps filling its `input/`.
  - Change `from` or `watch_enabled`: the session keeps the old behaviour.
  - Change a line-head's `watch_path`: runs use the new path, while the watcher checks the old one.
  - Change a line's location: the old location's session keeps watching its stations.
  - This has happened: on 2026-09-04 a location mismatch left eight factory-alex stations
    invisible to the bin-watcher, with their queued runs unclaimable (orchestrator D3).
- **Push and pull don't reconcile anything.**
  - `push` overwrites the orchestrator, including changes made in the UI since the last pull.
  - `pull` overwrites local edits.
  - There's nothing to compare against: the tables have no `updated_at`.
- **The files carry database state:** `id`, `created_at`, `next_run_at`, `archived_at`.
- **`dependencies` is broken and redundant.** In 34 of 107 station files it holds raw
  database ids (EM1 lists `6VlLAOtS4MZy`, which is EM0). No execution path reads it (D3), and
  `conveyor.from` holds the same link by code.
- **`watch_enabled` is unclear.** One flag covers two different watchers (conveyor stations
  and line-head inboxes), and its name doesn't say that it starts runs rather than deliveries.
- **`factory.json` repeats `.env`:** `orchestrator_url` and `org` are kept in both, in 5 of 8
  factories.

## The design

### 1. The orchestrator is the only definition

- **Written by:** the orchestrator's UI (its create and edit forms stay) and `al-orc` commands.
  Each write changes one object directly, and a later write replaces an earlier one field by
  field. No local copy exists to conflict with it, so no revisions, history or conflict checks
  are needed.
- **Read by:**
  - the orchestrator itself (dispatch, cron);
  - the factory session, once, at start;
  - al-control and control-room, through the session's generated file (section 4).
- **Stays in code,** because it describes the handler, not the definition:
  - the handler, `configSchema`, `isolate`;
  - `enabled` in `defineStation`, which decides whether the handler is discovered.

### 2. al-orc commands

`edit` takes options only, never a whole definition from a file: that would be push under
another name. Files are accepted only by `create` and `import`, which create things once.

**Stations**

| Command | Change |
|---|---|
| `list`, `show` | keep; `show EM1 --json` is how to read a definition |
| `run` | keep, with one-run `--set` overrides |
| `create` | **new:** `al-orc stations create EM5 --line EM --name "…" --from EM4/output --config '{…}'` |
| `edit` | **extended** from code and tags to every definition field (below) |
| `archive` / `unarchive`, `delete` | keep |
| `pull`, `push` | **removed** |

```
al-orc stations edit EM1 --set batch_size=20              # one top-level config key, value read as JSON
al-orc stations edit EM1 --set ignore_senders='["a.com","b.com"]'
al-orc stations edit EM1 --unset model
al-orc stations edit EM1 --config '{…}'                   # replace the whole config
al-orc stations edit EM1 --from EM0/output
al-orc stations edit EM1 --schedule "0 * * * *" --timezone Asia/Kolkata
al-orc stations edit EM1 --enabled false | --schedule-enabled false | --auto-drain-enabled true
al-orc stations edit EM1 --name "Classify email" --description "…"
al-orc stations edit EM1 --short-code EM2 --add-tag email
```

`--set` sets top-level keys only. A nested value is passed as JSON.

**Lines:** `list` and `show` stay. **New:** `create` (`al-orc lines create EM --name "…"
--location alex-linux-pc`), `edit` (`--name`, `--description`, `--location`), and `archive` /
`unarchive` if the API lacks them. `pull` and `push` are removed.

**Copying a line:** replaces "copy the JSON files and push".

```
al-orc lines export BK-SR > bk-sr.json          # the line and its stations, without ids
al-orc lines import bk-sr.json --profile chisel # create them in another org
al-orc lines import bk-sr.json --as BK-SR2      # or a copy under a new code
```

The export file is something you create once, like a database dump. Nobody keeps it or edits it
as the definition. factory-template ships its example line as one, imported once when a factory
is set up.

### 3. The factory session reads definitions at start

- **Two calls to existing endpoints,** no new endpoint:
  1. `GET /api/v1/lines?location=<FACTORY_LOCATION>`;
  2. `GET /api/v1/stations?limit=500`, kept to those lines, following pages if needed.
- **It also reads** `GET /api/v1/me` for the org, used in the generated file.
- **From these it builds** the conveyor list, the conveyor-station watch list and the line-head
  watch list. The station ids come from the response.
- **If the orchestrator is unreachable,** it retries and logs. Nothing can run without the
  orchestrator anyway: runs are dispatched and triggered through it.
- **A location with no lines** logs a warning and carries on, instead of failing at boot.
- **A station without a handler** in `src/stations/` is logged
  (`EM5 is defined but has no handler`) and skipped.
- **No live reload.** Definitions are read once.
  - **Changes the orchestrator acts on take effect at once:** config (from the next run), cron,
    `schedule_enabled`, `is_enabled` for runs.
  - **Changes the session acts on wait for a restart** (section 6).
- **A station turned off (accepted):** runs stop at once, but the conveyor keeps delivering into
  its `input/` until the next restart. The workpieces wait there and are run when the station is
  back on.
- **Local `factory stations run EM1`** fetches the station from the orchestrator (the factory's
  `.env` has the key), so it gets the same config a dispatched run would.

### 4. `.orchestrator/` is generated, like `.next`

```
.orchestrator/factory.json      written by the session at every start
{
  "location": "alex-linux-pc",
  "fetched_at": "2026-12-04T10:00:00Z",
  "orchestrator_url": "https://orchestrator.assemblyline.sh",
  "org": { "id": "…", "name": "alex" },
  "lines": [...],
  "stations": [...]
}
```

- **Gitignored and left out of Unison sync.** Add `ignore = Path */.orchestrator` (or
  equivalent) to `common.prf`, as for `.next`. Each machine keeps its own runtime file.
- **One file per machine is enough.** A machine runs one session per repo folder.
  - al-control and control-room run the probe on the factory's host over SSH, so they read the
    file of the machine where the session runs.
  - Sessions at other locations are on other machines, each with its own file.
- **The committed `factory.json` goes.** `orchestrator_url` comes from `ORCHESTRATOR_URL` and the
  org from `/api/v1/me`. Only those two leave `.env`, never a key or secret, which keeps the
  promise `factory.json` was made for.
- **The probe reads `.orchestrator/factory.json`.** If there isn't one yet (the session has
  never started), it shows no lines and says "start the factory session".
- **`pull` is removed:** `al-orc stations show/list --json` covers reading.

### 5. Three switches, one renamed

| Switch | Acted on by | Meaning |
|---|---|---|
| `is_enabled` | orchestrator | the station on or off; off means nothing runs, not even by hand |
| `schedule_enabled` | orchestrator | cron on or off, keeping its expression |
| `auto_drain_enabled` (was `watch_enabled`) | factory session | run automatically whenever work is waiting: in `input/` for a station with `from`, in the inbox (`config.watch_path`) for a line-head |

- **What each combination means:**
  - **Enabled with cron and auto-drain both off:** run by hand only, a legitimate setting.
  - **Both cron and auto-drain on:** auto-drain does the work, cron is a fallback.
- **Delivery is not a switch.** The conveyor delivers into `input/` for every enabled,
  unarchived station with a `from`. Auto-drain decides only whether arrival starts a run.
- **`watch_path` stays in `config`.** The handler drains it and the watcher checks it; both read
  the same value.
- **One flag for both watchers,** not two: a station is either a conveyor station or a line-head,
  so the flag always has exactly one meaning, with no combination that doesn't apply.

### 6. Changes that need a session restart warn

When saved in the UI or with `al-orc`, these warn that the session at the line's location
must restart:

| Change | Why it needs a restart |
|---|---|
| A station's `from` | the conveyor list is built at start |
| `auto_drain_enabled` | the watch lists are built at start |
| `watch_path` in a line-head's config | runs use the new path, but the watcher checks the old one |
| A line's location | which lines a session serves is decided at start |
| Creating, archiving or unarchiving a station | the lists are built at start |
| A station's code | the session finds bins by code; the bin folders also need renaming by hand |

```
$ al-orc stations edit EM1 --from EM0/out2
Updated EM1.
⚠ Restart the factory session at alex-linux-pc for this to take effect (from).
```

- **`is_enabled` gets a softer note:** "Runs stop now. Workpieces keep arriving in `input/` until
  the factory session restarts."
- **No warning for:** config (other than `watch_path`), cron, `schedule_enabled`, name,
  description, tags.

### 7. `dependencies` is removed

The orchestrator's line view (`lines/_metrics.js`) and the probe's line graph order stations by
`conveyor.from` (EM1 takes from `EM0/output`, so EM0 comes first). Then the column is dropped
and al-orc stops showing it.

## Rejected

- **Code owns the definition** (everything in `station.js`, registered at start). It would give
  atomic code-and-config commits and git review, but no edits from the UI. Alex wants the
  orchestrator to have the final say.
- **Git-style sync** (keep push, add revisions, reject a stale push, refuse to overwrite local
  edits). It solves reconciliation, which pull-only removes the need for.
- **The session pulls into committed files.** It would overwrite unpushed edits, clash with
  Unison, and leave unintended diffs.
- **Splitting by kind of setting** (structure in code, tuning in the UI): two places to check
  again.
- **Live reload** (refetch every 60 s, `definitions_version`, `updated_at`). The fields the
  session acts on change rarely; a restart with a warning is enough.
- **A dedicated `/factory/definitions` endpoint:** stay with atomic endpoints.
- **Two watch flags** (`conveyor_trigger_enabled`, `inbox_trigger_enabled`): on every station
  one would not apply.

## Open

- **Config defaults:** a value can sit both in the definition and in the schema's `.default()`
  (EM1's `batch_size: 50`, `concurrency: 3`). Decide whether the definition stores only values
  that differ from the defaults.
- **Code and definition getting out of step:** a new config key needs the code deployed (with a
  default) before the value is set. A definition without a handler is logged at start; a run
  without a handler fails with "Unknown station". Decide whether `create` and `edit` should
  check config against the schema.
- **`factory start`** (one lib command instead of 4 `src/index.js` variants) and the temp pruner
  moving into the lib: in this stage or separate.
- **Stage 8:** with the orchestrator as the owner of definitions, the session running cron no
  longer has a reason; stage 8 is already on hold.

## Second-order impacts

- **Agents** change stations through `al-orc` commands, not by editing files. A batch change is
  a short script against the CLI.
- **A definition change that the session acts on** is an edit plus a restart. The warning says
  so.
- **factory-template, the `migrate-worker-to-factory` skill and the docs** stop teaching "edit
  the JSON and push".
- **Tags, watchers and the work-record history** are untouched: they were always
  orchestrator-only.

## Implementation Phases

Each phase is safe to stop after.

### Phase 1: Orchestrator ✅
- [x] Rename `watch_enabled` to `auto_drain_enabled` (column renamed); the API accepts and
      returns both names until phase 7.
- [x] The restart warnings (section 6): `warnings` in the API response and from the UI's save
      actions; an amber banner on the page a save opens (`RestartWarnings`). A station moved to
      another line (`line`) warns too.
- [x] The line view, the station graph and the station page order by `conveyor.from`, not
      `dependencies` (`src/utils/conveyorUpstream.js`).
- [x] Line archive and unarchive in the API (create and edit existed). Archiving refuses while
      a station on the line is not archived.
- [x] Deploy.

### Phase 2: al-orc ✅ (0.10.0)
- [x] `stations create`, the extended `stations edit`, `lines create|edit|archive|unarchive`,
      `lines export|import`; print the restart warnings. `stations show` prints From, Enabled,
      Schedule and Auto-drain instead of Dependencies.
- [x] `pull` and `push` stay until phase 7.
- [x] Release.

### Phase 3: Settle the drift ✅ (nothing to fix: see [Drift found](#drift-found))
Today the files are what runs for the fields the session acts on. After the switch, the
orchestrator's values are what runs, so differences must be settled first. For each factory:
- [x] **Compare:** a one-off script lists every field where a station or line file differs from
      the orchestrator.
- [x] **Record:** the differences go in [Drift found](#drift-found) below, with the value to keep
      for each.
- [x] **Fix:** set the agreed values with `al-orc stations|lines edit`; the script then reports
      no differences.
- [x] Review the 10 stations that run only by hand (6 line-heads with cron off: alex AV0, BK-SR0,
      SV0; chisel BK-BR0; srga EX0; template EX0. 4 conveyors with neither switch: alex AV1, SV1,
      SV2, SV3): intended, or forgotten?
- [x] Factories: template, actual, alex, alex-mac, chisel, srga, tech, vrudhijain.

### Phase 4: lib ✅ (0.50.0)
- [x] The session reads definitions at start (section 3, `src/definitions.js`) and writes
      `.orchestrator/factory.json`. The read is in `startBinWatcher`; a defined station with
      no handler folder in `src/stations/` is logged there.
- [x] It reads `auto_drain_enabled`, falling back to `watch_enabled`.
- [x] Local `factory stations run` fetches the station.
- [x] `orchestrator-files.js` removed already (nothing read it after this phase);
      `scripts/check-intake.js` reads the generated file.
- [x] Release; `/bump-dependents`.

### Phase 5: al-control and control-room ✅ (al-control 0.7.0)
- [x] The probe reads `.orchestrator/factory.json`, falling back to the old files until phase 7.
      `defs` and `lines` return `source` (`session`, `files`, `none`); `factory.org` is the
      org id, so control-room's links work unchanged.
- [x] Line graph order from `conveyor.from`.
- [x] Release al-control; control-room copies the probe.

### Phase 6: Switch each factory over ✅
- [x] Unison ignores `assemblyline/factories/*/.orchestrator` (device-setup f3cc6f8). Scoped to
      the factories: the FinOpsBricks workers still commit their `.orchestrator/`.
- [x] Every factory on lib-factory 0.50.0, `.orchestrator/` untracked, gitignored and deleted on
      both machines. Sessions restarted: tech, alex, actual, chisel, srga, vrudhijain on
      alex-linux-pc; alex-mac on alexs-mbp-16. Each logged `Definitions: N line(s)` and wrote
      `.orchestrator/factory.json`; al-control lists the lines from it. Every factory's tests
      pass (alex-mac: one whisper test was already failing, unrelated).
- [x] Code that read a station file now reads the station from the generated file: the BK-DI5
      test (chisel, vrudhijain), chisel's `scripts/bkdi4-redo/lib.js`, srga's DP-CT5 test and
      `scripts/backfill-vendor-ids.js`.
- [x] factory-template: the example line is `example-line.json`, a `lines export` file; the
      quickstart runs `al-orc lines import example-line.json`.

### Phase 7: Remove the old forms ✅
- [x] Orchestrator (0098d16c, deployed): the `dependencies` column is dropped (migration
      2026-12-07); the API returns neither `watch_enabled` nor `dependencies` and refuses a
      write that sends either with a 400 naming the replacement; the forms lose the
      dependency picker, and the station view's card is "Takes from".
- [x] al-orc 0.11.0: `stations|lines pull|push`, `station-files.js` and `line-files.js` removed.
- [x] lib 0.51.0: `watch_enabled` no longer read (`orchestrator-files.js` already went in
      0.50.0). 0.51.1 fixes `factory stations run --help`. `scripts/migrate-conveyor.js` and
      `migrate-to-stations.js` stay: the Ather laptop factories still need them
      ([ae-lp-factories.md](ae-lp-factories.md)).
- [x] al-control 0.8.0: the probe reads only the generated `factory.json`; control-room has the
      copy and its Rust fixtures write `factory.json` (45 tests pass).
- [x] lib 0.51.2 published (2026-12-05); every factory bumped to it and its session restarted
      (phase 9).
- [ ] npm publish al-orc 0.11.0 and al-control 0.8.0 (needs Alex's OTP): npm still has 0.10.0
      and 0.7.0.

### Phase 8: Docs and skills ✅
- [x] Site (`apps/assemblyline.sh` 4b36855d): concepts, quickstart, index, ai-agents, the
      guides (factory-repo retitled "Lay out a factory repo and define its lines",
      trigger-stations, connect-stations, hold-work, test-a-station, write-a-station,
      debug-a-run, environment-and-secrets, run-a-factory-session, handle-failures),
      `method/cut-lines`; `docs/positioning/claims.md`.
- [x] Orchestrator: `content/docs` (station object, create, update, list, get, archive, API
      quick start), the architecture notes (the push-chain walkthrough removed; glossary
      "Definition"), the empty lines page.
- [x] READMEs, CLAUDE.md files and comments: lib, al-orc, al-control, control-room,
      factory-template and every factory.
- [x] skills: `migrate-worker-to-factory` builds al-orc import and edit commands from the
      worker's files (`scripts/build-definitions.sh`) and lands on lib-factory 0.51.2.
- [x] Grep across the workspace: the remaining hits are the API's refusal of the old fields,
      migrations, the migration scripts and skill that read old files as input, and history.

### Phase 9: Checkpoint 🔄
- [x] Every session starts from the orchestrator: all 7 on 0.51.2 (2026-12-05) logged
      `Definitions: N line(s)` and wrote `.orchestrator/factory.json` (actual 2/4, alex 9/33,
      chisel 5/12, srga 8/19, tech 2/6, vrudhijain 4/11 on alex-linux-pc; alex-mac 7/18 on
      alexs-mbp-16). Tests pass on alex-linux-pc (Node 22); alex-mac's whisper test still fails,
      unrelated. factory-tech has no git remote: its bump commit is local only.
- [ ] A change that needs a restart warns, and shows up after the restart. Not yet run: it means
      editing a live station (e.g. `stations edit AV0 --enabled false`, restart, check
      `factory.json`, revert); waits on Alex's go-ahead.
- [x] al-control shows the right lines: `lines list` matches each session's counts. srga isn't in
      al-control's host config (`~/.al/al-control/config.yml`). Control-room uses the same probe.
- [x] The orchestrator: CI and Deploy Main green (2026-12-04); `/api/v1/me`, `lines`,
      `stations`, `/`, `/login`, `/docs` answer 200.
- [x] One run end to end on 0.51.2: srga `wr:frqlPXSGFvvT` (MI-CT0), vrudhijain
      `wr:WtEGPP4YRnGy`; report and workpieces attached.
- [x] Decision record: [D7](../../decisions/0007-the-orchestrator-owns-definitions.md).
- [x] lib-factory 0.51.2 published; every factory bumped to 0.51.2 and restarted.
- [ ] Publish al-orc 0.11.0 and al-control 0.8.0; then delete this WIP and mark spine row 7
      done.

## Drift found

Compared 2026-12-04 with a one-off script: every station and line file against the
orchestrator, for the lines at the factory's own `FACTORY_LOCATION` (several factories share
the alex org). Config compared without key order. Rule agreed with Alex: keep the file value for
the fields the session acts on (`from`, auto-drain, `watch_path`, location, enabled, archived),
the orchestrator's for the rest.

**Every field the session acts on matched**: no `from`, watch, `watch_path`, enabled or
archived value differed anywhere. Config differed only in key order. Nothing was changed in the
orchestrator.

| Factory | Station or line | Field | File | Orchestrator | Kept |
|---|---|---|---|---|---|
| actual (`alex-linux-pc-actual`) | lines BK-SR, CAR, M, VM, Y | location | stale copies (cloud-hetzner, alex-linux-pc, alex-mbp) | alex-linux-pc, alexs-mbp-16 | orchestrator: none is at this location in either, so the session served none of them |
| actual | line VM1 | exists | file only ("legacy, safe to archive") | deleted | orchestrator |
| alex (`alex-linux-pc`) | line BK-DI | exists | no file | alex-linux-pc, no stations | orchestrator: no stations, nothing runs |
| srga | line EX, stations EX0, EX1 | exists | files without an `id`: never created | none | orchestrator: they could never be triggered (a trigger needs the id); the handlers stay |
| alex-mac, chisel, tech, vrudhijain | — | — | no differences | | |
| template | — | — | not compared: no orchestrator; its files become an export (phase 6) | | |

**The 10 stations run only by hand** (alex AV0, BK-SR0, SV0, AV1, SV1, SV2, SV3; chisel
BK-BR0; srga EX0; template EX0): left as they are, intended (Alex, 2026-12-04).

## Related Files

- lib: `src/utils/orchestrator-files.js`, `src/utils/watched-stations.js`, `src/cli/run-station.js`,
  `src/bin-watcher.js`, `src/intake-watcher.js`, `src/conveyor.js`, `src/define-station.js`
- factories: `.orchestrator/` (`stations/`, `lines/`, `factory.json`), `.gitignore`
- orchestrator: `src/database/models/core/Stations.model.js`, `Lines.model.js`,
  `src/app/api/v1/stations/`, `src/app/api/v1/lines/`, `src/app/api/v1/me/`,
  `src/jobs/executeStation.js`, `src/app/orgs/[o_id]/lines/_metrics.js`,
  `docs/decisions/0003-lines-are-a-core-object.md`
- al-orc: `src/cli/stations/`, `src/cli/lines/`, `src/cli/utils/station-files.js`
- al-control: `src/probe.js`; control-room: `src-tauri/resources/probe.js`, `src/lib/tauri-api.js`
- Unison: `~/ec2code/alex/device-setup/unison/common.prf` (Mac)
