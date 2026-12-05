# Issues

Problems noticed in lib-factory, each as engineering-standards' `git-workflow/issue-files.md`
describes.

| Issue | Priority | Workaround |
|---|---|---|
| [Waiting work sits in `input/`, where it looks like a stalled line](method-waiting-work-sits-in-input.md) | P2 | `eachWorkpiece`'s `return { wait }` leaves it in `input/` |
| [An invalid config is retried three times](lib-factory-invalid-config-retried.md) | P3 | Fix the config after the first attempt |
| [`WorkpieceResult` fails a factory's typecheck](lib-factory-workpiece-result-fails-typecheck.md) | P3 | Ignore the two known errors |
| [The migration scripts say they'll be deleted, but the public skill depends on them](lib-factory-migration-scripts-outlive-their-note.md) | P3 | Run them from a clone |
| [A station disabled or archived after start keeps getting workpieces](lib-factory-closed-station-still-conveyed.md) | P3 | Restart the session after the change |
| [A local run of a line head seeds into the real line, unreported](lib-factory-local-run-seeds-for-real.md) | P3 | Run line heads locally on a copy, or against a test source |
| [A `StopError` in one seed doesn't stop the seeds queued behind it](lib-factory-stoperror-doesnt-stop-queued-seeds.md) | P4 | Await each seed before the next |
| [A seed cut off before its registry line is seeded again once the conveyor has moved it](lib-factory-seed-recovery-misses-conveyed-workpiece.md) | P4 | None needed so far |
| [A second workpiece report in one run replaces the first](lib-factory-workpieces-report-overwritten.md) | P4 | One report per run |
