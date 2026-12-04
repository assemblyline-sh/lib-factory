# Simplify 8: The factory session schedules its own runs

## Status: NOT AGREED (2026-12-02): runs must stay triggerable from the orchestrator by API and webhook; on hold (2026-12-04): the orchestrator keeps scheduling and stays the system of record
## Priority: P3: one scheduler instead of two and no round trip, but today's works
## Bet: assembly-line-public

The factory session decides when its stations run. It runs cron and watch locally, starts the
run, and records it in the orchestrator. The orchestrator becomes the record of every run and
the remote control (run now, pause); it no longer dispatches. Part of [the spine](spine.md);
needs stages 4 and 7.

**On hold (Alex, 2026-12-04).** The orchestrator keeps scheduling, and the factory takes on no
scheduling work. The need that brought this back up, stations not blocking each other, is met
without changing roles by [isolated stations](../isolated-stations.md). The analysis of the
session's loops is in [session-runtime-model.md](session-runtime-model.md).

---

## Problem Statement

Two schedulers start runs today:

- **Cron** runs in the orchestrator (`jobs/checkScheduledStations.js`, every minute through
  pg-boss).
- **Watch** runs in the factory.

When the factory's bin-watcher sees work:
1. It asks the orchestrator over HTTP whether a run is in flight, which takes two
   `GET /api/v1/work-records` calls.
2. It calls `POST /stations/:id/run`.
3. The orchestrator creates a work record and a step-queue row.
4. The same factory picks the run up on its next poll and executes it.

So work found on local disk takes a trip through the orchestrator before it starts.

**The machinery this needs:**
- the step queue with SKIP LOCKED claiming;
- `executeStation` (and, before stage 4, step chaining);
- `X-Exclude-Steps`, to stop one station running twice in a session;
- the HTTP in-flight check, duplicating the scheduler's own;
- `reapStuckStations`, for runs claimed by a session that died.

## Proposed Solution

**The session:**
- Runs each station's `schedule` with a local cron and watches `from` bins and `watch` paths,
  as the watchers already do.
- Keeps the "one run per station at a time" guard in memory.
- At the start of a run, calls `POST /api/factory/runs` and gets a work record id. It attaches
  documents, reports and workpieces as today, then posts complete or failed.

**The orchestrator:**
- Keeps work records, reports, documents, workpieces, sessions and notifications.
- "Run now" and "pause" from the UI or al-orc become commands queued for the location's
  session, which reads them on its poll. The poll returns commands, not tasks.

**What gets removed:**
- the step queue, `checkScheduledStations`, `executeStation`, the claim logic;
- `next_run_at`, `X-Exclude-Steps`;
- `hasInFlightRun` and the `/run` round trip in `bin-watch-trigger.js`.

## Decisions to settle first

1. **When the orchestrator is unreachable.** Today nothing runs. Afterwards the session could
   run without a record. Options:
   - refuse to start a run without a work record id: same as today, simplest;
   - run and buffer the record.

   The first is the smaller change; the buffer solves a problem not yet seen.
2. **Runs missed while the session was down.** Today the orchestrator keeps queuing cron runs,
   which pile up and run on reconnect. Afterwards a missed cron tick is simply missed; the next
   one runs. Bins still hold the work, so conveyors lose nothing. Is that right for every
   line-head? It matters for daily ones.
3. **Timezones.** `schedule_timezone` moves into the definition; the session's cron honours it.
4. **Manual runs while the session is down** are queued and run on reconnect, or refused with
   a message saying the session is offline?

## Second-order impacts

- **A near one-way door for the orchestrator's role.** After this it can't start work on its
  own. Anything that relied on that (a remote trigger with no session, `al-orc stations run`
  from anywhere) goes through the command queue and needs a live session.
- **Session liveness becomes visible.** A dead session means no runs and no record of missed
  ones. The orchestrator should show "session offline since…" per location prominently, and
  `notifyStationWatchers` could alert on it.
- **Stuck runs.** A session that dies mid-run leaves a `running` work record; the reaper keys
  on session expiry instead of claim time.
- **Load.** Polls get lighter (commands only), and the watchers' HTTP in-flight checks go away.
- **Local runs** (`factory stations run`) can now record to the orchestrator when asked,
  instead of only running with `local-` ids.

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Settle the four decisions.

### Phase 2: Expand ❌
- [ ] orchestrator: `POST /api/factory/runs`, the command queue and poll response, the
      offline-session view, and a reaper keyed on the session. Keep the step queue working for
      factories on the old lib. Deploy.
- [ ] lib: local cron, local in-flight guard, run creation, command handling. Release.

### Phase 3: Migrate every factory ❌
- [ ] Bump the lib, restart, and watch a full day: every cron fires once, watch triggers start
      runs without the `/run` call, and "run now" and "pause" from the UI work.
- [ ] Factories: template, actual, alex, alex-mac, chisel, srga, tech, vrudhijain.

### Phase 4: Contract ❌
- [ ] orchestrator: delete the step queue, `checkScheduledStations`, `executeStation`,
      `runScheduledStation`, `next_run_at`, and the task half of `poll`.
- [ ] lib: delete `bin-watch-trigger.js`'s HTTP checks and the task execution path.

### Phase 5: Docs and tools ❌
- [ ] Site: `index`, `concepts`, `guides/run-a-factory-session`, `trigger-stations`,
      `debug-a-run`, `step-errors` (retries), `environment-and-secrets`.
- [ ] Orchestrator docs: `api/endpoints/factory/*` (poll, complete, failed, the new runs and
      commands), `work-records/create`, the API quick start, `objects/work-record`.
- [ ] lib `docs/architecture/` (`polling-loop`, `start-factory`, `graceful-shutdown`), README,
      CLAUDE.md; workspace CLAUDE.md (the orchestrator's definition in Vocabulary).
- [ ] al-orc README (`stations run`); skills.

### Phase 6: Release and checkpoint ❌
- [ ] A week of production with no missed or doubled cron runs; offline-session alerts work.
- [ ] Decision record; delete this WIP.

## Related Files

- lib: `src/factory.js`, `src/bin-watcher.js`, `src/intake-watcher.js`, `src/utils/bin-watch-trigger.js`
- orchestrator: `jobs/checkScheduledStations.js`, `jobs/executeStation.js`, `jobs/runScheduledStation.js`, `jobs/reapStuckStations.js`, `jobs/expireFactorySessions.js`, `api/factory/poll`, `api/v1/stations/[id]/run`, `StepQueue`
