# Simplify 6: The lib owns line-head intake

## Status: IN PROGRESS (2026-12-04): phases 1–6 done; phase 7 (a week clean, until 2026-12-11) next
## Priority: P3: 22 line heads each reimplement a dedup registry; a bug in one re-seeds old work
## Bet: assembly-line-public

Every line head creates its workpieces with `ctx.seed`. The lib keeps the intake registry: it
skips keys already seen, picks or numbers the workpiece id, builds the folder out of sight,
writes `pointer.json`, moves the folder into `output/`, records the key, and reports what the
run created. Part of [the spine](spine.md); after stage 4.

---

## Problem Statement

The method's [line-head registry](https://assemblyline.sh/docs/method/line-head-registry) is
written out again in every line head (surveyed 2026-12-04):

- **41 line heads.** 22 keep a registry (`intake-registry.jsonl`, or `mail-registry.jsonl` in
  srga MI0 and vrudhijain BK-EM0); the other 19 create one snapshot or report per run.
- **4 helpers do the same job:** factory-actual `intake-registry.js`, factory-alex
  `email-intake.js` and `job-intake.js`, factory-tech `lib/registry.js`.
- **Ids are allocated in about 10 ways:** `<prefix>-<N>` counters (`em-`, `jr-`, `si-`, `car-`,
  `mail-`…), the source's id, a random id, a date.
- **Every line head reports by hand:** 30 files build a `{ id: 'done' }` map for
  `ctx.attachWorkpieces`; since stage 5 they are its only callers.
- **Registry lines carry copies of the pointer** (subjects, senders, amounts) that no code
  reads, and some carry other jobs: MI0's cursor and upload records, TD0's schedule.

## Decisions (2026-12-04)

1. **The registry line is three fields: `workpiece_id`, `dedup_key`, `seeded_at`** (plus
   `reason` on a skip). The registry does one job, preventing duplicates. The station builds
   `dedup_key` from the item, any string, so a two-part key is `"${repo}#${n}"`.
2. **A skip is a return value.** The station's code returns `{ skip: '<reason>' }`; the lib
   drops the folder and records `{ workpiece_id: null, dedup_key, seeded_at, reason }`. No
   number is used up. Dedup runs first, so a rejected item is judged once.
3. **Every line head uses `ctx.seed`,** with a registry or without. Without `dedup_key` the lib
   skips the registry and still builds the folder, writes the pointer and reports it.
4. **The id: `workpiece_prefix` or `workpiece_id`.** `workpiece_prefix: 'em'` → the lib numbers
   `em-<N>` from the highest N in the registry (needs a `dedup_key`). `workpiece_id` → the
   station names it (source id, date, random). An id already in `output/` fails the call.
   `workpiece_id` is the field's name everywhere; no `wp_` names.
5. **The lib reports what was seeded.** After `execute` ends (also on a throw), one
   `attachWorkpieces` call with every workpiece seeded in the run, as `done`. Skipped, seen and
   failed items aren't attached. **`ctx.attachWorkpieces` leaves ctx** (reverses stage 5's
   decision 3); `eachWorkpiece` and `seed` call it inside the lib. `ctx.seed` returns
   `{ status: 'seeded', workpiece_id } | { status: 'skipped', reason } | { status: 'seen' }
   | { status: 'failed', error } | { status: 'limit' }` for the station's own report.
6. **The lib writes `pointer.json`:** `{ workpiece_id, dedup_key, seeded_at, ...pointer }`, from
   the `pointer` option. The pointer is a superset of the registry line; big or sensitive
   fields never reach the registry. A station that writes `pointer.json` itself fails.
7. **SI seeds one workpiece per email** (as srga MI0 does): SI0 puts the email's statement PDFs
   in one workpiece, SI1 uploads each (skipping one already in `upload-result.json`), SI2 files
   the email. SI2's sibling lookup and its read of SI0's registry go. The per-PDF work is one
   upload; verification is already its own line (SV), fed through the statements app.
8. **`max_seed_per_run` is optional and the lib enforces it.** Declared in the station's
   `configSchema`; once that many are seeded, `ctx.seed` returns `{ status: 'limit' }` and does
   nothing. Skips and seen items don't count. The 4 `limit` settings (how many emails to list)
   stay as they are.
9. **A throw fails the item, `StopError` stops the run.** An ordinary error: the lib removes
   the half-built folder, records nothing, returns `failed`; the next run retries it. A
   permanent problem the station can see is a `skip`. `StopError`: the rest isn't tried, what
   was seeded is reported, the run fails as retryable.
10. **No dry-run mode in the lib.** The migration has its own one-off script (phase 3).
11. **`ctx.cursor` keeps a line head's bookmark:** `ctx.cursor.get()` / `ctx.cursor.set(value)`,
    stored in `.factory/stations/<CODE>/cursor.json` (`temp/stations/` before stage 9), any JSON value. The lib saves it only when the
    run ends with no throw and no failed seed, so the next run re-reads a window with a failure
    in it instead of skipping past it. Users: srga MI0, actual TU0 (`watermark.json`).
