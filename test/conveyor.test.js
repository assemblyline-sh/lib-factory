import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

let tmp_dir;

mock.module('../src/factoryPaths.js', {
  namedExports: {
    bin: (station, ...segments) => {
      const dir = path.join(tmp_dir, 'stations', station, ...segments);
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    },
    stationsDir: () => path.join(tmp_dir, 'stations'),
    FACTORY_DIR: '.factory',
    moveOldRuntimeFolders: () => [],
  },
});

const { conveyOnce, newestMtimeMs } = await import('../src/conveyor.js');

const HOUR_AGO = Date.now() / 1000 - 3600;

/**
 * Create a finished workpiece in a bin, with every file and folder dated an hour ago.
 *
 * @param {string} rel - e.g. `EM0/output/em-1`
 * @param {Record<string, string>} [files]
 */
function workpiece(rel, files = {}) {
  const dir = path.join(tmp_dir, 'stations', rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pointer.json'), '{}');
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  age(dir);
  return dir;
}

/** Date a folder and everything in it an hour ago. */
function age(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) age(full);
    else fs.utimesSync(full, HOUR_AGO, HOUR_AGO);
  }
  fs.utimesSync(dir, HOUR_AGO, HOUR_AGO);
}

const ls = (rel) => {
  const dir = path.join(tmp_dir, 'stations', rel);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};
