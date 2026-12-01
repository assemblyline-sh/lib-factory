# attachDocument

Attaches a supporting markdown document to a work record. Each call adds one document.

```javascript
import { attachDocument } from '@assemblyline/lib-factory';

await attachDocument(
  work_record_id,  // Target work record: context.work_record.id
  title,           // Title shown in the Orchestrator (e.g. 'Totals check: INV-1001')
  content,         // Markdown content
  step_slug        // The step that made it: context.step.slug
);
```

## Usage in a step

```javascript
import { defineStep, attachDocument, renderLocal } from '@assemblyline/lib-factory';

export default defineStep({
  slug: 'IN1_01_check',
  // ...
  execute: async (config, context) => {
    const { work_record, step } = context;

    // ... do the check ...

    const doc = renderLocal(import.meta.url, './totals-check.md', { invoice, lines_total });
    await attachDocument(work_record.id, `Totals check: ${invoice.number}`, doc, step.slug);

    return { checked: 1 };
  },
});
```

## Behavior

1. Writes a local copy to `temp/work_records/{work_record_id}/{sanitized_title}.md`.
2. For a local run (a `local-` work record id, see `isLocalRun`), stops there and returns `true`.
3. Otherwise POSTs `{ work_record_id, title, content, step_slug }` to `/api/factory/attach-document`. The Orchestrator stores a new document each time, with its step slug. All four fields are required; a missing one is rejected.
4. Returns `true` if the Orchestrator accepted it, `false` otherwise. A failed request is logged, never thrown.

## File naming

The local file name is the title alone (the step slug is not part of it). Every character other than a letter, a digit, `-` or `_` becomes `_`.

Example: `'Totals check: INV-1001'` → `temp/work_records/wr_123/Totals_check__INV-1001.md`

Two documents with the same title in one work record overwrite each other locally; the Orchestrator keeps both.

## Related Notes

- [attach-report.md](/docs/architecture/attach-report.md)
- [temp-file-storage.md](/docs/architecture/temp-file-storage.md)
- [task-structure.md](/docs/architecture/task-structure.md)
