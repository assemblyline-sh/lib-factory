# attachReport

Attaches the run's markdown report to a work record.

```javascript
import { attachReport } from '@assemblyline/lib-factory';

await attachReport(
  work_record_id,  // Target work record: context.work_record.id
  content          // Report markdown, usually renderLocal(import.meta.url, './report.md', data)
);
```

## Behavior

1. Writes a local copy to `temp/work_records/{work_record_id}/report.md`.
2. For a local run (a `local-` work record id, see `isLocalRun`), stops there and returns `true`.
3. Otherwise POSTs `{ work_record_id, content }` to `/api/factory/attach-report`. The Orchestrator stores it as the work record's `report`, replacing any earlier one. Empty content is rejected.
4. Returns `true` if the Orchestrator accepted it, `false` otherwise. A failed request is logged, never thrown.

## Difference from attachDocument

- `attachReport`: one report per work record. In a station with several steps, the last step that calls it sets the report.
- `attachDocument`: any number of supporting documents per work record, each recorded with its step.

## Related Notes

- [attach-document.md](/docs/architecture/attach-document.md)
- [temp-file-storage.md](/docs/architecture/temp-file-storage.md)
