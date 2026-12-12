# D9 — Stations declare their outputs; a factory session won't start when they disagree

- **Status:** Accepted — 2026-12-12 (lib-factory 0.57.0; the Orchestrator's `stations.outputs`
  and its check on save; al-orc `--output`)
- **Decider(s):** Alex
- **Scope:** what a station writes, and how that's kept true
- **Builds on:** [D3](0003-conveyor-as-station-field.md) (`conveyor.from`, what a station
  reads), [D5](0005-the-lib-runs-the-workpiece-loop.md) (`sub_bin`),
  [D7](0007-the-orchestrator-owns-definitions.md) (the Orchestrator owns definitions)

## Decision

1. **A station lists every bin it writes** in its definition in the Orchestrator, `outputs`:
   `[{ bin: "output/parked", type: "end", description: "…" }]`. `bin` is `output` or
   `output/<sub_bin>`, never both on one station. `type` is `conveyor` (a station takes from
   it) or `end` (work finishes there). `description` is required: what the bin holds.
   `null` means not declared yet.
2. **The type is stored, and checked.** `checkOutputs` (exported as
   `@assemblyline/lib-factory/check-outputs`, no runtime imports) finds, at one location: a
   `conveyor` bin no station takes from, an `end` bin a station takes from, a station taking
   from a bin its writer doesn't list, and a malformed list.
3. **The pre-start check:** `startFactory` runs it on the definitions it reads at start and
   exits 1 on any problem, before its first poll.
4. **The Orchestrator runs the same function when a station is saved.** It refuses a save that
   adds a malformed list or an undeclared read; it warns, without refusing, on an unread
   conveyor bin or a read end bin, because a new connection is made in two saves (declare the
   bin, then add the reader) and either order passes through one of those states.
5. **At run time,** a workpiece sent to a bin the station doesn't list fails into `failed/`
   with the reason. A station without `outputs` writes anywhere, as before.

## Why

- The line page couldn't draw end bins: the Orchestrator only knew bins some `conveyor.from`
  names (Orchestrator D5, honest costs). A bin listed with a line on what it holds also answers
  "what was this bin for?".
- Storing the type rather than computing it puts the intent in the definition; the check makes
  drift visible instead of silent.

## Honest costs

- Every station that writes sub-bins (21 handlers across five factories) needs its list
  entered once. A list kept in code (BK-DI1's per document type) is repeated by hand.
- A wrong list fails real workpieces until it's fixed. They can be put back from `failed/`.
- A factory won't start while its definitions disagree: a bad edit made with the warning
  ignored stops the next restart.

## Revisit when

- A station's bins are computed in code often enough that declaring them by hand keeps drifting.
