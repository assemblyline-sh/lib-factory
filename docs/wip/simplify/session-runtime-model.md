# The session's runtime model: loops, blocking and isolation

## Status: EVALUATION: one decision taken (2026-12-04), the rest open
## Priority: P3: no failure seen yet; a CPU-heavy station would stall every station in its session
## Bet: assembly-line-public

How a factory session decides when work starts, what waits on what, and what one heavy station
does to the others. Written to think through stage 8 (who
schedules; decided against, [D8](../../decisions/0008-the-orchestrator-keeps-scheduling.md)), a station that pulls work when it is free, and CPU isolation, which may be one
design. Read from the code on 2026-12-04 (lib 0.48.0).

**Decided (Alex, 2026-12-04):**
- The orchestrator stays the system of record and keeps scheduling; the factory takes on no
  scheduling. Stage 8 is decided against: [D8](../../decisions/0008-the-orchestrator-keeps-scheduling.md).
- Stations stop blocking each other through opt-in process isolation, with no change to roles:
  [isolated-stations.md](../isolated-stations.md). Isolation by default may follow, with
  evidence.
- Pull when free and the hybrid below stay open for later.

---

## Problem Statement

Three questions came up together:

1. **Who decides when a run starts?** Stage 8 moves this from the orchestrator to the session.
   It is not agreed: runs must stay triggerable from the orchestrator by API and webhook.
2. **Is a station free to take the next work as soon as it can?** In a real factory, a free
   station takes the next workpiece. Here, a station runs in batches, and a new run waits for
   a watcher tick, a round trip through the orchestrator, and a poll.
3. **Does one heavy station block the others?** Yes, when it uses the CPU: the session is one
   Node process with one event loop.

## The loops today

### In the factory session (one Node process)

| Loop | Interval | What it does |
|---|---|---|
| Poll loop (`src/factory.js`, `startFactory`) | 2 s (`POLL_INTERVAL_MS`) | Asks the orchestrator for one task and starts it without waiting. The poll is also the session's heartbeat. |
| Conveyor (`src/conveyor.js`, `startConveyor`) | 2 s | Moves workpieces from each station's `conveyor.from` bins into its `input/`. Started by `startBinWatcher`, but its own timer. |
| Bin watcher (`src/bin-watcher.js`) | 10 s | For each `watch_enabled` station with work in `input/`: two HTTP in-flight checks, then `POST /stations/:id/run`. |
| Intake watcher (`src/intake-watcher.js`) | 10 s | The same for `watch_enabled` line-heads, against their `watch_path`. |
| Inside a run: `eachWorkpiece` (`src/each-workpiece.js`) | per run | Takes up to `batch_size` workpieces from `input/` and runs `concurrency` of them at once. |

### In the orchestrator (pg-boss on Postgres)

| Loop or queue | Interval |
|---|---|
| `checkScheduledStations`: cron for stations | every minute |
| `expireFactorySessions` | every minute |
| `reapStuckStations` | every 5 min |
| Job queues: `runScheduledStation`, `executeStation`, `completeRun`, `notifyStationWatchers` | on demand |
| Pending work records, claimed by `poll` | on each poll |

### On disk

Each station's `input/` is a queue. The conveyor fills it whether or not the station is busy.

## What waits on what

- **A station waits on itself.** One run per station at a time, enforced three times:
  - the poll sends running station codes as `X-Exclude-Stations`;
  - the watchers' HTTP in-flight check (`hasInFlightRun`) skips a station with a pending or running work record;
  - the orchestrator's cron has its own overlap guard.
- **Stations don't wait on each other.** Runs of different stations go side by side.
- **Starting runs is serialised:** at most one new run per poll, so one every 2 s.
- **A watch trigger waits for a round trip:** watcher tick (up to 10 s), then `/run`, then
  the next poll (up to 2 s). A workpiece can sit about 12 s before its run starts.
- **A batch ends together.** A workpiece that arrives mid-run waits for the whole batch to
  finish. With `concurrency: 3`, two slots sit idle while the slowest workpiece finishes.

Four loops decide when work starts: the poll, two watchers and the orchestrator's cron. They
run in two processes, and the in-flight check is written three times.

## One thread: what a heavy station does

