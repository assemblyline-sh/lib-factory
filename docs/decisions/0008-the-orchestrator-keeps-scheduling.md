# D8 — The Orchestrator keeps scheduling; the factory session doesn't schedule its own runs

- **Status:** Accepted — 2026-12-05 (recorded retroactively; not agreed 2026-12-02, settled
  2026-12-04)
- **Decider(s):** Alex
- **Reversibility:** Two-way door today; nothing was built. Stage 8 itself would have been
  close to one-way for the Orchestrator's role.
- **Scope:** who decides when a station runs (cron, watch, manual, API and webhook) and
  where a run is dispatched from
- **Builds on:** [D4](0004-a-station-is-one-handler.md), which made the work record the
  dispatch path; [D7](0007-the-orchestrator-owns-definitions.md), which made the Orchestrator
  the only definition
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 8

## Decision

1. **The Orchestrator schedules every run.** It fires cron (`checkScheduledStations`), takes
   "run now" from the UI and al-orc, and accepts API and webhook triggers. Every run is a work
   record the Orchestrator creates and a factory session claims on its poll.
2. **The factory session takes on no scheduling.** Its watchers find work and ask the
   Orchestrator for a run (`POST /stations/:id/run`); they don't start one themselves.
3. **The Orchestrator stays the system of record** for every run, and starts runs even while no
   session is live: they wait until one claims them.
4. **Stations stop blocking each other through process isolation**
   ([isolated-stations.md](../wip/isolated-stations.md)), not through a change of roles. That
   need is what brought stage 8 back up.

Stage 8 of the spine, "the factory session schedules its own runs", is closed.

## Why

- **Runs must stay triggerable from the Orchestrator by API and webhook** (Alex, 2026-12-02).
  Under stage 8 the Orchestrator couldn't start work on its own: every trigger would become a
  command queued for a live session.
- **One system of record** (Alex, 2026-12-04). With D7 the Orchestrator owns what a station
  is; keeping when it runs there too leaves one place to look for both.
- **The case for stage 8, at its strongest:** two schedulers (cron in the Orchestrator, watch
  in the session) and a round trip for work found on local disk: the watcher checks in-flight
  runs over HTTP, calls `/run`, and the same session picks the run up on its next poll. Removing
  that would delete the step queue's claim logic, `X-Exclude-Stations` and the HTTP in-flight
  check. Judged not worth giving up the two points above: the round trip costs seconds on lines
  that run for minutes, and no failure has come from it.
- **Central dispatch is what keeps these possible:** triggers accepted while no session is
  live, work that crosses locations, more than one session per location, and catch-up of
  missed cron runs. Stage 8 would have given each of them up.

## Honest costs

- **Two schedulers stay.** Cron lives in the Orchestrator, watch in the session, and a watch
  trigger still makes the `/run` round trip. Accepted.
- **Nothing runs while the Orchestrator is unreachable,** even work already in a bin. Accepted:
  a run without a work record has no record.
- **The dispatch machinery stays:** the work-record claim, `X-Exclude-Stations`,
  `hasInFlightRun`, `reapStuckStations`.
- **Not decided here:** the hybrid in
  [session-runtime-model.md](../wip/simplify/session-runtime-model.md), where conveyor stations
  pull work when free inside the session while line-heads, cron, API and webhook stay with the
  Orchestrator. It keeps every trigger in this decision, so it can be taken up on its own.

## Revisit when

- The `/run` round trip or the in-flight check shows up as a failure or a real delay on a line.
- A line needs to keep running through an Orchestrator outage.
- The hybrid is taken up and it moves conveyor stations' dispatch into the session.

## Review

## Related

- [session-runtime-model.md](../wip/simplify/session-runtime-model.md): the session's loops,
  what blocks what, and the options considered
- The stage 8 WIP, deleted with this record: `docs/wip/simplify/8-session-owns-scheduling.md`
  in git history
