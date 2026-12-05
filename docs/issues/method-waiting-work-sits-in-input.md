# Issue: Waiting Work Sits in `input/`, Where It Looks Like a Stalled Line

## Status: OPEN
## Priority: P2: a modelling question in the method; `eachWorkpiece`'s `wait` return is built on today's answer and may have to change with it
## Bet: assembly-line-public
## App: the method (`apps/assemblyline.sh/content/docs/method/waiting.mdx`, `bins.mdx`) and lib-factory (`src/each-workpiece.js`)

## Summary

A workpiece that can't go on until something outside the line happens stays in its
station's `input/` and is checked again next run. The method says so on purpose
([Waiting gets its own station](https://assemblyline.sh/docs/method/waiting)). But a full
`input/` reads as "this station hasn't got to these", so a line that is only waiting looks
broken. The bins have no place that says "waiting on something outside", and
`ctx.eachWorkpiece` now gives that state a name, `return { wait }`, without the model
deciding where it lives.

## What We Hit

Moving the last 8 stations to `ctx.eachWorkpiece` (simplify stage 5, 2026-12-03). Five
leave workpieces in `input/` on purpose, for different reasons:

| Station | Waits for | Kind |
|---|---|---|
| factory-alex `JB5__await_decision` | Alex to move the posting's Todoist task to a section (often days) | A person, on another platform |
| factory-tech `TD2__file_issue` | Tomorrow: at most `max_issues_per_day` issues are filed | A cap |
| factory-chisel `BK-BF1__import_feed` | The previous statement of the account to be imported | Another workpiece, in order |
| factory-vrudhijain `BK-EM1__reply_with_results` | Every document of the mail to settle further down the line | Other workpieces, downstream |
| `BK-LS1`, `BK-BF1` with `dry_run` | Nothing: a dry run must move nothing | Not a wait at all |

JB5 has around 200 workpieces in `input/` at a time (`batch_size: 200`), almost all waiting
on Alex, and runs on a cron with `auto_drain_enabled` off, because a waiting workpiece keeps
`input/` non-empty and the bin watcher would rerun it every 10 seconds.

## Why It Matters

- **A line that waits looks broken.** Counts in control-room, al-control and the
  orchestrator show a backlog at JB5 when nothing is behind.
- **The cases differ, and one answer may not fit them all.** A person acting on another
  platform, a daily cap, an ordering dependency and a dry run are different things that
  today share one mechanism.
- **Where a human acts is part of the model.** When the person acts in the line itself, a
  sub-bin in `output/` is the natural place: approving is moving a workpiece from one
  sub-bin to another, and the line goes on. When the action happens elsewhere (Todoist, an
  email reply) and the line is blocked on it, there is no bin that says so.
- **The lib API follows the model.** `return { wait }` leaves the workpiece in `input/`.
  If the model moves waiting work to a bin of its own, that return and the stations that use
  it change.

## Workaround

`ctx.eachWorkpiece` accepts `return { wait: '<reason>' }` (lib-factory 0.45): the `doing/`
copy is discarded, the workpiece stays in `input/` untouched, it isn't reported to the run,
and the run's results count it as waiting. JB5, TD2, BK-BF1, BK-EM1 and the dry runs use it.

## Proposal

Think the model through before changing it. Questions to settle:

- **Where does waiting work sit?** Options: the waiting station's `input/` (today); a
  sub-bin of `input/` (`input/waiting/`); a bin of its own (`waiting/`) beside the five; a
  sub-bin of `output/` (fits a person acting inside the line).
- **Do the kinds split?** Waiting on a person, a cap, another workpiece, and a dry run may
  want different answers; a dry run probably shouldn't be a wait at all.
- **What do the tools show?** A waiting count apart from the backlog, and how long each has
  waited (the `conveyed` line in `log.jsonl` already has when it arrived).
- **Triggers:** whether a waiting bin lets waiting stations turn `auto_drain_enabled` on again.

Then a decision record, the method pages (`waiting`, `bins`, the `hold-work` guide), and
`eachWorkpiece`'s `wait` changed to match.
