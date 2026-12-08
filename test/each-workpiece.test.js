import { describe, it, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// `bin()` captures `process.cwd()` at module load: chdir before importing.
const tmp_root = fs.mkdtempSync(path.join(os.tmpdir(), 'each-workpiece-test-'));
const original_cwd = process.cwd();
process.chdir(tmp_root);

const { createEachWorkpiece } = await import('../src/each-workpiece.js');
const { StopError } = await import('../src/utils/workpiece-station.js');
const { bin } = await import('../src/factoryPaths.js');

after(() => {
  process.chdir(original_cwd);
  fs.rmSync(tmp_root, { recursive: true, force: true });
});

beforeEach(() => {
  fs.rmSync(path.join(tmp_root, '.factory'), { recursive: true, force: true });
});

/** @param {string[]} ids */
function seed(...ids) {
  for (const id of ids) {
    const dir = path.join(bin('TST', 'input'), id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pointer.json'), JSON.stringify({ id }));
  }
}

/** @param {...string} segments */
const list = (...segments) => fs.readdirSync(bin('TST', ...segments)).filter((n) => !n.startsWith('.') && n !== 'bin.json').sort();

/** @param {Record<string, any>} config */
function make(config = { batch_size: 10, concurrency: 1 }) {
  /** @type {Record<string, string>[]} */
  const attached = [];
  const eachWorkpiece = createEachWorkpiece({
    code: 'TST',
    work_record_id: 'wr_1',
    config,
    attachWorkpieces: async (workpieces) => { attached.push(workpieces); return true; },
  });
  return { eachWorkpiece, attached };
}

describe('ctx.eachWorkpiece', () => {
  it('runs a batch, routes by sub_bin and reports every workpiece once', async () => {
    seed('a', 'b', 'c', 'd');
    const { eachWorkpiece, attached } = make({ batch_size: 3, concurrency: 1 });

    const { results, counts } = await eachWorkpiece(async (wp) => {
      const { id } = wp.readJson('pointer.json');
      wp.writeJson('result.json', { id });
      wp.writeText('note.txt', `seen ${id}`);
      if (id === 'b') return { sub_bin: 'ignore', reason: 'noise' };
      if (id === 'c') return;
      return { sub_bin: 'transaction', amount: 5 };
    });

    assert.deepEqual(list('input'), ['d']);
    assert.deepEqual(list('done'), ['a', 'b', 'c']);
    assert.deepEqual(list('output'), ['c', 'ignore', 'transaction']);
    assert.deepEqual(list('output', 'transaction'), ['a']);
    assert.deepEqual(list('output', 'ignore'), ['b']);
    const a = path.join(bin('TST', 'output', 'transaction'), 'a');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(a, 'result.json'), 'utf8')), { id: 'a' });
    assert.equal(fs.readFileSync(path.join(a, 'note.txt'), 'utf8'), 'seen a');

    assert.deepEqual(results, [
      { sub_bin: 'transaction', amount: 5, workpiece_id: 'a', status: 'done' },
      { sub_bin: 'ignore', reason: 'noise', workpiece_id: 'b', status: 'done' },
      { workpiece_id: 'c', status: 'done' },
    ]);
    assert.deepEqual(counts, { done: 3, failed: 0, waiting: 0, sub_bins: { transaction: 1, ignore: 1 } });
    assert.deepEqual(attached, [{ a: 'done', b: 'done', c: 'done' }]);

    // Each sub-bin is marked, so a reader can tell one from a stray folder.
    for (const sub of ['transaction', 'ignore']) {
      const marker = path.join(bin('TST', 'output', sub), 'bin.json');
      assert.deepEqual(JSON.parse(fs.readFileSync(marker, 'utf8')).sub_bin, sub);
    }
    // The bin itself is not a sub-bin, so it carries no marker.
    assert.equal(fs.existsSync(path.join(bin('TST', 'output'), 'bin.json')), false);
  });

  it('fails a workpiece that throws and carries on with the rest', async () => {
    seed('a', 'b');
    const { eachWorkpiece, attached } = make();

    const { results, counts } = await eachWorkpiece(async (wp) => {
      if (wp.id === 'a') throw new Error('Empty document');
      return {};
    });

    assert.deepEqual(list('failed'), ['a']);
    assert.match(fs.readFileSync(path.join(bin('TST', 'failed'), 'a', 'error.txt'), 'utf8'), /Empty document/);
    assert.deepEqual(list('output'), ['b']);
    assert.deepEqual(results[0], { workpiece_id: 'a', status: 'failed', error: 'Empty document' });
    assert.deepEqual(counts, { done: 1, failed: 1, waiting: 0, sub_bins: {} });
    assert.deepEqual(attached, [{ a: 'failed', b: 'done' }]);
  });

  it('leaves a workpiece that waits in input, untouched and unreported', async () => {
    seed('a', 'b');
    const { eachWorkpiece, attached } = make();

    const { results, counts } = await eachWorkpiece(async (wp) => {
      wp.writeText('scratch.txt', 'x');
      if (wp.id === 'a') return { wait: 'no decision yet', label: 'Acme' };
      return { sub_bin: 'applied' };
    });

    assert.deepEqual(list('input'), ['a']);
    assert.deepEqual(fs.readdirSync(path.join(bin('TST', 'input'), 'a')).sort(), ['pointer.json']);
    assert.deepEqual(list('doing'), []);
    assert.deepEqual(list('output', 'applied'), ['b']);
    assert.deepEqual(results[0], { wait: 'no decision yet', label: 'Acme', workpiece_id: 'a', status: 'waiting' });
    assert.deepEqual(counts, { done: 1, failed: 0, waiting: 1, sub_bins: { applied: 1 } });
    assert.deepEqual(attached, [{ b: 'done' }]);
  });

  it('fails a workpiece whose wait has no reason', async () => {
    seed('a');
    const { eachWorkpiece } = make();
    const { counts } = await eachWorkpiece(async () => ({ wait: '' }));
    assert.equal(counts.failed, 1);
  });

  it('fails a workpiece whose sub_bin is not a folder name', async () => {
    seed('a');
    const { eachWorkpiece } = make();
    const { counts } = await eachWorkpiece(async () => ({ sub_bin: '../escape' }));
    assert.equal(counts.failed, 1);
    assert.deepEqual(list('failed'), ['a']);
  });

  it('on a StopError, stops the batch, leaves the rest in input, reports what finished and throws', async () => {
    seed('a', 'b', 'c');
    const { eachWorkpiece, attached } = make();

    await assert.rejects(
      eachWorkpiece(async (wp) => {
        if (wp.id === 'b') throw new StopError('Gmail token expired');
        return {};
      }),
      (err) => err instanceof StopError && err.message === 'Gmail token expired',
    );

    assert.deepEqual(list('input'), ['b', 'c']);
    assert.deepEqual(list('doing'), []);
    assert.deepEqual(list('failed'), []);
    assert.deepEqual(list('output'), ['a']);
    assert.deepEqual(attached, [{ a: 'done' }]);
  });

  it('runs at most concurrency workpieces at once', async () => {
    seed('a', 'b', 'c', 'd', 'e');
    const { eachWorkpiece } = make({ batch_size: 10, concurrency: 2 });
    let running = 0;
    let most = 0;
    await eachWorkpiece(async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return {};
    });
    assert.equal(most, 2);
  });

  it('logs to the workpiece with wp.log', async () => {
    seed('a');
    const { eachWorkpiece } = make();
    await eachWorkpiece(async (wp) => { wp.log('classified', { category: 'x' }); return {}; });
    const lines = fs.readFileSync(path.join(bin('TST', 'output'), 'a', 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => l.event), ['station_started', 'classified', 'station_complete']);
    assert.equal(lines[1].category, 'x');
    assert.equal(lines[1].wr, 'wr_1');
  });

  it('reports an empty map when input is empty', async () => {
    const { eachWorkpiece, attached } = make();
    const { results, counts } = await eachWorkpiece(async () => ({}));
    assert.deepEqual(results, []);
    assert.deepEqual(counts, { done: 0, failed: 0, waiting: 0, sub_bins: {} });
    assert.deepEqual(attached, [{}]);
  });

  it('refuses to run without batch_size or concurrency in the config', async () => {
    seed('a');
    await assert.rejects(make({ concurrency: 1 }).eachWorkpiece(async () => ({})), /\[TST\] ctx.eachWorkpiece needs config.batch_size/);
    await assert.rejects(make({ batch_size: 5 }).eachWorkpiece(async () => ({})), /needs config.concurrency/);
    assert.deepEqual(list('input'), ['a']);
  });
});
