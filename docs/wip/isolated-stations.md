# Isolated stations: a station's run in its own process

## Status: IN PROGRESS (~80%)
## Priority: P3: one station's CPU work or crash can stall or kill every station in its session; nothing has failed from it yet
## Bet: assembly-line-public

A station that sets `isolate: true` in `defineStation` has each run executed in a forked child
process. The session's main process stays free to poll, keep the heartbeat, run the conveyor
and watchers, and serve other stations. It's opt-in. Making it the default is a later decision,
once some stations have run with it. Not part of [the simplify spine](simplify/spine.md); the
analysis behind it is in [session-runtime-model.md](simplify/session-runtime-model.md).

---

## Problem Statement

A factory session is one Node process with one event loop. Every station's handler runs on it,
alongside the poll loop, the conveyor and both watchers. Stations only run side by side because
each gives way when it awaits I/O. So:

- **CPU work blocks the whole session.** Examples: parsing a large file in JavaScript, or a
  synchronous child process such as `execFileSync('gh', …)` in `factory-alex-mac`.
  - Other stations pause.
  - Polling stops, so no new runs start and no heartbeat is sent.
  - The conveyor and the watchers stop.
  - A long enough block lets the session expire.
- **A crash in one station ends the process,** and every station with it.

The key need: stations don't block other stations.

## Scope

**In:**
- `isolate: true` on `defineStation` (default false).
- The session forks a child for each run of an isolated station. The child loads the station
  from its file, runs the same handler, and sends the output or error back.
- The main process reports complete or failed as today.
- The session id is passed to the child, so attach calls still carry `X-Factory-Session`.

**Out, and why:**
- **Who schedules runs.** The orchestrator keeps scheduling, queuing and the record (Alex,
  2026-12-04). Stage 8 stays as written, not agreed.
- **Where definitions live.** Stage 7 is undecided, and this doesn't touch `.orchestrator/`
  files or `al-orc pull`/`push`. `isolate` lives in `station.js` next to `configSchema` and
  `execute`: it says how the handler runs, so it stays with the code under either option of
  stage 7.
- **The poll, watchers, conveyor and in-flight guards.** Unchanged.
- **The orchestrator.** No change.
- **Local runs** (`factory stations run`). They stay in-process.
- **Isolation by default.** Later, with evidence from opted-in stations.
- **Turning it on in a factory.** A separate step, after the release, with Alex's go-ahead.

## Proposed Solution

- **`defineStation`** keeps `isolate` on the definition.
- **`discoverStations`** records the station file's absolute path, so a child can import it.
- **The session's `executeTask`:**
  - an isolated station → fork a runner script (`src/run-isolated.js`, say) and send it the
    task, the station file and the session id;
  - otherwise → run the handler in-process, as today.
- **The runner** imports the station, sets the session id, builds the handler with
  `createStationHandler`, runs it, and posts `{ output }` or `{ error }` to the parent.
- **The parent:**
  - a child that exits without a message (crash, out of memory, `process.exit`) → a
    retryable failure, with the exit code or signal;
  - on shutdown, in-flight children are killed with the session, as in-flight runs die today.
- **Logs:** the child's stdout and stderr are inherited, so they land in the same pm2 log.

## Implications (confirmed 2026-12-04)

- **Cost per isolated run:** Node starts and imports the station's dependencies, roughly
  100–300 ms and 40–80 MB per running run.
- **Caches in factory code reset each run**, such as `sharedZohoClient` in chisel. Zoho's
  token is already cached on disk across processes. Two runs starting at the same moment could
  each refresh once.
- **Workpieces in one run share that run's process.** A heavy workpiece slows the others in
  its batch, but not other stations.
- **Start rate:** the session still starts at most one run per poll (2 s).

## Implementation Phases

### Phase 1: Lib ✅
- [x] `defineStation`: accept `isolate`; JSDoc on `StationDefinition`.
- [x] `discoverStations`: keep the absolute file path.
- [x] The runner script (`src/isolated-run-child.js`), and the fork path in `executeTask`.
- [x] The session id reaches the child's attach calls.
- [x] Tests (`test/factory.test.js`; the CPU test fails with `isolate` off):
  - an isolated station that hogs the CPU doesn't delay another station's run;
  - a crash in an isolated run is reported as a retryable failure;
  - attach calls from the child carry the session id;
  - a station without `isolate` runs in-process as before.

### Phase 2: Docs and release ✅ (0.49.0)
- [x] README (defining a station), CLAUDE.md (package structure), `docs/architecture/` where it
      describes executing a task.
- [x] CHANGELOG (Unreleased).
- [x] Release 0.49.0, tag, push, `npm publish`; `/bump-dependents`: every factory on 0.49.0
      (2026-12-04). No restart needed until a station sets `isolate`.

### Phase 3: First station 🔄
- [x] BL1 in `factory-alex-mac` (calls `gh` with `execFileSync` for each item) sets
      `isolate: true`; the Mac session restarted on 0.49.0 (2026-12-04).
- [ ] Watch its first runs: BL1 follows BL0's daily cron (00:30 UTC), when BL0's output reaches
      BL1's `input/`. Look for `--- wr:<id> start (isolated)` in `pm2 logs factory-alex-mac`,
      a completed work record, and the other stations' runs carrying on meanwhile.
- [ ] Note the cost per run actually seen, and whether to make isolation the default.

## Related Files

- `src/define-station.js`: `defineStation`, `createStationHandler`
- `src/discover-stations.js`: `discoverStations`
- `src/factory.js`: `executeTask`, `getSessionId`, the poll loop
- `src/orchestrator.js`: `getBaseHeaders` reads the session id
- [simplify/session-runtime-model.md](simplify/session-runtime-model.md): loops, blocking and the options considered
- [decision D8](../decisions/0008-the-orchestrator-keeps-scheduling.md): the orchestrator keeps scheduling; the change of roles this avoids
