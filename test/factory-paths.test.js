// @ts-check
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { moveOldRuntimeFolders } = await import('../src/factoryPaths.js');

/** @type {string} */
let root;

/** @param {string} rel */
const touch = (rel) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), '{}');
};
/** @param {string} rel */
const exists = (rel) => fs.existsSync(path.join(root, rel));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-factory-paths-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('moveOldRuntimeFolders', () => {
  it('moves temp/stations and temp/work_records into .factory/, and leaves the rest of temp/', () => {
    touch('temp/stations/EM0/intake-registry.jsonl');
    touch('temp/stations/EM1/done/em-1/pointer.json');
    touch('temp/work_records/wr_1/report.md');
    touch('temp/zoho-token.json');

    assert.deepEqual(moveOldRuntimeFolders(root), ['stations', 'work_records']);
    assert.ok(exists('.factory/stations/EM0/intake-registry.jsonl'));
    assert.ok(exists('.factory/stations/EM1/done/em-1/pointer.json'));
    assert.ok(exists('.factory/work_records/wr_1/report.md'));
    assert.ok(!exists('temp/stations'));
    assert.ok(!exists('temp/work_records'));
    assert.ok(exists('temp/zoho-token.json'));
  });

  it('moves the one that is there', () => {
    touch('temp/work_records/wr_1/report.md');
    assert.deepEqual(moveOldRuntimeFolders(root), ['work_records']);
    assert.ok(exists('.factory/work_records/wr_1/report.md'));
  });

  it('does nothing on a new factory, or one already moved', () => {
    assert.deepEqual(moveOldRuntimeFolders(root), []);
    assert.ok(!exists('.factory'));
    touch('temp/stations/EM0/intake-registry.jsonl');
    moveOldRuntimeFolders(root);
    assert.deepEqual(moveOldRuntimeFolders(root), []);
    assert.ok(exists('.factory/stations/EM0/intake-registry.jsonl'));
  });

  it('leaves both in place when .factory/ already has the folder', () => {
    touch('temp/stations/EM0/intake-registry.jsonl');
    touch('.factory/stations/EM1/input/em-2/pointer.json');
    assert.deepEqual(moveOldRuntimeFolders(root), []);
    assert.ok(exists('temp/stations/EM0/intake-registry.jsonl'));
    assert.ok(!exists('.factory/stations/EM0'));
  });
});
