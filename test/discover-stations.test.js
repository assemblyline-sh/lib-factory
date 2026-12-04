import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeFixtureFactory, removeFixtureFactory } from './helpers/fixture-factory.js';
import { discoverStations } from '../src/discover-stations.js';
import { defineStation, isStationDefinition, createStationHandler } from '../src/define-station.js';
import { z } from 'zod';

let root;
beforeEach(() => { root = makeFixtureFactory(); });
afterEach(() => { removeFixtureFactory(root); });

/** @param {string} folder @param {string} body */
const writeStation = (folder, body) => {
  const dir = path.join(root, 'src', 'stations', folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'station.js'), body);
};

describe('discoverStations', () => {
  it('finds station.js in each folder, keyed by code, and skips helpers', async () => {
    const stations = await discoverStations(path.join(root, 'src', 'stations'));
    assert.deepEqual(Object.keys(stations), ['A1', 'B1', 'C1']);
    assert.equal(stations.C1._file, path.join('C1__count', 'station.js'));
    assert.equal(stations.C1._path, path.join(root, 'src', 'stations', 'C1__count', 'station.js'));
  });

  it('accepts a file URL', async () => {
    const url = new URL(`file://${path.join(root, 'src', 'stations')}/`);
    assert.deepEqual(Object.keys(await discoverStations(url)), ['A1', 'B1', 'C1']);
  });

  it('is empty when there is no stations folder', async () => {
    assert.deepEqual(await discoverStations(path.join(root, 'nowhere')), {});
  });

  it("refuses a handler whose code doesn't match its folder", async () => {
    writeStation('D1__copy', "import { defineStation } from '@assemblyline/lib-factory';\nexport default defineStation({ code: 'D2', execute: async () => ({}) });\n");
    await assert.rejects(discoverStations(path.join(root, 'src', 'stations')), /code 'D2' doesn't match its folder 'D1__copy'/);
  });

  it('refuses a station.js that is not defineStation', async () => {
    writeStation('D1__bad', 'export default { code: "D1" };\n');
    await assert.rejects(discoverStations(path.join(root, 'src', 'stations')), /not defineStation/);
  });

  it('skips a disabled station', async () => {
    writeStation('D1__off', "import { defineStation } from '@assemblyline/lib-factory';\nexport default defineStation({ code: 'D1', enabled: false, execute: async () => ({}) });\n");
    assert.deepEqual(Object.keys(await discoverStations(path.join(root, 'src', 'stations'))), ['A1', 'B1', 'C1']);
  });
});

describe('defineStation and createStationHandler', () => {
  it('requires code and execute', () => {
    assert.throws(() => defineStation(/** @type {any} */ ({ execute: async () => ({}) })), /code is required/);
    assert.throws(() => defineStation(/** @type {any} */ ({ code: 'X1' })), /execute must be a function/);
    assert.ok(isStationDefinition(defineStation({ code: 'X1', execute: async () => ({}) })));
  });

  it('runs in-process unless the station sets isolate', () => {
    assert.equal(defineStation({ code: 'X1', execute: async () => ({}) }).isolate, false);
    assert.equal(defineStation({ code: 'X1', isolate: true, execute: async () => ({}) }).isolate, true);
  });

  it('validates the config, applies defaults and passes the context', async () => {
    const seen = [];
    const handler = createStationHandler(defineStation({
      code: 'X1',
      configSchema: z.object({ n: z.number().default(3) }),
      execute: async (config, context) => { seen.push({ config, context }); return { ok: true }; },
    }));
    const output = await handler(/** @type {any} */ ({
      org_id: 'o', work_record: { id: 'wr' }, station: { code: 'X1', config: {} },
    }));
    assert.deepEqual(output, { ok: true });
    const { config, context } = seen[0];
    assert.deepEqual(config, { n: 3 });
    assert.deepEqual(context.work_record, { id: 'wr' });
    assert.equal(context.org_id, 'o');
    assert.deepEqual(context.station, { code: 'X1' });
  });

  it("binds the context's attach calls to the run's work record", async () => {
    const original_fetch = globalThis.fetch;
    /** @type {{ url: string, body: any }[]} */
    const posts = [];
    globalThis.fetch = /** @type {any} */ (async (url, init) => {
      posts.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response('{}', { status: 200 });
    });
    const cwd = process.cwd();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-factory-ctx-'));
    process.chdir(dir);
    try {
      const handler = createStationHandler(defineStation({
        code: 'X1',
        execute: async (_config, ctx) => {
          await ctx.attachDocument('Notes', '# notes');
          await ctx.attachReport('# report');
          return {};
        },
      }));
      await handler(/** @type {any} */ ({ org_id: 'o', work_record: { id: 'wr_9' }, station: { code: 'X1', config: {} } }));
    } finally {
      process.chdir(cwd);
      globalThis.fetch = original_fetch;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.deepEqual(posts.map((p) => [p.url.split('/api/factory/')[1], p.body.work_record_id]), [
      ['attach-document', 'wr_9'],
      ['attach-report', 'wr_9'],
    ]);
  });

  it('ignores a step in the task: the config is the station\'s', async () => {
    const handler = createStationHandler(defineStation({ code: 'X1', execute: async (config) => config }));
    assert.deepEqual(await handler(/** @type {any} */ ({ work_record: { id: 'wr' }, step: { slug: 's', config: { a: 1 } } })), {});
  });

  it('throws on a config the schema refuses', async () => {
    const handler = createStationHandler(defineStation({ code: 'X1', configSchema: z.object({ n: z.number() }), execute: async () => ({}) }));
    await assert.rejects(handler(/** @type {any} */ ({ work_record: { id: 'wr' }, station: { code: 'X1', config: { n: 'x' } } })), /\[X1\] Invalid config:\n  - n:/);
  });
});
