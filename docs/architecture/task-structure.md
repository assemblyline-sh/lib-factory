# Task Structure

A task is one run of one station, as `GET /api/factory/poll` returns it:

```javascript
{
  station: {
    code: 'IN1',
    config: { /* the station's config with the run's overrides, frozen when the run was queued */ },
  },
  work_record: {
    id: 'wr_456',
  },
  org_id: 'org_123',
}
```

## Fields

| Field | Purpose |
|-------|---------|
| `station.code` | The station to run; [handler-resolution.md](/docs/architecture/handler-resolution.md) maps it to a handler |
| `station.config` | The run's `config_snapshot`: the station's config with the run's `config_overrides`, frozen when it was queued, sent as stored |
| `work_record.id` | The run; sent back to `/api/factory/complete` or `/api/factory/failed`, and used to attach reports, documents and workpiece outcomes |
| `org_id` | The organisation the API key belongs to |

`createStationHandler` passes the station's context, `ctx`, to `execute` after the validated
config: `{ work_record, org_id, station: { code } }`, the attach calls bound to
`work_record.id` (`ctx.attachReport`, `ctx.attachDocument`, `ctx.attachFile`), and
`ctx.eachWorkpiece`, `ctx.seed` and `ctx.cursor`. What `execute` returns is the run's `output`.

## Related Notes

- [handler-resolution.md](/docs/architecture/handler-resolution.md)
- [polling-loop.md](/docs/architecture/polling-loop.md)
- [attach-document.md](/docs/architecture/attach-document.md)
- [workpiece-loop.md](/docs/architecture/workpiece-loop.md)
- [intake.md](/docs/architecture/intake.md)
