# Simplify 7: Station definitions live in code

## Status: NOT STARTED
## Priority: P3: removes the second copy of every station and the pull/push that keeps them in step
## Bet: assembly-line-public

The station's file in the factory repo becomes its only definition: line, name, description,
`from`, trigger and config. The factory session registers its lines and stations with the
orchestrator when it starts. `.orchestrator/` and `al-orc stations|lines pull|push` go away.
Part of [the spine](spine.md); needs stage 4.

---

## Problem Statement

Each station is defined twice, in the orchestrator's database and in
`.orchestrator/stations/*.json`, and kept in step only by a manual `al-orc stations pull` or
`push`.

- **The two copies drift.** Runs execute from the database (`steps_snapshot`), but the lib's
  watcher reads `watch_enabled` and `from` from the local files.
- **Config is split.** It lives partly in JSON and partly as `.default()` in the schema. 103
  of 106 step entries repeat defaults their schema already has; EM1 sets `batch_size: 50`
  and `concurrency: 3`, which are its defaults.
- **The station file carries database state:** `id`, `created_at`, `next_run_at`,
  `archived_at`, `dependencies` by opaque id.
- **Three overlapping switches decide whether a station runs:** `is_enabled`,
  `schedule_enabled` and `watch_enabled`.
  - 6 line-heads have a cron but `schedule_enabled: false`.
  - 6 conveyors have neither switch on.
  - Some of these are deliberately manual; the fields don't say which.
- **Station and line settings are scattered.** `factory.json` (only used for UI links)
  exists in 5 of 8 factories, and lines are separate JSON files.
- **The entry point is copied.** `src/index.js` comes in 4 variants of the same boilerplate,
  and the temp pruner exists twice.

## Proposed Solution

```js
// src/stations/EM1__classify_email/station.js
export default defineStation({
  code: 'EM1', line: 'EM', name: 'Classify email',
  description: 'Route each email to transaction, financial_other or ignore.',
  from: 'EM0/output',
  config: { batch_size: 50, concurrency: 3, ignore_senders: [/* … */] },
  async each(wp, ctx) { /* … */ },
});
```

```js
// factory.config.js
export default {
  org: 'alex',
  orchestrator: 'https://orchestrator.assemblyline.sh',
  lines: { EM: { name: 'Email Transaction Capture', location: 'alex-linux-pc' } },
  temp_retention: { … },          // the pruner, moved into the lib
};
```

- **Triggers come from the definition:**
  - `from` means the station is watched;
  - `schedule: '0 * * * *'` means cron;
  - `watch: 'path'` means an intake-watched line-head;
  - none means manual.
- **Pause** is the one operational switch. It stays in the orchestrator UI and isn't part of
  the definition.
- **Config is the plain object** in the definition. The schema is optional, for validating
  `--set` and "run with overrides".
- **`factory start`** (a lib command) replaces `src/index.js`: it loads `factory.config.js`,
  discovers `src/stations/`, starts the session, the watchers and the pruner.
- **On start, the session registers** with `POST /api/factory/register`. It sends the
  factory's lines and stations; the orchestrator upserts them by `(org, code)` and archives
  the stations of that factory's lines that are missing.
- **The orchestrator's station pages become read-only**, apart from pause and run. The create
  and edit forms go.

## Decisions to settle first

1. **How al-control and control-room read definitions.** Today both read station JSON from
   disk, locally or over SSH, and can't import JS. Options:
   - `factory start` writes a generated `temp/definitions.json`;
   - they run `factory stations list --json` over SSH;
   - they ask the orchestrator.

   The generated file is closest to today.
2. **Which session registers what.** One repo can hold lines at several locations. Register
   every line in the repo from any session, or only the session's own location? Registering
   everything shows lines whose session is down, but two sessions with different code versions
   would fight over the same rows.
3. **Archiving.** Is a station missing from code archived automatically, or flagged for
   confirmation? A line archived by a mis-checked-out branch is recoverable (unarchive), so
   automatic is probably fine.