12. **srga MI0 splits in two:** MI-CT0 and MI-HV0 seed (`ctx.seed`, `ctx.cursor`); new MI-CT1 and
    MI-HV1 upload the attachments with `ctx.eachWorkpiece`, keeping "attachment → document" in
    the workpiece's `upload-result.json`.
13. **TD0 (factory-tech) is a schedule, not intake:** `ctx.seed` with only `workpiece_id`; its
    diary of when each pair was last seeded moves from `intake-registry.jsonl` to its own
    `schedule.jsonl`, lines unchanged.

**A constraint for the future webhook:** an item pushed by a webhook goes through the same
`ctx.seed` as a polled one, so it gets the same dedup. A webhook to a line head without a
registry is only a trigger.

### Rules that follow (not separate decisions)

- **The folder is built out of sight:** under a dot name (`.em-7202/`, which `listWorkpieces`
  skips), renamed into `output/` when the station's code returns. Stage 3's settle guard stays
  for folders copied in by hand.
- **Seeds run one at a time;** calls made in parallel queue. No line head seeds in parallel.
- **A line head with `ctx.cursor` must give a `dedup_key`,** so a window read again after a
  failure finds its items `seen`. TU0 gains a registry (empty at the switch; its cursor keeps
  older items out).
- **The lib logs** `workpiece_created` in each workpiece's `log.jsonl` and, at the end of the run,
  `[CODE] N seeded, M skipped, K seen, F failed` (and `limit reached`).
- **The registry stays at** `.factory/stations/<CODE>/intake-registry.jsonl` (`temp/stations/` before stage 9). Later stations may read
  it (vrudhijain BK-EM0 looks up BK-DI0's by `sha256`, now its `dedup_key`); only the lib writes it.
- Out of scope: JB3's and JR2's `task-registry.jsonl` (not line heads).

## The station, after

```js
export default defineStation({
  code: 'EM0',
  configSchema: z.object({
    max_seed_per_run: z.number().int().positive().default(50),
  }),
  async execute(config, ctx) {
    const results = [];
    for (const msg of await listEmails(config)) {
      results.push(await ctx.seed({
        dedup_key: msg.message_id,
        workpiece_prefix: 'em',
        pointer: { message_id: msg.message_id, subject: msg.subject, from_addr: msg.from_addr },
      }, async (wp) => {
        if (isNewsletter(msg)) return { skip: 'newsletter' };
        wp.writeText('body.md', await fetchBody(msg));
      }));
    }
    const seeded = results.filter((r) => r.status === 'seeded');
    await ctx.attachReport(renderLocal(import.meta.url, './report.md', { seeded }));
    return { seeded_count: seeded.length };
  },
});
```

## Second-order impacts

- **A one-way door: re-seeding.** The migration rewrites every registry line to three fields.
  If a key is lost or built differently by the new code, the line head seeds that item again
  (old emails reclassified, tasks duplicated, statements re-uploaded). Guards in phase 3.
- **Workpiece ids don't change** for work in flight: counters continue from the max N in the
  migrated registry.
- **Registries are on each factory's host** (alex-linux-pc, the Mac, client hosts): migrate each
  where it lives, with the line head stopped.
- **Two new stations** (srga MI-CT1, MI-HV1) on the orchestrator; SI's line changes behaviour
  (one failed PDF fails the email's workpiece).

## Implementation Phases

### Phase 1: Decide ✅
- [x] Decisions 1–13 (2026-12-04).

### Phase 2: Expand: the lib ✅
- [x] `ctx.seed` (registry read and append, counters, out-of-sight build, pointer, skip, limit,
      failed, `StopError`, one at a time) and `ctx.cursor`; the run attaches what was seeded.
- [x] Tests, including a crash between the rename and the registry append, and a cursor that
      doesn't move after a failed seed. Release 0.47.0 (`src/seed.js`); the user publishes.
- A crash between the rename and the registry line: the next run finds the workpiece in
  `output/` by its `pointer.json` and records it as seen. If it has moved down the line by then,
  a numbered id seeds the item again under the next number (known limitation, not seen).

### Phase 3: The migration script ✅
- [x] One-off (`scripts/migrate-intake-registry.js <CODE> --key <field | {a}#{b}>`): rewrite a registry to `{ workpiece_id, dedup_key, seeded_at[, reason] }` from the
      station's old key field, keep `intake-registry.jsonl.bak`; check every line has a
      `dedup_key` and the line count matches.
- [x] Check before going live (`scripts/check-intake.js <CODE>`): run the station's `execute`
      with a stand-in ctx whose `seed` only looks keys up (the two BK-DI0s against a copy of their inbox); it must say about
      0 new. Both scripts stay until [ae-lp-factories.md](ae-lp-factories.md) has run, as
      D7 kept stages 3 and 4's, then go.
- Dry runs on every registry on alex-linux-pc (2026-12-04): all keys present, no repeats. srga
  MI0's `mail-registry.jsonl` takes `--id-from-key` (its seeded lines named the workpiece by the
  key; its cursor becomes `cursor.json`; its upload lines drop).

### Phase 4: Migrate every factory ✅
- [x] For each line head: rewrite to `ctx.seed`; stop it, migrate its registry on its host,
      check, deploy, run once live.
- [x] template (EX0 first), actual (TA0, TU0 + cursor), alex (EM0, JR0, SI0–SI2, SV0, BK-SR0,
      JB0a–d, AV0, TC0; `email-intake.js` and `job-intake.js` deleted), alex-mac, chisel,
      srga (EX0, DP0, MI0 split, AG0, PB0), tech (TD0 `schedule.jsonl`, TF0; `lib/registry.js`
      folded in), vrudhijain (BK-DI0, BK-EM0, LS0, OD0).

Live on alex-linux-pc (2026-12-04): template, tech, actual, chisel, vrudhijain, srga, alex.
Each line head ran once: about 0 new (TF0 1 seen; TA0 216 seen; DP 62 + 9 seen; MI-CT0 1
seeded and uploaded by MI-CT1; EM0 2 seeded as em-7237/7238; JB0a 6). Not run, manual and
idle since July: alex SV0 (14 to seed) and BK-SR0 (46). srga's old MI-xx0/output (503 + 49
finished workpieces) moved to `MI-xx0/before-split/`, out of MI1's conveyor. alex-mac's code
live on the Mac (2026-12-04 18:00): AR0, CAR0, M0, Y0 checked 0 new and ran clean (empty
inboxes). VM0 couldn't be checked or run: macOS denies the Voice Memos database to the factory
session (failing every run since before this change; needs Full Disk Access). Its key is the
same `rec.unique_id` the old code dedup'd on. Every factory is on 0.48.0.

