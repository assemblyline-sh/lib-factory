# Issues

Problems noticed in lib-factory, each as engineering-standards' `git-workflow/issue-files.md`
describes.

| Issue | Priority | Workaround |
|---|---|---|
| [Waiting work sits in `input/`, where it looks like a stalled line](method-waiting-work-sits-in-input.md) | P2 | `eachWorkpiece`'s `return { wait }` leaves it in `input/` |
| [An invalid config is retried three times](lib-factory-invalid-config-retried.md) | P3 | Fix the config after the first attempt |
| [The migration scripts say they'll be deleted, but the public skill depends on them](lib-factory-migration-scripts-outlive-their-note.md) | P3 | Run them from a clone |
