# Temp File Storage

Documents are written locally before upload to orchestrator.

## Structure

```
temp/
└── work_records/
    └── {work_record_id}/
        ├── Balance_Check.md      ← attachDocument (named by its title)
        ├── workpieces.json       ← attachWorkpieces
        └── report.md             ← attachReport
```

## Cleanup

`clearTemp(work_record_id)` removes a run's directory. Nothing calls it for you: a factory session keeps every run's copies until you clear them (or delete `temp/work_records/` yourself).

```javascript
import { clearTemp } from '@assemblyline/lib-factory';

await clearTemp(work_record_id);
```

**Development mode** (`NODE_ENV=development`): Cleanup is skipped for debugging.

## Why Local Storage

- Enables debugging during development
- Allows inspection of generated documents
- Provides retry capability if upload fails

## Related Notes

- [attach-document.md](/docs/architecture/attach-document.md)
- [attach-report.md](/docs/architecture/attach-report.md)
