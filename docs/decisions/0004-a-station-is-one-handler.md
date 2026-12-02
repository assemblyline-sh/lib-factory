# D4 — A station is one handler with one config; the work record is the queue entry

- **Status:** Accepted — 2026-12-03 (lib-factory 0.41.0 adds `defineStation`, 0.42.0 removes
  steps, 0.43.0 reports by work record; al-orc 0.7–0.9, al-control 0.6.1, the orchestrator,
  every factory)
- **Scope:** how a station's code is defined and found, its config, what a run stores, how a
  factory session claims and reports runs, and the word "step" everywhere
- **Related:** [the simplification spine](../wip/simplify/spine.md), stage 4;
  [D3](0003-conveyor-as-station-field.md), which left every station with one real step;
  [handler-resolution.md](../architecture/handler-resolution.md),
  [task-structure.md](../architecture/task-structure.md),
  [polling-loop.md](../architecture/polling-loop.md)

## Decision

- **"Step" leaves the vocabulary:** the code, the API, the CLIs, the docs, the method and
  the workspace CLAUDE.md. Ordinary English ("next steps") stays.
- **A station has one handler:** `src/stations/<CODE>__<name>/station.js`, default-exporting
  `defineStation({ code, configSchema, execute })`. `discoverStations()` keys handlers by
  `code`, not the folder name; the session refuses to start when a folder's code and its
  handler's `code` differ, or two handlers share a code. Other files in the folder are not
  discovered. A handler two stations share lives in `src/shared/`.
- **A station has one config:** a flat object in its station file (`config`), validated and
  defaulted by `configSchema`. A station file or API write with `steps` is refused, naming
  `config` and `scripts/migrate-to-stations.js`.
- **A run stores what it ran with and what it returned:** `config_snapshot` (the config with
  the run's `config_overrides`, frozen when queued) and `output` (whatever `execute`
  returned; there is no output schema). One report per run; documents carry no step.
- **The work record is the queue entry.** It carries `location`, `queued_at`, `claimed_at`,
  `retry_count` and `factory_session`. The poll claims the oldest queued, unclaimed run at its
  org and location (`FOR UPDATE SKIP LOCKED`); the task is
  `{ station: { code, config }, work_record: { id }, org_id }`. The session reports
  `complete` and `failed` by `work_record_id`. A retryable failure clears `claimed_at` and
  keeps its place, up to 3 retries. Events are `run.queued`, `run.claimed`, `run.retrying`.
  `core.step_queue` and `/api/v1/work-queue` are gone.
- **A station must be safe to rerun:** a retry or a redo runs `execute` again from the start.
- **Locally:** `npx factory stations list|run <CODE> [--set k=v] [--empty]`, which conveys
  the station's `conveyor.from` into its `input/` once, then runs the handler.

## Why

- **The step was an abstraction from the process era that no station needed.** After D3,
  every station but five had exactly one step; the five ran their parts in order on the same
  data and merged into one handler each, with the earlier parts as functions.
- **Two names for one thing.** The step slug repeated the station code
  (`EM1_01_classify_email` for EM1), so handlers, logs, exclusions and local runs keyed on a
  slug that told nothing the code didn't.
- **Every reader dug through an array of one.** `steps[0].config`, `step_outputs[slug]`,
  the step timeline, step editor and per-step tabs in the UI, and a step queue row per run
  beside the work record that already held the run.
- **One queue, one record.** A step-queue row duplicated the work record's status, error and
  timing. With the work record as the queue entry, the run's record is what was claimed, and
  a factory session's history is a query on work records.
- **The work record stays the dispatch path** whether or not stage 8 (sessions schedule their
  own runs) happens: runs must remain triggerable through the orchestrator by API and webhook.

## Consequences

- **Old work records were migrated:** a one-step record's `steps_snapshot` and
  `step_outputs` became its `config_snapshot` and `output`; a multi-step record keeps its
  outputs keyed by slug inside `output`. Old `run.step.*` events were renamed or removed.
  Old error text ("Step (X_01_…) failed: …") stays as written.
- **Expand, migrate, contract** across three deploys each time (steps: phases 3–5; queue:
  phase 6), with a transitional alias removed in the contract: no code supports both forms.
- **Breaking for anyone on lib-factory 0.40 or earlier:** run
  `scripts/migrate-to-stations.js` (lib repo, not in the package; `--dry-run` first) in the
  factory's root, then push its stations by code. The public skill
  `migrate-worker-to-factory` runs it. The script outlives its "one-off" note
  ([issue](../issues/lib-factory-migration-scripts-outlive-their-note.md)).
- **Every thrown error is retryable,** including an invalid config, which is retried three
  times before the run fails ([issue](../issues/lib-factory-invalid-config-retried.md)).
- **BK-OD0's merged handler (chisel, vrudhijain) hasn't completed a run yet:** its read part
  fails on Zoho's 10-year range limit, which predates this change (issues in both factories).
- **The site's home page still shows the step API** (issue in `apps/assemblyline.sh`); its
  docs describe stations.
