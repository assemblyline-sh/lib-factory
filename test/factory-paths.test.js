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
  it('is not run by importing the lib', async () => {
    touch('temp/stations/EM0/intake-registry.jsonl');
    const cwd = process.cwd();
    process.chdir(root);
    try {
      await import(`../src/index.js?import-test`);
    } finally {
      process.chdir(cwd);
    }
    assert.ok(exists('temp/stations/EM0/intake-registry.jsonl'));
    assert.ok(!exists('.factory'));
  });

  it('moves temp/stations and temp/work_records into .factory/, and leaves the rest of temp/', () => {
    touch('temp/stations/EM0/intake-registry.jsonl');
    touch('temp/stations/EM1/done/em-1/pointer.json');
    touch('temp/work_records/wr_1/report.md');
    touch('temp/zoho-token.json');

    assert.deepEqual(moveOldRuntimeFolders(root), ['temp/stations', 'temp/work_records']);
    assert.ok(exists('.factory/stations/EM0/intake-registry.jsonl'));
    assert.ok(exists('.factory/stations/EM1/done/em-1/pointer.json'));
    assert.ok(exists('.factory/work_records/wr_1/report.md'));
    assert.ok(!exists('temp/stations'));
    assert.ok(!exists('temp/work_records'));
    assert.ok(exists('temp/zoho-token.json'));
  });

  it('moves the one that is there', () => {
    touch('temp/work_records/wr_1/report.md');
    assert.deepEqual(moveOldRuntimeFolders(root), ['temp/work_records']);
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

  it('merges into a .factory/stations that only holds empty folders, as station modules make on load', () => {
    touch('temp/stations/EM0/intake-registry.jsonl');
    touch('temp/stations/EM1/done/em-1/pointer.json');
    fs.mkdirSync(path.join(root, '.factory', 'stations', 'EM0', 'run'), { recursive: true });
    assert.deepEqual(moveOldRuntimeFolders(root), ['temp/stations/EM0', 'temp/stations/EM1']);
    assert.ok(exists('.factory/stations/EM0/intake-registry.jsonl'));
    assert.ok(exists('.factory/stations/EM1/done/em-1/pointer.json'));
    assert.ok(!exists('temp/stations'));
  });

  it('leaves an entry whose place in .factory/ holds files, and moves the rest', () => {
    touch('temp/stations/EM0/intake-registry.jsonl');
    touch('temp/stations/EM1/done/em-1/pointer.json');
    touch('.factory/stations/EM0/intake-registry.jsonl');
    assert.deepEqual(moveOldRuntimeFolders(root), ['temp/stations/EM1']);
    assert.ok(exists('temp/stations/EM0/intake-registry.jsonl'));
    assert.ok(exists('.factory/stations/EM1/done/em-1/pointer.json'));
  });
});
