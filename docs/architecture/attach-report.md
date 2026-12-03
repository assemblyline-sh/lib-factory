# attachReport

Attaches the run's markdown report to a work record.

```javascript
await ctx.attachReport(
  content          // Report markdown, usually renderLocal(import.meta.url, './report.md', data)
);
```

It is a call on the station context, bound to the run's work record; the lib doesn't export it.

## Behavior

1. Writes a local copy to `temp/work_records/{work_record_id}/report.md`.
2. For a local run (`factory stations run`, which builds the handler with `{ local: true }`), stops there and returns `true`.
3. Otherwise POSTs `{ work_record_id, content }` to `/api/factory/attach-report`. The Orchestrator stores it as the work record's `report`, replacing any earlier one. Empty content is rejected.
4. Returns `true` if the Orchestrator accepted it, `false` otherwise. A failed request is logged, never thrown.

## Difference from attachDocument

- `attachReport`: one report per work record. A later call replaces the earlier report.
- `attachDocument`: any number of supporting documents per work record.

## Related Notes

- [attach-document.md](/docs/architecture/attach-document.md)
- [temp-file-storage.md](/docs/architecture/temp-file-storage.md)
