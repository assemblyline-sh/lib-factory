import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  listStationFiles,
  findStation,
  assertStationFormat,
} from '../../src/utils/orchestrator-files.js';

let root;

/**
 * @param {string} filename
 * @param {object} station
 */
function writeStation(filename, station) {
  const dir = path.join(root, '.orchestrator', 'stations');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), JSON.stringify(station));
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'orchestrator-files-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('listStationFiles', () => {
  it('is empty when there is no stations folder', () => {
    assert.deepEqual(listStationFiles(root), []);
  });

  it('reads every .json file, sorted by name', () => {
    writeStation('B1__b.json', { short_code: 'B1' });
    writeStation('A1__a.json', { short_code: 'A1' });
    fs.writeFileSync(path.join(root, '.orchestrator', 'stations', 'notes.txt'), 'x');
    assert.deepEqual(listStationFiles(root).map(({ station }) => station.short_code), ['A1', 'B1']);
  });
});

describe('findStation', () => {
  beforeEach(() => {
    writeStation('A1__greet.json', { id: 'st-a1', short_code: 'A1', config: {} });
    writeStation('st-b1__legacy.json', { id: 'st-b1', short_code: 'B1', config: {} });
  });

  it('finds by filename prefix', () => {
    assert.equal(findStation(root, 'A1')?.station.id, 'st-a1');
    assert.equal(findStation(root, 'st-b1')?.station.short_code, 'B1');
  });

  it('falls back to the id or short_code inside the file', () => {
    assert.equal(findStation(root, 'st-a1')?.station.short_code, 'A1');
    assert.equal(findStation(root, 'B1')?.station.id, 'st-b1');
  });

  it('is null when nothing matches; a prefix of a code is not a match', () => {
    assert.equal(findStation(root, 'A'), null);
    assert.equal(findStation(root, 'Z9'), null);
  });
});

describe('assertStationFormat', () => {
  it('accepts a station with config, and refuses one with steps', () => {
    assert.doesNotThrow(() => assertStationFormat({ short_code: 'A1', config: {} }, 'A1__a.json'));
    assert.throws(
      () => assertStationFormat({ short_code: 'A1', steps: [] }, 'A1__a.json'),
      /A1__a\.json: has "steps", the station file format before lib-factory 0\.41/,
    );
  });
});