const log = (rel) =>
  fs.readFileSync(path.join(tmp_dir, 'stations', rel, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

beforeEach(() => {
  tmp_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conveyor-'));
  mock.method(console, 'log', () => {});
  mock.method(console, 'error', () => {});
});

afterEach(() => {
  mock.restoreAll();
  fs.rmSync(tmp_dir, { recursive: true, force: true });
});

describe('conveyOnce', () => {
  it('moves every ready workpiece, with no batch size, and logs each on the workpiece', () => {
    for (let i = 1; i <= 150; i++) workpiece(`EM0/output/em-${String(i).padStart(3, '0')}`);

    const result = conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]);

    assert.equal(result.moved.length, 150);
    assert.deepEqual(ls('EM0/output'), []);
    assert.equal(ls('EM1/input').length, 150);
    const [entry] = log('EM1/input/em-001');
    assert.equal(entry.station, 'EM1');
    assert.equal(entry.event, 'conveyed');
    assert.equal(entry.from, 'EM0/output');
    assert.equal('wr' in entry, false);
  });

  it('takes from a sub-bin and leaves the other sub-bins alone', () => {
    workpiece('EM1/output/transaction/em-1');
    workpiece('EM1/output/ignore/em-2');

    conveyOnce([{ station: 'EM2', from: ['EM1/output/transaction'] }]);

    assert.deepEqual(ls('EM2/input'), ['em-1']);
    assert.deepEqual(ls('EM1/output/ignore'), ['em-2']);
  });

  it('takes from several bins (JB1)', () => {
    workpiece('JB0a/output/a-1');
    workpiece('JB0b/output/b-1');
    workpiece('JB0c/output/c-1');

    const result = conveyOnce([{ station: 'JB1', from: ['JB0a/output', 'JB0b/output', 'JB0c/output', 'JB0d/output'] }]);

    assert.deepEqual(ls('JB1/input'), ['a-1', 'b-1', 'c-1']);
    assert.deepEqual(result.moved.map((m) => m.from), ['JB0a/output', 'JB0b/output', 'JB0c/output']);
  });

  it('moves only workpieces: loose files, dot-folders and folders without a pointer stay', () => {
    workpiece('EM0/output/em-1');
    fs.writeFileSync(path.join(tmp_dir, 'stations/EM0/output/notes.txt'), '');
    fs.mkdirSync(path.join(tmp_dir, 'stations/EM0/output/.em-2'));
    fs.writeFileSync(path.join(tmp_dir, 'stations/EM0/output/.em-2/pointer.json'), '{}');
    fs.mkdirSync(path.join(tmp_dir, 'stations/EM0/output/transaction'));

    conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]);

    assert.deepEqual(ls('EM1/input'), ['em-1']);
    assert.deepEqual(ls('EM0/output'), ['.em-2', 'notes.txt', 'transaction']);
  });

  describe('the settle guard', () => {
    it('leaves a workpiece whose folder changed in the last few seconds, and takes it later', () => {
      const dir = workpiece('EM0/output/em-1');
      fs.writeFileSync(path.join(dir, 'body.md'), 'still being written');

      const now = Date.now();
      const first = conveyOnce([{ station: 'EM1', from: ['EM0/output'] }], { now });
      assert.equal(first.settling.length, 1);
      assert.deepEqual(ls('EM1/input'), []);

      const later = conveyOnce([{ station: 'EM1', from: ['EM0/output'] }], { now: now + 6000 });
      assert.equal(later.moved.length, 1);
      assert.deepEqual(ls('EM1/input/em-1'), ['body.md', 'log.jsonl', 'pointer.json']);
    });

    it('sees a change deep inside the workpiece', () => {
      const dir = workpiece('EM0/output/em-1', { 'pages/1/page.png': 'x' });
      fs.writeFileSync(path.join(dir, 'pages/1/page.png'), 'y');

      assert.equal(conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]).settling.length, 1);
      assert.ok(newestMtimeMs(dir) > HOUR_AGO * 1000 + 1000);
    });

    it('can be turned off', () => {
      const dir = workpiece('EM0/output/em-1');
      fs.writeFileSync(path.join(dir, 'body.md'), 'new');

      assert.equal(conveyOnce([{ station: 'EM1', from: ['EM0/output'] }], { settle_ms: 0 }).moved.length, 1);
    });
  });

  it('merges into a workpiece of the same id already in input', () => {
    workpiece('EM1/input/em-1', { 'a.txt': 'a' });
    workpiece('EM0/output/em-1', { 'b.txt': 'b' });

    conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]);

    assert.deepEqual(ls('EM1/input/em-1'), ['a.txt', 'b.txt', 'log.jsonl', 'pointer.json']);
    assert.deepEqual(ls('EM0/output'), []);
  });

  it('carries on past a workpiece that fails to move, and logs the failure on it', () => {
    workpiece('EM0/output/em-1');
    workpiece('EM0/output/em-2');
    workpiece('EM0/output/em-3');
    // em-2 can't merge: the target holds a file where a folder must go.
    fs.mkdirSync(path.join(tmp_dir, 'stations/EM1/input'), { recursive: true });
    fs.writeFileSync(path.join(tmp_dir, 'stations/EM1/input/em-2'), 'not a folder');

    const result = conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]);

    assert.deepEqual(result.moved.map((m) => m.workpiece_id), ['em-1', 'em-3']);
    assert.deepEqual(result.failed.map((f) => f.workpiece_id), ['em-2']);
    assert.deepEqual(ls('EM0/output'), ['em-2']);
    assert.equal(log('EM0/output/em-2').at(-1).event, 'convey_failed');
  });

  it('skips a workpiece that vanished between listing and moving', () => {
    workpiece('EM0/output/em-1');
    workpiece('EM0/output/em-2');
    // Another process takes em-1 just as the conveyor reaches it.
    const real_rm = fs.rmSync;
    const stat = mock.method(fs, 'statSync', function (p, ...rest) {
      if (String(p).endsWith('em-1')) {
        stat.mock.restore();
        real_rm(p, { recursive: true });
      }
      return fs.statSync(p, ...rest);
    });

    const result = conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]);

    assert.deepEqual(result.moved.map((m) => m.workpiece_id), ['em-2']);
    assert.deepEqual(result.failed, []);
  });

  it('does nothing when there is nothing to move', () => {
    const result = conveyOnce([{ station: 'EM1', from: ['EM0/output'] }]);
    assert.deepEqual(result, { moved: [], settling: [], failed: [] });
  });
});
