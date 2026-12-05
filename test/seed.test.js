import { describe, it, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// `bin()` captures `process.cwd()` at module load: chdir before importing.
const tmp_root = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-test-'));
const original_cwd = process.cwd();
process.chdir(tmp_root);

const { createSeed, readRegistry } = await import('../src/seed.js');
const { createStationHandler, defineStation } = await import('../src/define-station.js');
const { StopError } = await import('../src/utils/workpiece-station.js');
const { bin } = await import('../src/factoryPaths.js');

after(() => {
  process.chdir(original_cwd);
  fs.rmSync(tmp_root, { recursive: true, force: true });
});

beforeEach(() => {
  fs.rmSync(path.join(tmp_root, '.factory'), { recursive: true, force: true });
});

const station_dir = () => path.dirname(bin('TST', 'output'));
const registry = () => readRegistry(path.join(station_dir(), 'intake-registry.jsonl'));
const output = () => fs.readdirSync(bin('TST', 'output')).sort();
/** @param {string} id */
const pointer = (id) => JSON.parse(fs.readFileSync(path.join(bin('TST', 'output'), id, 'pointer.json'), 'utf8'));

/** @param {Record<string, any>} config */
function make(config = {}) {
  /** @type {Record<string, string>[]} */
  const attached = [];
  const run = createSeed({
    code: 'TST',
    work_record_id: 'wr_1',
    config,
    attachWorkpieces: async (workpieces) => { attached.push(workpieces); return true; },
  });
  return { ...run, attached };
}

describe('ctx.seed', () => {
  it('numbers, builds, writes the pointer, records the key and reports once', async () => {
    const { seed, finish, attached } = make();
    const r = await seed(
      { dedup_key: 'm1', workpiece_prefix: 'em', pointer: { subject: 'Hi', workpiece_id: 'nope' } },
      async (wp) => {
        assert.equal(wp.id, 'em-1');
        assert.ok(path.basename(wp.dir).startsWith('.'), 'built out of sight');
        assert.deepEqual(output(), ['.em-1']);
        wp.writeText('body.md', 'hello');
      },
    );
    assert.deepEqual(r, { status: 'seeded', workpiece_id: 'em-1' });
    const r2 = await seed({ dedup_key: 'm2', workpiece_prefix: 'em' }, async () => {});
    assert.deepEqual(r2, { status: 'seeded', workpiece_id: 'em-2' });

    assert.deepEqual(output(), ['em-1', 'em-2']);
    const p = pointer('em-1');
    assert.deepEqual(Object.keys(p), ['workpiece_id', 'dedup_key', 'seeded_at', 'subject']);
    assert.equal(p.workpiece_id, 'em-1');
    assert.equal(p.subject, 'Hi');
    const lines = registry();
    assert.deepEqual(lines.map((l) => Object.keys(l)), [['workpiece_id', 'dedup_key', 'seeded_at'], ['workpiece_id', 'dedup_key', 'seeded_at']]);
    assert.equal(lines[0].seeded_at, p.seeded_at);
    const log = fs.readFileSync(path.join(bin('TST', 'output'), 'em-1', 'log.jsonl'), 'utf8');
    assert.match(log, /"event":"workpiece_created"/);

    await finish({ threw: false });
    assert.deepEqual(attached, [{ 'em-1': 'done', 'em-2': 'done' }]);
  });

  it('returns seen for a key in the registry, and numbers on from its highest', async () => {
    fs.writeFileSync(
      path.join(station_dir(), 'intake-registry.jsonl'),
      '{"workpiece_id":"em-7","dedup_key":"old","seeded_at":"x"}\n{"cut off\n',
    );
    const { seed } = make();
    assert.deepEqual(await seed({ dedup_key: 'old', workpiece_prefix: 'em' }, async () => assert.fail()), { status: 'seen' });
    assert.deepEqual(await seed({ dedup_key: 'new', workpiece_prefix: 'em' }, async () => {}), { status: 'seeded', workpiece_id: 'em-8' });
  });

  it('records a skip with its reason, uses no number, and judges it once', async () => {
    const { seed } = make();
    assert.deepEqual(await seed({ dedup_key: 'n1', workpiece_prefix: 'em' }, async () => ({ skip: 'newsletter' })), { status: 'skipped', reason: 'newsletter' });
    assert.deepEqual(output(), []);
    assert.equal(registry()[0].workpiece_id, null);
    assert.equal(registry()[0].reason, 'newsletter');
    assert.deepEqual(await seed({ dedup_key: 'n1', workpiece_prefix: 'em' }, async () => assert.fail()), { status: 'seen' });
    assert.deepEqual(await seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async () => {}), { status: 'seeded', workpiece_id: 'em-1' });
  });

  it('a throw drops the folder, records nothing, and the next run retries', async () => {
    const first = make();
    const r = await first.seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async (wp) => {
      wp.writeText('half.md', 'x');
      throw new Error('fetch failed');
    });
    assert.deepEqual(r, { status: 'failed', error: 'fetch failed' });
    assert.deepEqual(output(), []);
    assert.deepEqual(registry(), []);
    await first.finish({ threw: false });
    assert.deepEqual(first.attached, [{}]);

    const second = make();
    assert.equal((await second.seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async () => {})).status, 'seeded');
  });

  it('a StopError drops the folder and is rethrown; what was seeded is still reported', async () => {
    const { seed, finish, attached } = make();
    await seed({ dedup_key: 'a', workpiece_prefix: 'em' }, async () => {});
    await assert.rejects(seed({ dedup_key: 'b', workpiece_prefix: 'em' }, async () => { throw new StopError('token expired'); }), StopError);
    assert.deepEqual(output(), ['em-1']);
    await finish({ threw: true });
    assert.deepEqual(attached, [{ 'em-1': 'done' }]);
  });

  it('stops at max_seed_per_run; skips and seen items do not count', async () => {
    const { seed } = make({ max_seed_per_run: 1 });
    assert.equal((await seed({ dedup_key: 's', workpiece_prefix: 'em' }, async () => ({ skip: 'no' }))).status, 'skipped');
    assert.equal((await seed({ dedup_key: 'a', workpiece_prefix: 'em' }, async () => {})).status, 'seeded');
    assert.deepEqual(await seed({ dedup_key: 'b', workpiece_prefix: 'em' }, async () => assert.fail()), { status: 'limit' });
  });

  it('takes a named id with a space (voice memos)', async () => {
    const { seed } = make();
    assert.equal((await seed({ dedup_key: 'u1', workpiece_id: '20190705 211052-72858775' }, async () => {})).status, 'seeded');
  });

  it('a named id without dedup_key keeps no registry; an id already in output/ fails', async () => {
    const { seed } = make();
    assert.deepEqual(await seed({ workpiece_id: '2026-12-04' }, async () => {}), { status: 'seeded', workpiece_id: '2026-12-04' });
    assert.equal(fs.existsSync(path.join(station_dir(), 'intake-registry.jsonl')), false);
    assert.deepEqual(Object.keys(pointer('2026-12-04')), ['workpiece_id', 'seeded_at']);
    const again = await seed({ workpiece_id: '2026-12-04' }, async () => assert.fail());
    assert.equal(again.status, 'failed');
  });

  it('a crash between the rename and the registry line: the next run records it as seen', async () => {
    const { seed } = make();
    await seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async () => {});
    fs.writeFileSync(path.join(station_dir(), 'intake-registry.jsonl'), '');

    const next = make();
    assert.deepEqual(await next.seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async () => assert.fail()), { status: 'seen' });
    assert.equal(registry()[0].workpiece_id, 'em-1');
    assert.equal((await next.seed({ dedup_key: 'm2', workpiece_prefix: 'em' }, async () => {})).workpiece_id, 'em-2');
  });

  it('a folder left half-built by a crash is replaced', async () => {
    fs.mkdirSync(path.join(bin('TST', 'output'), '.em-1'));
    fs.writeFileSync(path.join(bin('TST', 'output'), '.em-1', 'stale.txt'), 'x');
    const { seed } = make();
    await seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async () => {});
    assert.deepEqual(fs.readdirSync(path.join(bin('TST', 'output'), 'em-1')).sort(), ['log.jsonl', 'pointer.json']);
  });

  it('fails when the station writes pointer.json itself', async () => {
    const { seed } = make();
    const r = await seed({ dedup_key: 'm1', workpiece_prefix: 'em' }, async (wp) => wp.writeJson('pointer.json', {}));
    assert.equal(r.status, 'failed');
    assert.deepEqual(output(), []);
  });

  it('runs seeds one at a time', async () => {
    const { seed } = make();
    let running = 0;
    const fn = async () => {
      running += 1;
      assert.equal(running, 1);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
    };
    const ids = await Promise.all(['a', 'b', 'c'].map((k) => seed({ dedup_key: k, workpiece_prefix: 'em' }, fn)));
    assert.deepEqual(ids.map((r) => r.workpiece_id), ['em-1', 'em-2', 'em-3']);
  });

  it('rejects bad options', () => {
    const { seed } = make();
    assert.throws(() => seed({ dedup_key: 'a' }, async () => {}), /one of workpiece_prefix or workpiece_id/);
    assert.throws(() => seed({ workpiece_prefix: 'em' }, async () => {}), /needs a dedup_key/);
    assert.throws(() => seed({ workpiece_id: '../x' }, async () => {}), /invalid workpiece name/);
    assert.throws(() => seed({ workpiece_id: '.x' }, async () => {}), /invalid workpiece name/);
    assert.throws(() => make({ max_seed_per_run: 0 }).seed({ dedup_key: "a", workpiece_prefix: "em" }, async () => {}), /max_seed_per_run/);
  });
});

