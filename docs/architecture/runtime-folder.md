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
│       ├── intake-registry.jsonl                  ← ctx.seed (line heads), see intake.md
│       ├── cursor.json                            ← ctx.cursor, see intake.md
│       └── …                                      ← any file the station keeps, via bin(CODE)
├── work_records/
│   └── {work_record_id}/
│       ├── Balance_Check.md     ← ctx.attachDocument (named by its title)
│       ├── workpieces.json      ← ctx.eachWorkpiece or ctx.seed, at the end of the run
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

## Moving an old runtime folder

A factory that kept its bins and work records in `temp/stations/` and `temp/work_records/` has
them moved on start. The factory session's entry points (`startBinWatcher`,
`startIntakeWatcher`, `startFactory`) and the `factory` command first call
`moveOldRuntimeFolders`, which renames each old folder into `.factory/`. If `.factory/stations/`
is already there with empty station folders (a station module that calls `bin()` when it loads
makes them), each station's folder moves into it; one whose place holds files stays, with a
warning. An old `.orchestrator/factory.json` isn't moved: the next start writes
`.factory/factory.json`.

Importing the lib moves nothing, so tests and scripts that import it in a factory leave `temp/`
alone. Run the session or the `factory` command only on the host that runs the factory: on a
machine with a synced copy of `temp/`, a move there would make the next sync delete the host's
bins.

## Cleanup

The lib never deletes these folders. The factory removes old work record folders and
completed workpieces with its own job (for example factory-alex's `temp-pruner.js`).

## Why local copies of attachments

- Enables debugging during development
- Allows inspection of generated documents

## Related Notes

- [attach-document.md](/docs/architecture/attach-document.md)
- [attach-report.md](/docs/architecture/attach-report.md)
- [local-station-runner.md](/docs/architecture/local-station-runner.md)
- [intake.md](/docs/architecture/intake.md)
- [workpiece-loop.md](/docs/architecture/workpiece-loop.md)