Every loop above and every station's handler run on one event loop. Stations only run "side
by side" because each gives way when it awaits I/O: an HTTP or AI call, a file read, a child
process.

**A station that uses the CPU** (parsing a big PDF or spreadsheet in JavaScript, a tight loop)
**blocks the whole session while it computes:**

- other stations' runs pause at their next callback;
- the poll loop stops: no new runs start, and no heartbeat reaches the orchestrator;
- the conveyor and both watchers stop.

If the block lasts long enough, the session can expire (the code mentions a 5-minute expiry;
`expireFactorySessions` runs every minute). What happens to the in-flight run then is not
traced yet.

**What doesn't block:** work that leaves the process, such as API and AI calls, or a spawned
tool (ffmpeg, a Python script). Most stations today are like this, which is probably why it
hasn't bitten.

**Two smaller points:**
- The lib's synchronous file calls (`cpSync`, `readdirSync`, `renameSync`) block briefly.
  That only matters for very large workpieces or bins.
- A crash in any station takes down the whole process, and every station with it.

## Options to think through

### Isolation (smallest first)

1. **Convention:** a CPU-heavy station does its heavy work in a child process. No lib change.
2. **The lib isolates on request:** a station opts in (say `isolate: true`), and the lib runs
   its handler in a `worker_thread` or child process. The event loop stays free, and a crash
   stays contained.
3. **A process per station** (or group) under pm2. Full isolation, but it conflicts with one
   session per org and location as that rule stands.

### Pull when free

Each station gets N slots (its `concurrency`). A slot loop takes the next workpiece from
`input/` as soon as a slot is free.

**It would replace:**
- the bin watcher and its HTTP in-flight checks;
- the `/run` round trip;
- batch edges, and the slots that sit idle at them.

**It raises: what is a run?** Today one work record covers one batch. With no batches, a
record could be per workpiece, or a station's "shift" (session start to stop) with workpieces
as the unit of record. `ctx.seed` and `eachWorkpiece` already report per workpiece.

If the slot loop runs in a worker or child process, it fixes isolation at the same time.

### A hybrid: conveyor stations pull, the orchestrator dispatches the rest

- **Conveyor stations** (`conveyor.from`) pull when free, owned by the session. This is
  pure local flow; the orchestrator adds a round trip and nothing else.
- **Line-heads, cron, API and webhook triggers** stay dispatched by the orchestrator. This keeps
  runs triggerable from the orchestrator, the reason stage 8 was decided against.

The orchestrator stays the orchestrator for everything that starts from outside the session.

### What would make central dispatch necessary

If any of these is in Assembly Line's future, the orchestrator must keep dispatching:

1. Triggers accepted while no session is live, and kept until one can run them.
2. Work that crosses locations: a workpiece finished in one location starts a station in another.
3. More than one session per location, or a choice of which session takes a run.
4. Guaranteed catch-up of missed cron runs, enforced centrally.

## Open questions

- [ ] What happens today to an in-flight run when its session expires mid-run (reaper,
      re-queue, a second run)? Trace `expireFactorySessions` and `reapStuckStations`.
- [ ] Which stations in the 8 factories do CPU work in-process? Any that run for minutes?
- [ ] Is a work record per batch, per workpiece or per shift the right unit for the record?
- [ ] Does the hybrid cover every trigger the factories use today?
- [ ] Is the slot loop the same change as the hybrid for conveyor stations, or a stage of its own?

## Related Files

- `src/factory.js`: the poll loop, `X-Exclude-Stations`, `running_tasks`
- `src/bin-watcher.js`, `src/intake-watcher.js`: the watch loops
- `src/conveyor.js`: the conveyor loop
- `src/utils/bin-watch-trigger.js`: `hasInFlightRun`, `triggerStationRun`
- `src/each-workpiece.js`: `batch_size`, `concurrency`, the pool
- orchestrator `src/utils/queue/startJobRunner.js`: the pg-boss schedules
- orchestrator `src/jobs/`: `checkScheduledStations`, `executeStation`, `runScheduledStation`,
  `reapStuckStations`, `expireFactorySessions`
- [decision D8](../../decisions/0008-the-orchestrator-keeps-scheduling.md), [decision D7](../../decisions/0007-the-orchestrator-owns-definitions.md), [spine.md](spine.md)
