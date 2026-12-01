# Task Structure

A task is one step of one run, as `GET /api/factory/poll` returns it:

```javascript
{
  step_queue_id: 'sq_123',
  step: {
    slug: 'IN1_01_check',
    config: { /* the step's config from the run's steps_snapshot, templates resolved */ },
  },
  work_record: {
    id: 'wr_456',
    step_outputs: { 'IN0_01_intake': { ... } },
  },
  org_id: 'org_123',
}
```

## Fields

| Field | Purpose |
|-------|---------|
| `step_queue_id` | The queue row; sent back to `/api/factory/complete` or `/api/factory/failed` |
| `step.slug` | The step to run; [handler-resolution.md](/docs/architecture/handler-resolution.md) maps it to a handler |
| `step.config` | The step's config, as the station had it when the run started. The orchestrator fills `{{slug.field}}` templates it can resolve; `createHandler` resolves the rest. |
| `work_record.id` | The run; used to attach reports, documents and workpiece outcomes |
| `work_record.step_outputs` | Outputs of the run's earlier steps, keyed by slug |
| `org_id` | The organisation the API key belongs to |

`createHandler` passes `{ work_record, step, step_queue_id, org_id }` to the step's `execute`
as its `context`.

## Related Notes

- [handler-resolution.md](/docs/architecture/handler-resolution.md)
- [polling-loop.md](/docs/architecture/polling-loop.md)
- [attach-document.md](/docs/architecture/attach-document.md)
