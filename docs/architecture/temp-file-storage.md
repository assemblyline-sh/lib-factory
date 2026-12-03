# Temp File Storage

Documents are written locally before upload to orchestrator.

## Structure

```
temp/
└── work_records/
    └── {work_record_id}/
        ├── Balance_Check.md      ← ctx.attachDocument (named by its title)
        ├── workpieces.json       ← ctx.attachWorkpieces (or ctx.eachWorkpiece)
        └── report.md             ← ctx.attachReport
```

## Cleanup

The lib never deletes these folders. The factory removes old work record folders and
completed workpieces with its own job (for example factory-alex's `temp-pruner.js`).

## Why Local Storage

- Enables debugging during development
- Allows inspection of generated documents
- Provides retry capability if upload fails

## Related Notes

- [attach-document.md](/docs/architecture/attach-document.md)
- [attach-report.md](/docs/architecture/attach-report.md)
