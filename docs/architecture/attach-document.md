# attachDocument

Attaches a supporting markdown document to a work record. Each call adds one document.

```javascript
await ctx.attachDocument(
  title,           // Title shown in the Orchestrator (e.g. 'Totals check: INV-1001')
  content          // Markdown content
);
```

It is a call on the station context, bound to the run's work record; the lib doesn't export it.

## Usage in a station

```javascript
// src/stations/IN1__check/station.js
import { defineStation, renderLocal } from '@assemblyline/lib-factory';

export default defineStation({
  code: 'IN1',
  // ...
  execute: async (config, ctx) => {
    // ... do the check ...

    const doc = renderLocal(import.meta.url, './totals-check.md', { invoice, lines_total });
    await ctx.attachDocument(`Totals check: ${invoice.number}`, doc);

    return { checked: 1 };
  },
});
```

## Behavior

1. Writes a local copy to `.factory/work_records/{work_record_id}/{sanitized_title}.md`.
2. For a local run (`factory stations run`, which builds the handler with `{ local: true }`), stops there and returns `true`.
3. Otherwise POSTs `{ work_record_id, title, content }` to `/api/factory/attach-document`. The Orchestrator stores a new document each time. All three fields are required; a missing one is rejected.
4. Returns `true` if the Orchestrator accepted it, `false` otherwise. A failed request is logged, never thrown.

## File naming

The local file name is the title alone. Every character other than a letter, a digit, `-` or `_` becomes `_`.

Example: `'Totals check: INV-1001'` → `.factory/work_records/wr_123/Totals_check__INV-1001.md`

Two documents with the same title in one work record overwrite each other locally; the Orchestrator keeps both.

## Related Notes

- [attach-report.md](/docs/architecture/attach-report.md)
- [runtime-folder.md](/docs/architecture/runtime-folder.md)
- [task-structure.md](/docs/architecture/task-structure.md)
