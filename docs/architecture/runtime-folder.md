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
the definitions in `.orchestrator/factory.json`. The factory session's entry points
(`startBinWatcher`, `startIntakeWatcher`, `startFactory`) and the `factory` command first rename
each old folder into `.factory/` (`moveOldRuntimeFolders`). If `.factory/stations/` is already
there with empty station folders (a station module that calls `bin()` when it loads makes
them), each station's folder moves into it; one whose place holds files stays, with a warning.
The first start on 0.52 finds every workpiece and registry where it left them.

Importing the lib moves nothing (0.52.1; 0.52.0 moved on import). Tests and scripts that import
it in a factory leave `temp/` alone. Run the session or the `factory` command only on the host
that runs the factory: on a machine with a synced copy of `temp/`, a move there would make the
next sync delete the host's bins.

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
