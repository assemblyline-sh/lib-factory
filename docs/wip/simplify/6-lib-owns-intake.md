# Simplify 6: The lib owns line-head intake

## Status: NOT STARTED
## Priority: P3: 28 line-heads each reimplement a dedup registry; a bug in one re-seeds old work
## Bet: assembly-line-public

A line-head calls `ctx.seed(key, write)` for each item it finds. The lib keeps the intake
registry: it skips keys already seen, assigns the workpiece id, creates the workpiece in
`output/`, then records the key. Part of [the spine](spine.md); after stage 4.

---

## Problem Statement

The method's [line-head registry](https://assemblyline.sh/docs/method/line-head-registry) is
written out again in every line-head:

- **28 step files** read or write `temp/stations/<S>/intake-registry.jsonl`, and 14 define
  their own `loadRegistry`/`readRegistry`.
- **4 more helpers do the same job:** factory-actual `intake-registry.js`, factory-alex
  `email-intake.js` and `job-intake.js`, factory-tech `lib/registry.js`.
- **Ids are allocated in about 10 ways.** Sequential `<prefix>-<N>` (max N + 1) is
  reimplemented for `em-`, `jr-`, `si-`, `arc-`, `car-`, `mus-`, `yt-`, `bkdi-` and `mail-`.
  Others use natural keys (a statement id, a filename) or a hash or date.
- **The write order.** Each one writes `pointer.json` before appending to the registry, the
  crash-safe order, and each one has to get that right.

## Proposed Solution

```js
export default defineStation({
  code: 'EM0',
  async execute(config, ctx) {
    for (const msg of await listEmails(config)) {
      await ctx.seed(msg.message_id, { prefix: 'em' }, async (wp) => {
        wp.writeJson('pointer.json', { … });
        wp.writeText('body.md', body);
      });
    }
  },
});
```

- **`key`:** what dedup is keyed on. `prefix` allocates `<prefix>-<N>`; `{ id }` uses a
  natural id instead.
- **Seeding order:**
  1. If the key is in the registry, return `{ skipped: true }`.
  2. Create `output/<id>/` and call `write`.
  3. Append `{ key, id, at }` to the registry.
  4. Count the workpiece as seeded for the run's report.
- **On failure** inside `write`, remove the partial folder and record nothing.

## Decisions to settle first

1. **Registry format.** One line format (`{ key, id, at, …extra }`) for all. Today's files
   differ per factory, so this needs a one-time migration of the files on disk.
2. **Extra fields.** Some registries store more than the key and id (a statement period, a
   URL). Allow `extra` on the line, or keep that data in the workpiece?
3. **The seed limit.** Many line-heads take `max_seed_per_run`. Make it a lib-owned key like
   `batch_size`?
4. **`MI0` in srga**, a line-head that runs items through `ctx.eachWorkpiece` (stage 5), and intake
   watch (`watch_path`): any change to how line-heads that drain a folder are written?

## Second-order impacts

- **Seeding becomes atomic.** `ctx.seed` builds each workpiece under a dot name (`.em-123/`,
  which `listWorkpieces` skips) and renames it into `output/` when `write` returns, so the
  conveyor never sees a half-written folder. Stage 3's settle guard (skip a folder changed in
  the last 5 s) covered this until now; keep it for folders copied in by hand.
- **A one-way door: re-seeding.** If a migrated registry loses or misreads a key, the
  line-head seeds that item again. Old emails would be reclassified, Todoist tasks duplicated,
  statements re-uploaded.
  - Migrate each registry with a script that keeps the old file beside the new one.
  - Before the first live run, compare what each station *would* seed (a dry-run mode on
    `ctx.seed`) against zero.
- **Workpiece ids must not change** for items already in flight. Allocation continues from the
  max N in the migrated registry.
- **Registries in `temp/`** are on each factory's host, so migrate them on each host
  (alex-linux-pc, the Mac, the Ather laptop and the client hosts).

## Implementation Phases

### Phase 1: Decide ❌
- [ ] Settle the four decisions; catalogue every registry's current line format.

### Phase 2: Expand ❌
- [ ] lib: `ctx.seed` with the dry-run mode, the registry reader and writer, id allocation.
      Tests, including a crash between `write` and the registry append. Release.
- [ ] A migration script: old registry → new format, keeping a backup.

### Phase 3: Migrate every factory ❌
- [ ] For each line-head:
  1. Rewrite it to `ctx.seed`.
  2. Migrate its registry on its host.
  3. Do a dry run; it must say "0 new" against the current source.
  4. Run it live once.
- [ ] Factories: template, actual, alex (`email-intake.js` and `job-intake.js` deleted),
      alex-mac, chisel, srga, tech (`lib/registry.js` deleted), vrudhijain.

### Phase 4: Contract ❌
- [ ] Delete the factory registry helpers; grep `intake-registry.jsonl` in factory code (only
      the lib remains).

### Phase 5: Docs and tools ❌
- [ ] Site: method `line-head-registry` (link to `ctx.seed`), `splitting-work`, `goal-state`;
      `guides/process-workpieces` or a new "write a line-head" guide; the `trigger-stations`
      intake watch section.
- [ ] lib README and CLAUDE.md; factory-template (EX0 is the example).
- [ ] skills: `migrate-worker-to-factory` (`run-plan`, `cutover`, `troubleshooting`, `scan-worker.sh`).

### Phase 6: Release and checkpoint ❌
- [ ] A week of line-head runs with no duplicate seeds and no missed items.
- [ ] Decision record; delete this WIP.

## Related Files

- factories: `factory-actual/src/utils/intake-registry.js`, `factory-alex/src/utils/email-intake.js`, `factory-alex/src/utils/job-intake.js`, `factory-tech/src/lib/registry.js`, every `*0__*` line-head step
- site: `apps/assemblyline.sh/content/docs/method/line-head-registry.mdx`
