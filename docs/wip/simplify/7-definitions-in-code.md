# Simplify 7: One source of truth for station definitions

## Status: EVALUATION: whether code or the orchestrator owns definitions is not decided
## Priority: P3: removes the second copy of every station and the pull/push that keeps them in step
## Bet: assembly-line-public

Every station and line is defined twice today: in the orchestrator's database and in the factory
repo's `.orchestrator/` files. The two copies are kept in step only by a manual `al-orc pull`
or `push`. Each copy is read at runtime for different fields. This stage keeps one copy. It is
either the station's code (option A) or the orchestrator (option B); see
[The choice](#the-choice). Either way, `al-orc stations|lines pull|push` goes away. Part of
[the spine](spine.md); needs stage 4, and starts after stage 6's checkpoint (spine rule 1).

---

## How we got here

1. **January 2026: the orchestrator was a "process engine"** (engine.fobrix.com, built from
   txn.fobrix.com). An Item (invoice, PO, statement) had Processes applied to it through
   `applies_to`. A process was a JSON array of reusable step types such as `http_request`,
   built and configured in the web UI (`processes/create`). There was no code per process, so
   config *was* the program, and the database had to own it.
2. **Days later (22 Jan), custom workers:** steps like `alex/fetch_data` ran in a customer's
   repo. From then on, part of every definition lived in code, while the database kept the
   steps list and config.
3. **The generic model faded:** Items and `applies_to` went (June), processes became stations
   (June), scenarios (stage 2), and the steps array (stage 4). Each moved more of the definition
   into code, but the database row stayed the master.
4. **July 2026: `fob-orc stations pull/push`** (al-orc `c1108d0`) wrote
   `.orchestrator/stations/*.json` to get definitions into git, editable by hand and by agents.
   It bridged two masters rather than choosing one.
5. **September 2026: lines became a table** (orchestrator decision D3) with
   `.orchestrator/lines/*.json`, a second synced file type, which D3 lists as a cost.

The original reason for the database owning config (no code per process) stopped being true at
stage 4, when every station got one handler file.

## How it works today

Neither copy is the source of truth for every field. Which copy counts depends on the field:

| Field | Read from | By |
|---|---|---|
| A dispatched run's config | database, frozen into the work record's `config_snapshot` | `executeStation.js` |
| Cron: `schedule_cron`, `schedule_enabled` | database | the orchestrator's scheduler job |
| A line's `location`: which stations this session serves | `.orchestrator/lines/*.json` | `watched-stations.js` |
| The conveyor: `conveyor.from`, `is_enabled`, `archived_at` | `.orchestrator/stations/*.json` | `resolveConveyorStations` |
| Watch: `watch_enabled`, a line-head's `config.watch_path` | station files | `resolveWatchedStations`, `resolveIntakeWatchedStations` |
| The station id the watchers trigger by | station files | the bin and intake watchers |
| Config for a local `factory stations run` | station files | `src/cli/run-station.js` |
| Lines and stations shown | station and line files | al-control `probe.js`, control-room (same probe) |
| Display order within a line | `dependencies` (database) | orchestrator line view |

The session reads the files once, at start.

## Problem Statement

- **An edit in the UI only partly takes effect** until someone pulls and restarts:
  - Disable a station: the orchestrator stops dispatching it, but the conveyor keeps filling its
    `input/`.
  - Change `from`, or turn watching on or off: the session keeps the old behaviour.
  - Change a line-head's `watch_path`: runs get the new path, while the watcher watches the old one.
  - Change a line's location: the old location's session keeps watching its stations.
  - This has happened: on 2026-09-04 a location mismatch left eight factory-alex stations
    invisible to the bin-watcher, with their queued runs unclaimable (orchestrator D3).
- **The station file carries database state:** `id`, `created_at`, `next_run_at`, `archived_at`,
  and `dependencies`. In 34 of 107 station files, `dependencies` holds raw database ids, not
  codes (EM1 lists `6VlLAOtS4MZy`, which is EM0).
- **`dependencies` repeats `from`.** It is informational (D3: no execution path reads it); it only
  orders stations in the line view. `conveyor.from` states the same link by code.
- **Config is split** between the definition and `.default()` in the station's schema: EM1 sets
  `batch_size: 50` and `concurrency: 3`, which are its schema defaults.
- **Three overlapping switches decide whether a station runs:** `is_enabled`,
  `schedule_enabled` and `watch_enabled`. Among enabled, unarchived stations:
  - 6 line-heads have a cron but neither `schedule_enabled` nor `watch_enabled`: alex AV0,
    BK-SR0, SV0; chisel BK-BR0; srga EX0; template EX0.
  - 4 conveyors have neither switch on: alex AV1, SV1, SV2, SV3.
  - Some are deliberately manual; the fields don't say which.
- **The entry point is copied.** `src/index.js` comes in 4 variants across 8 factories, and the
  temp pruner (`src/utils/temp-pruner.js`, `TEMP_TTL_*` env vars) is copied in alex and alex-mac.

## The choice

Both options remove the second copy, so both fix the drift. They differ in who owns a definition.

### Option A: code owns the definition

The station's `station.js` holds everything; the orchestrator mirrors it read-only.

```js
// src/stations/EM1__classify_email/station.js
export default defineStation({
  code: 'EM1',
  description: 'Route each email to transaction, financial_other or ignore.',
  from: 'EM0/output',
  config: { batch_size: 50, concurrency: 3, ignore_senders: [/* … */] },
  async execute(config, ctx) { /* ctx.eachWorkpiece(…) */ },
});
```

- **On start, the session registers** its lines and stations (`POST /api/factory/register`).
  The orchestrator upserts them by `(org, code)`, keeps existing ids, archives what's missing,
  and returns a code → id map for the watchers.
- **The orchestrator UI keeps** pause and run now (with one-run overrides). The create and edit
  forms go.
- **A config or cron change** is a commit, a sync and a restart.
- **Gains:**
  - a handler change and the `from` or config change it needs land in one commit;
  - git history, review and revert on definitions;
  - agents edit a file, not an API;
  - copying a line (template, chisel/vrudhijain/srga) copies its definition;
  - `factory stations run` needs nothing but the repo;
  - "the repo is the factory" fits a developer-facing public product.
- **Costs:** no edits from the UI or a phone; a schedule change reaches the orchestrator's
  scheduler only when the session restarts and re-registers.
- **Every factory is migrated:** each station JSON folds into its `station.js`.

### Option B: the orchestrator owns the definition

The database holds description, `from`, triggers, location and config values. `station.js` keeps
the handler and its config schema.

- **On start, the session pulls** its lines and stations from the orchestrator and writes them to
  `.orchestrator/` as a **generated cache**. The cache is gitignored, nobody edits it, and the
  session overwrites it on every start.
- **The session re-pulls when the definitions change:** the poll it already makes carries a
  definitions version. Without this, an edit in the UI still waits for a restart.
- **The cache earns its keep:**
  - the session starts from the last copy if the orchestrator is unreachable;
  - al-control and control-room keep reading files, locally or over SSH;
  - local `factory stations run` reads it.
- **Edits happen** in the UI or through al-orc's API commands. `al-orc push` and committed
  `.orchestrator/` files go.
- **Gains:**
  - change a setting from anywhere without a deploy;
  - someone who never opens the repo can tune a station;
  - no migration of station files into code, and the UI keeps its forms.
- **Costs:**
  - a handler change and the config it needs arrive separately (deploy, then edit), with a window
    where they disagree;
  - no git trail for definitions unless the orchestrator keeps its own history;
  - a copied line arrives without its definition.

### Rejected: split by kind of setting

Structure (line, `from`, trigger type) in code, and tuning (cron, config values) in the UI. "What
does EM1 run with?" would again mean checking two places, which is what this stage removes.

### How the choice affects stage 8

| | A: code owns | B: the orchestrator owns |
|---|---|---|
| [Stage 8](8-session-owns-scheduling.md) (the session runs cron) | possible and cheap: the session already holds the schedule | pointless: the owner and the scheduler are both the orchestrator |
| A change reaches the session | at restart, which a code change needs anyway | through the poll's definitions version |
| A change reaches the orchestrator | at registration, on restart | immediately |

Stage 8 is not agreed because runs must stay triggerable from the orchestrator by API and webhook.
Neither option affects that.

## Either way

- **Ids stay internal.** No definition or cache file is hand-edited with an id. Work records,
  tags, watchers and the step queue keep their foreign keys to `stations.id`; the lines and
  stations tables stay.
- **Links are by code:** a station to its line by line code, a station to its upstream by
  `from: 'EM0/output'`. `dependencies` goes. The line view derives order from `from`, which
  unblocks the parked line-visualisation WIP.
- **One trigger model replaces three switches:**
  - `from` means watched;
  - `schedule` means cron (with its timezone);
  - `watch` (a path) means an intake-watched line-head;
  - none means manual;
  - **pause** is the one operational switch, kept in the orchestrator in both options.
  - The 10 stations above are settled one by one: schedule, watch, manual or paused.
- **Config defaults live in one place.** Either drop `.default()` and keep values in the
  definition, or keep the schema defaults and store only what differs. Option A can also drop
  most schemas: `--set batch_size=20` can be coerced by the type of the value in `config`.
- **The line can be derived from the code.** All 107 station codes are their line's code plus
  digits (`BK-SR1` → `BK-SR`), so `line` need not be stored per station.
- **`factory start`** (a lib command) replaces the 4 `src/index.js` variants and starts the
  session, the watchers and the temp pruner, which moves into the lib.

## Ids and renames

- **Name or description:** edit the definition (A: code and restart; B: the UI).
- **Station code (EM1 → EM2):** bins are named by code, so a code rename already means moving
  folders and every downstream `from`. It is rare and heavy either way.
  - In A, an upsert by code sees a new station and archives EM1, so the history splits. If a
    rename ever happens, a one-off `al-orc stations rename EM1 EM2` changes `short_code` on the
    row before the restart, and the id and history survive. Not built until needed.
  - In B, the rename is an edit of `short_code` on the existing row, as today.
- **The id itself:** nothing to rename once no file shows it.

## Factory-wide settings: `.orchestrator/factory.json`

`factory.config.js` appeared first in this WIP; it has no history of its own. Its predecessor
is `.orchestrator/factory.json`:

- **Origin (October 2026):** fob-watch built orchestrator links from a factory's `.env`, and its
  `read_worker_env` sent the whole `.env`, secrets included, to the webview. fob-factory's probe
  started returning a committed `.orchestrator/worker.json` (`orchestrator_url`, `org`;
  fob-factory `90a8509`), so the desktop app read nothing from `.env`. The fork renamed it
  `factory.json`.
- **Today:** 5 of 8 factories have one (not the template). Only al-control's probe and
  control-room read it, for links to work records, lines and stations. The session does not: it
  uses `ORCHESTRATOR_URL` from `.env`, and the org comes from the API key.
- **Why it isn't an env var:** it is a non-secret setting, shared by every host of the factory,
  and read by tools that must not read `.env`. Committed, non-secret, factory-wide settings are a
  real category, distinct from per-host and secret settings (`.env`).
- **Open:** what else belongs in that category, and in which file. Candidates:
  - the lines (A);
  - temp retention, today `TEMP_TTL_*` env vars in two factories;
  - `orchestrator_url` and `org`, now duplicated between `factory.json` and `.env` in each factory.

  Option B can keep `factory.json` as it is, since lines then live in the orchestrator.

## Decisions

0. **Option A or B.** Everything below depends on it.
1. **How al-control and control-room read definitions.**
   - In B, they read the cache; nothing changes for them.
   - In A, the options are: `factory start` writes a generated `temp/definitions.json` (closest
     to today); they run `factory stations list --json` over SSH; or they ask the orchestrator.
2. **Which session registers or pulls what.** Scoping by `(org, location)` matches D1 (one
   session per org and location): a session handles only the lines at its location, so two
   sessions never write the same rows. A line whose session is down isn't refreshed, but it
   can't run anyway. Moving a line between locations then means restarting both sessions, and the
   upsert must unarchive a line that comes back.
3. **(A) Archiving:** is a station missing from code archived automatically? It can be
   unarchived, so automatic is probably fine.
4. **(A) Where lines and factory-wide settings live:** one file (`factory.config.js`, a name
   that clashes with the lib's no-config-object rule if it holds env settings) or one file per
   line. See [Factory-wide settings](#factory-wide-settings-orchestratorfactoryjson).
5. **Which of the 10 stations whose switches disagree** are manual and which are paused.

## Second-order impacts

- **A:** config is no longer edited in the UI. A config change becomes a commit and a restart,
  or `--set` for one run, which changes the habit. Make sync + `pm2 restart` the deploy path, or
  have the session re-register when files change.
- **B:** the orchestrator needs a definitions version on the poll. Without history for edits,
  "who changed EM1's config, and when" has no answer.
- **Both:**
  - run-time overrides (`al-orc stations run --key=value`, `config_overrides`) keep working;
  - al-orc loses `stations|lines pull|push`;
  - tags and watchers stay orchestrator-only data.
- **A only:** al-orc also loses `edit`, create and delete, and the API's station write endpoints
  shrink to pause and run.

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Decision 0: option A or B. Record why the other was not chosen.
- [ ] Settle decisions 1–5 for that option.
- [ ] Rewrite the phases below for it. A sketch of each:
  - **A:**
    - Expand: the register endpoint and upsert by code, triggers from the definition, pause,
      read-only station pages; the full `defineStation`, `factory start`, registration, the
      pruner, the definitions output for decision 1.
    - Migrate: fold each station JSON (minus database fields and default-equal config) into its
      `station.js`.
    - Contract: delete `.orchestrator/`, `orchestrator-files.js`, the station write API, and the
      pull, push and edit commands.
  - **B:**
    - Expand: a definitions endpoint and version, the session pulls into a gitignored cache and
      re-pulls on change, triggers and pause in the orchestrator, `factory start` and the pruner.
    - Migrate: untrack `.orchestrator/` in every factory, and settle the 10 stations.
    - Contract: remove pull and push from al-orc, drop `dependencies` and the three switches.

### Phase 2: Expand ❌
### Phase 3: Migrate every factory ❌
- [ ] Factories: template, actual, alex, alex-mac, chisel, srga, tech, vrudhijain.
- [ ] Restart and confirm the orchestrator shows the same lines, stations and schedules as before.

### Phase 4: Contract ❌

### Phase 5: Docs and tools ❌
- [ ] Site: `concepts`, `quickstart`, `guides/factory-repo`, `trigger-stations`,
      `connect-stations`, `run-a-factory-session`, `ai-agents`; method pages that show station
      JSON (`bins`, `pull-dont-push`, `cut-lines`, `splitting-work`).
- [ ] Orchestrator docs: `objects/station`, the station endpoints, the API quick start.
- [ ] al-orc and al-control READMEs; control-room README; lib README and CLAUDE.md; workspace
      CLAUDE.md; factory-template and every factory's CLAUDE.md.
- [ ] skills: `migrate-worker-to-factory` (`SKILL.md`, `cutover`).
- [ ] Grep `stations pull`, `stations push`, `watch_enabled`, `schedule_enabled`,
      `dependencies` (and `.orchestrator/` in A): no stale hits.

### Phase 6: Release and checkpoint ❌
- [ ] Every session registers or pulls; the orchestrator and the sessions agree; a definition
      change shows up where the chosen option says; housekeeping and `al-control lines show`
      agree.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/utils/orchestrator-files.js`, `src/utils/watched-stations.js`, `src/cli/run-station.js`,
  `src/factory.js`, `src/bin-watcher.js`, `src/intake-watcher.js`
- factories: `.orchestrator/` (`stations/`, `lines/`, `factory.json`), `src/index.js`,
  `src/utils/temp-pruner.js` (alex, alex-mac)
- orchestrator: `src/jobs/executeStation.js` (`config_snapshot`), the station API and pages,
  `Stations.model.js`, `Lines.model.js`, `src/app/orgs/[o_id]/lines/_metrics.js` (order from
  `dependencies`), `docs/decisions/0003-lines-are-a-core-object.md`
- al-orc: `src/cli/utils/station-files.js`, `src/cli/stations/{pull,push}.js`, the lines commands
- al-control: `src/probe.js`; control-room: `src-tauri/resources/probe.js`, `src/lib/tauri-api.js`
