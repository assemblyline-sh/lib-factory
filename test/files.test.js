import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { moveWorkpiece, listWorkpieces, listWorkpieceBatch, hasWorkpiece, isWorkpieceDir, isSubBinDir } from '../src/files.js';

let tmp_dir;

beforeEach(() => {
  tmp_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'files-'));
});

afterEach(() => {
  fs.rmSync(tmp_dir, { recursive: true, force: true });
});

function mkfile(rel_path, content = '') {
  const full = path.join(tmp_dir, rel_path);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

/** A workpiece folder: rel_path/pointer.json */
function mkworkpiece(rel_path) {
  mkfile(path.join(rel_path, 'pointer.json'), JSON.stringify({ workpiece_id: path.basename(rel_path) }));
}

function exists(rel_path) {
  return fs.existsSync(path.join(tmp_dir, rel_path));
}

function read(rel_path) {
  return fs.readFileSync(path.join(tmp_dir, rel_path), 'utf8');
}

function move(id) {
  fs.mkdirSync(path.join(tmp_dir, 'dst'), { recursive: true });
  moveWorkpiece(path.join(tmp_dir, 'src', id), path.join(tmp_dir, 'dst', id));
}

// ── isWorkpieceDir / listWorkpieces ──────────────────────────

describe('isWorkpieceDir', () => {
  it('is true for a folder with a pointer.json', () => {
    mkworkpiece('wp-1');
    assert.equal(isWorkpieceDir(path.join(tmp_dir, 'wp-1')), true);
  });

  it('is false for a folder without one', () => {
    mkfile('extract/wp-1/pointer.json', '{}');
    assert.equal(isWorkpieceDir(path.join(tmp_dir, 'extract')), false);
  });
});

describe('listWorkpieces', () => {
  it('lists workpieces sorted, skipping loose files, dot-folders and folders without a pointer', () => {
    mkworkpiece('bin/wp-2');
    mkworkpiece('bin/wp-1');
    mkworkpiece('bin/.hidden');
    mkfile('bin/stray.pdf');
    mkfile('bin/sub-bin/wp-3/pointer.json', '{}');

    assert.deepEqual(listWorkpieces(path.join(tmp_dir, 'bin')), ['wp-1', 'wp-2']);
  });

  it('returns [] for a missing bin', () => {
    assert.deepEqual(listWorkpieces(path.join(tmp_dir, 'nope')), []);
  });
});

describe('hasWorkpiece', () => {
  const has = rel => hasWorkpiece(path.join(tmp_dir, rel));

  it('is true when the first folder is a workpiece', () => {
    mkworkpiece('bin/wp-1');
    mkworkpiece('bin/wp-2');
    assert.equal(has('bin'), true);
  });

  it('is true when the only workpiece is not the first folder', () => {
    mkfile('bin/aaa-sub-bin/wp-1/pointer.json', '{}');
    mkfile('bin/bbb-sub-bin/wp-2/pointer.json', '{}');
    mkworkpiece('bin/zzz-wp');
    assert.equal(has('bin'), true);
  });

  it('is false for a bin holding sub-bins only', () => {
    mkfile('bin/extract/wp-1/pointer.json', '{}');
    mkfile('bin/split/wp-2/pointer.json', '{}');
    assert.equal(has('bin'), false);
  });

  it('is false for an empty bin', () => {
    fs.mkdirSync(path.join(tmp_dir, 'bin'), { recursive: true });
    assert.equal(has('bin'), false);
  });

  it('is false for a missing bin', () => {
    assert.equal(has('nope'), false);
  });

  it('ignores loose files and dot-folders', () => {
    mkfile('bin/stray.pdf');
    mkworkpiece('bin/.hidden');
    assert.equal(has('bin'), false);
  });

  it('agrees with listWorkpieces on the same bin', () => {
    mkworkpiece('bin/wp-2');
    mkworkpiece('bin/wp-1');
    mkfile('bin/stray.pdf');
    mkfile('bin/sub-bin/wp-3/pointer.json', '{}');
    const bin_dir = path.join(tmp_dir, 'bin');
    assert.equal(hasWorkpiece(bin_dir), listWorkpieces(bin_dir).length > 0);
  });
});

describe('isSubBinDir', () => {
  it('is true for a folder with a bin.json', () => {
    mkfile('bin/extract/bin.json', '{"sub_bin":"extract"}');
    assert.equal(isSubBinDir(path.join(tmp_dir, 'bin', 'extract')), true);
  });

  it('is true for an empty sub-bin, which nothing else can identify', () => {
    fs.mkdirSync(path.join(tmp_dir, 'bin', 'parked'), { recursive: true });
    assert.equal(isSubBinDir(path.join(tmp_dir, 'bin', 'parked')), false);
    mkfile('bin/parked/bin.json', '{"sub_bin":"parked"}');
    assert.equal(isSubBinDir(path.join(tmp_dir, 'bin', 'parked')), true);
  });

  it('is false for a workpiece', () => {
    mkworkpiece('bin/wp-1');
    assert.equal(isSubBinDir(path.join(tmp_dir, 'bin', 'wp-1')), false);
  });
});

describe('listWorkpieceBatch', () => {
  const batch = (rel, n) => listWorkpieceBatch(path.join(tmp_dir, rel), n);

  it('returns the first n workpieces in name order', () => {
    for (const id of ['wp-3', 'wp-1', 'wp-4', 'wp-2']) mkworkpiece(`bin/${id}`);
    assert.deepEqual(batch('bin', 2), ['wp-1', 'wp-2']);
  });

  it('agrees with listWorkpieces().slice() for every limit', () => {
    for (const id of ['wp-3', 'wp-1', 'wp-4', 'wp-2']) mkworkpiece(`bin/${id}`);
    mkfile('bin/stray.pdf');
    mkfile('bin/sub-bin/bin.json', '{}');
    mkworkpiece('bin/.hidden');
    const bin_dir = path.join(tmp_dir, 'bin');
    const all = listWorkpieces(bin_dir);
    for (const n of [1, 2, 3, 4, 5, 99]) {
      assert.deepEqual(listWorkpieceBatch(bin_dir, n), all.slice(0, n));
    }
  });

  it('skips sub-bins and strays that sort before the workpieces', () => {
    mkfile('bin/aaa-sub/bin.json', '{}');
    mkfile('bin/bbb-stray/notes.txt', 'x');
    mkworkpiece('bin/zzz-wp');
    assert.deepEqual(batch('bin', 2), ['zzz-wp']);
  });

  it('returns [] for a limit of zero, an empty bin and a missing bin', () => {
    mkworkpiece('bin/wp-1');
    assert.deepEqual(batch('bin', 0), []);
    fs.mkdirSync(path.join(tmp_dir, 'empty'), { recursive: true });
    assert.deepEqual(batch('empty', 5), []);
    assert.deepEqual(batch('nope', 5), []);
  });
});

// ── moveWorkpiece ────────────────────────────────────────────

describe('moveWorkpiece', () => {
  it('moves a workpiece with its contents', () => {
    mkworkpiece('src/wp-a');
    mkfile('src/wp-a/_pages/p1.pdf', 'pdf1');

    move('wp-a');

    assert.equal(read('dst/wp-a/_pages/p1.pdf'), 'pdf1');
    assert.ok(exists('dst/wp-a/pointer.json'));
    assert.ok(!exists('src/wp-a'));
  });

  it('merges into a workpiece that already exists in the target', () => {
    mkworkpiece('dst/wp');
    mkfile('dst/wp/_pages/p1.txt', 'text1');
    mkworkpiece('src/wp');
    mkfile('src/wp/_pages/p1.pdf', 'pdf1');
    mkfile('src/wp/sub2/c.txt', 'c');

    move('wp');

    assert.equal(read('dst/wp/_pages/p1.txt'), 'text1');
    assert.equal(read('dst/wp/_pages/p1.pdf'), 'pdf1');
    assert.equal(read('dst/wp/sub2/c.txt'), 'c');
    assert.ok(!exists('src/wp'));
  });
});
