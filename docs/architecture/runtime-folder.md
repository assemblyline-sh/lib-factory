# The Runtime Folder

Everything the factory session and its stations write at runtime lives in `.factory/` at the
factory root. A factory repo has two kinds of files: the ones you commit, and the ones the
runtime creates as it runs. `.factory/` holds the second kind, and only those.

## Structure

```
.factory/
├── factory.json                 ← the definitions the session read at start (loadDefinitions)
├── stations/
│   └── {CODE}/
│       ├── input/ doing/ output/ done/ failed/   ← the bins
│       ├── intake-registry.jsonl                  ← ctx.seed (line heads)
│       ├── cursor.json                            ← ctx.cursor
│       └── …                                      ← any file the station keeps, via bin(CODE)
├── work_records/
│   └── {work_record_id}/
│       ├── Balance_Check.md     ← ctx.attachDocument (named by its title)
│       ├── workpieces.json      ← ctx.attachWorkpieces (or ctx.eachWorkpiece)
│       └── report.md            ← ctx.attachReport
└── runs/
    └── {CODE}.json              ← output of `factory stations run`
temp/                            ← the factory's own scratch; the lib never writes here
```

Paths are built in one file, `src/factoryPaths.js`. A factory's code uses the exported
`bin(CODE, …)`, never `'.factory'` by hand.

## Not committed, not synced

`.factory/` is gitignored. It isn't synced between machines either: the bins and work records
belong to the host that runs the factory. al-control and control-room read them there, over
SSH for a remote host.

It isn't disposable like a build folder: the bins hold the line's work in flight and the
intake registry keeps line heads from seeding an item twice. Only `factory.json` is rewritten
at every start.

## Moving from `temp/`

Before 0.52 the bins and work records were in `temp/stations/` and `temp/work_records/`, and
the definitions in `.orchestrator/factory.json`. When the lib is first imported, it renames
each old folder into `.factory/` if `.factory/` doesn't have it yet (`moveOldRuntimeFolders`).
That runs before the bin watcher or any station can create `.factory/stations/`, so the first
start on 0.52 finds every workpiece and registry where it left them.

## Cleanup

The lib never deletes these folders. The factory removes old work record folders and
completed workpieces with its own job (for example factory-alex's `temp-pruner.js`).

## Why local copies of attachments

- Enables debugging during development
- Allows inspection of generated documents
- Provides retry capability if upload fails

## Related Notes

- [attach-document.md](/docs/architecture/attach-document.md)
- [attach-report.md](/docs/architecture/attach-report.md)
- [local-station-runner.md](/docs/architecture/local-station-runner.md)