4. **Ids.** Station and line ids stay stable through the upsert by code. A renamed code is a
   new station; acceptable?

## Second-order impacts

- **No more editing config in the UI.** A config change becomes a commit and a restart (or
  `--set` for one run). That is the point, but it changes the habit.
- **Run-time overrides** (`al-orc stations run --key=value`) keep working against the
  registered schema.
- **A definition change reaches the orchestrator only on restart.** Make sure the deploy path
  (sync + `pm2 restart`) is the habit, or have the session re-register when files change.
- **Several readers move:**
  - al-orc loses `stations|lines pull|push|edit` and the create and delete commands;
  - al-control and control-room switch to decision 1's source;
  - the API's station write endpoints shrink to pause and run.
- **Tags and watchers** on stations are orchestrator-only data; they survive the upsert.

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Settle the four decisions.

### Phase 2: Expand ❌
- [ ] orchestrator:
  - [ ] the register endpoint and upsert-by-code;
  - [ ] triggers from the definition, and pause;
  - [ ] read-only station pages.
  - Deploy.
- [ ] lib:
  - [ ] `defineStation` with the full definition, `factory.config.js` and `factory start`;
  - [ ] registration;
  - [ ] the temp pruner;
  - [ ] the definitions output for decision 1.
  - Keep reading `.orchestrator/` for unmigrated factories. Release.
- [ ] al-control and control-room: read the new source, falling back to `.orchestrator/`.

### Phase 3: Migrate every factory ❌
- [ ] For each factory, a script folds each station JSON (minus database fields and
      defaults-equal config) into its `station.js`, the lines and `factory.json` into
      `factory.config.js`, and replaces `src/index.js` with `factory start`.
- [ ] Explicitly settle every station whose switches disagree (the 12 listed in the survey):
      schedule, watch, manual or paused.
- [ ] Restart and confirm the orchestrator shows the same lines, stations and schedules as
      before.
- [ ] Factories: template, actual, alex, alex-mac, chisel, srga, tech, vrudhijain,
      ather-warranty.

### Phase 4: Contract ❌
- [ ] Delete `.orchestrator/` from every factory.
- [ ] lib: delete `orchestrator-files.js` and `watched-stations.js`'s file reading.
- [ ] orchestrator: drop the station create, edit and write API; drop `schedule_enabled`,
      `watch_enabled` and `is_enabled` in favour of the definition and pause.
- [ ] al-orc: remove the pull, push, edit, create and delete commands.
- [ ] al-control and control-room: drop the `.orchestrator/` fallback.

### Phase 5: Docs and tools ❌
- [ ] Site: `concepts`, `quickstart`, `guides/factory-repo`, `trigger-stations`,
      `connect-stations`, `run-a-factory-session`, `ai-agents`; method pages that show station
      JSON (`bins`, `pull-dont-push`, `cut-lines`, `splitting-work`).
- [ ] Orchestrator docs: `objects/station`, the station endpoints, the API quick start.
- [ ] al-orc and al-control READMEs; control-room README; lib README and CLAUDE.md; workspace
      CLAUDE.md; factory-template and every factory's CLAUDE.md.
- [ ] skills: `migrate-worker-to-factory` (`SKILL.md`, `cutover`).
- [ ] Grep `.orchestrator/`, `stations pull`, `stations push`, `watch_enabled`, `schedule_enabled`: no stale hits.

### Phase 6: Release and checkpoint ❌
- [ ] Every session registers; the orchestrator matches the code; editing a station in code
      and restarting shows the change; housekeeping and `al-control lines show` agree.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/utils/orchestrator-files.js`, `src/utils/watched-stations.js`, `src/factory.js`, `src/cli/`
- factories: `.orchestrator/`, `src/index.js`, `src/utils/temp-pruner.js` (alex, alex-mac)
- orchestrator: station API and pages, `Stations.model.js`, `Lines.model.js`
- al-orc: `src/cli/utils/station-files.js` and the stations and lines commands
- al-control: `src/probe.js`; control-room: `src/lib/tauri-api.js`
