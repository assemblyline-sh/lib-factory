import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runStationLocally, isLocalRun, discoverFactoryStations } from '../src/local-run.js';
import { makeFixtureFactory, removeFixtureFactory } from './helpers/fixture-factory.js';

let root;
let original_cwd;
let original_fetch;
let fetch_calls;

beforeEach(() => {
  root = makeFixtureFactory();
  original_cwd = process.cwd();
  // attach* write relative to the cwd, as they do in a factory session.
  process.chdir(root);
  original_fetch = globalThis.fetch;
  fetch_calls = 0;
  globalThis.fetch = async () => {
    fetch_calls++;
    throw new Error('a local run must not call the orchestrator');
  };
  process.env.FIXTURE_SUFFIX = '!';
});

afterEach(() => {
  process.chdir(original_cwd);
  globalThis.fetch = original_fetch;
  delete process.env.FIXTURE_SUFFIX;
  removeFixtureFactory(root);
});

/** @param {string} rel */
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('isLocalRun', () => {
  it('is true only for local- ids', () => {
    assert.equal(isLocalRun('local-wr-1'), true);
    assert.equal(isLocalRun('wr_8f2k'), false);
  });
});

describe('discoverFactoryStations', () => {
  it("finds the factory's stations by code", async () => {
    const stations = await discoverFactoryStations(root);
    assert.deepEqual(Object.keys(stations).sort(), ['A1', 'B1', 'C1']);
  });
});

describe('runStationLocally', () => {
  it('runs a real station, saves its output and keeps attachments local', async () => {
    const { output, output_path, task } = await runStationLocally({ code: 'A1', config: { name: 'world' }, root });

    assert.equal(output.greeting, 'Hello, world');
    assert.equal(output.org_id, 'local');
    assert.ok(isLocalRun(output.work_record_id));
    assert.deepEqual(task.station, { code: 'A1', config: { name: 'world' } });
    assert.equal(output_path, path.join(root, 'temp', 'A1.json'));
    assert.deepEqual(JSON.parse(read('temp/A1.json')), output);

    const wr = path.join('temp', 'work_records', output.work_record_id);
    assert.equal(read(path.join(wr, 'Greeting.md')), 'Hello, world');
    assert.equal(read(path.join(wr, 'report.md')), '# Greeted world');
    assert.deepEqual(JSON.parse(read(path.join(wr, 'workpieces.json'))), { world: 'done' });
    assert.equal(fetch_calls, 0);
  });

  it('station code reads the env', async () => {
    const { output } = await runStationLocally({ code: 'B1', config: { text: 'hello, acme' }, root });
    assert.equal(output.shouted, 'HELLO, ACME!');
  });

  it('throws for an unknown station', async () => {
    await assert.rejects(runStationLocally({ code: 'ZZ9', root }), /Unknown station: ZZ9/);
  });
});