Progress (2026-12-04):
- Code rewritten in every factory (uncommitted until the bump to 0.47.1); tests pass in each.
- Stand-in check on a copy of each factory with its registry migrated: about 0 new everywhere;
  the new keys (EM0 5, JR0 5, SV0 14, BK-SR0 46, JB0a 6, JB0b 2) are in no live registry under
  any spelling: items not yet taken. JB0c not checked (LinkedIn 429; same key code as JB0a/b/d).
- At switch-over: TU0 `watermark.json` → `cursor.json`; TD0 `intake-registry.jsonl` →
  `schedule.jsonl`; srga MI1 station files pushed; MI-xx0/input and the SI line empty first.
- alex-mac waits for the Mac (unreachable): its `temp/` syncs, so migrate its registries in
  the same step as its deploy, there, or its old code re-seeds everything.

Found on the way:
- **A failed workpiece keeps only its `log.jsonl`** (the doing-bin contract restores the
  `input/` copy), so a result file written before the failure is lost. SI1 and srga MI1 log
  each upload (`statement_uploaded`, `attachment_uploaded`) and skip what the log lists on a
  retry. If a third station needs it, the lib could carry files over.
- alex-mac AR0 keys on `<path>@<mtime>`: the old AR0 archived a path again when a new file
  sat there.
- BK-EM0 sends its acknowledgement inside `fn`, so a crash before the registry line could send
  it twice (accepted; `docs/lines/BK-EM.md`).
- BK-DI0's report lost "same as bkdi-N" and the to-date count; a station may read its own
  registry (only the lib writes it), so these can come back.

### Phase 5: Contract ✅
- [x] `ctx.attachWorkpieces` off ctx; factory registry helpers deleted; no factory calls it.
      Release 0.48.0 (breaking); the user publishes; factories bump to it.

### Phase 6: Docs and tools ✅
- [x] Site (live 2026-12-04): `method/line-head-registry` (three fields, `dedup_key`, `reason`, the bookmark,
      `ctx.seed`), `pull-dont-push#the-line-head`, `splitting-work`, `goal-state`;
      `guides/process-workpieces#a-line-head-creates-workpieces`; `trigger-stations` intake watch.
- [x] lib README and CLAUDE.md; factory-template (EX0 is the example).
- [x] skills: `migrate-worker-to-factory` (`run-plan`, `cutover`, `troubleshooting`, `scan-worker.sh`).

### Phase 7: Checkpoint ❌ (from 2026-12-11)
- [ ] A week of line-head runs with no duplicate seeds and no missed items.
- [ ] Decision record D6; delete this WIP.

## Related Files

- lib: `src/define-station.js` (ctx), `src/each-workpiece.js` (the pattern `ctx.seed` follows)
- factories: `factory-actual/src/utils/intake-registry.js`, `factory-alex/src/utils/email-intake.js`,
  `factory-alex/src/utils/job-intake.js`, `factory-tech/src/lib/registry.js`, every `*0__*` station,
  `factory-srga/src/shared/{DP0,MI0}__*/handler.js`
- site: `apps/assemblyline.sh/content/docs/method/line-head-registry.mdx`