describe('ctx.cursor', () => {
  it('is saved when the run ends cleanly', async () => {
    const first = make();
    assert.equal(first.cursor.get(), null);
    first.cursor.set({ after: '2026-12-01' });
    assert.deepEqual(first.cursor.get(), { after: '2026-12-01' });
    await first.finish({ threw: false });
    assert.deepEqual(make().cursor.get(), { after: '2026-12-01' });
  });

  it('does not move after a failed seed or a throw', async () => {
    const failed = make();
    await failed.seed({ dedup_key: 'a', workpiece_prefix: 'em' }, async () => { throw new Error('x'); });
    failed.cursor.set(1);
    await failed.finish({ threw: false });
    assert.equal(make().cursor.get(), null);

    const threw = make();
    threw.cursor.set(2);
    await threw.finish({ threw: true });
    assert.equal(make().cursor.get(), null);
  });
});

describe('the station handler', () => {
  it('reports what was seeded even when execute throws', async () => {
    const station = defineStation({
      code: 'TST',
      execute: async (_config, ctx) => {
        await ctx.seed({ dedup_key: 'a', workpiece_prefix: 'em' }, async () => {});
        throw new Error('boom');
      },
    });
    const handler = createStationHandler(station, { local: true });
    await assert.rejects(handler({ station: { code: 'TST', config: {} }, work_record: { id: 'local-wr-seed' }, org_id: 'local' }), /boom/);
    const attached = JSON.parse(fs.readFileSync(path.join(tmp_root, '.factory', 'work_records', 'local-wr-seed', 'workpieces.json'), 'utf8'));
    assert.deepEqual(attached, { 'em-1': 'done' });
  });
});
