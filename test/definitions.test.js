// @ts-check
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { loadDefinitions, resetDefinitions, stationsWithoutHandler } = await import('../src/definitions.js');

/** A fake orchestrator: /me, /lines?location= and /stations (two pages). */
let fail_next = 0;
/** @type {string[]} */
const requests = [];
const server = http.createServer((req, res) => {
  requests.push(req.url ?? '');
  const send = (/** @type {any} */ body, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (fail_next > 0) { fail_next--; return send({ error: { message: 'down' } }, 503); }
  const url = new URL(req.url ?? '', 'http://x');
  if (url.pathname === '/api/v1/me') return send({ data: { org: { id: 'org1', name: 'acme' } } });
  if (url.pathname === '/api/v1/lines') {
    const lines = [{ id: 'l1', code: 'EM', name: 'Email', location: 'box-1' }, { id: 'l2', code: 'VM', name: 'Voice', location: 'box-2' }];
    return send({ data: lines.filter((l) => l.location === url.searchParams.get('location')), page_context: { has_more: false } });
  }
  if (url.pathname === '/api/v1/stations') {
    const page = Number(url.searchParams.get('page'));
    const data = page === 1
      ? [{ id: 's0', short_code: 'EM0', line: 'EM' }, { id: 's9', short_code: 'VM1', line: 'VM' }]
      : [{ id: 's1', short_code: 'EM1', line: 'EM', conveyor: { from: 'EM0/output' } }];
    return send({ data, page_context: { has_more: page === 1 } });
  }
  send({}, 404);
});

let root = '';
before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  process.env.ORCHESTRATOR_URL = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
});
after(() => new Promise((r) => server.close(() => r(undefined))));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'definitions-'));
  process.env.FACTORY_LOCATION = 'box-1';
  resetDefinitions();
  requests.length = 0;
  mock.method(console, 'log', () => {});
  mock.method(console, 'warn', () => {});
  mock.method(console, 'error', () => {});
});
afterEach(() => {
  mock.restoreAll();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('loadDefinitions', () => {
  it("reads this location's lines and their stations, following pages, and writes .orchestrator/factory.json", async () => {
    const defs = await loadDefinitions({ root });
    assert.deepEqual(defs.lines.map((l) => l.code), ['EM']);
    assert.deepEqual(defs.stations.map((s) => s.short_code), ['EM0', 'EM1']);
    assert.deepEqual(defs.org, { id: 'org1', name: 'acme' });

    const file = JSON.parse(fs.readFileSync(path.join(root, '.orchestrator', 'factory.json'), 'utf8'));
    assert.equal(file.location, 'box-1');
    assert.equal(file.orchestrator_url, process.env.ORCHESTRATOR_URL);
    assert.deepEqual(file.stations.map((/** @type {any} */ s) => s.short_code), ['EM0', 'EM1']);
  });

  it('reads once per process', async () => {
    await loadDefinitions({ root });
    const count = requests.length;
    await loadDefinitions({ root });
    assert.equal(requests.length, count);
  });

  it('retries until the orchestrator answers', async () => {
    fail_next = 2;
    /** @type {number[]} */
    const waits = [];
    const defs = await loadDefinitions({ root, sleep: async (ms) => { waits.push(ms); } });
    assert.deepEqual(waits, [2000, 5000]);
    assert.equal(defs.stations.length, 2);
  });

  it('warns and carries on for a location with no lines, without listing stations', async () => {
    process.env.FACTORY_LOCATION = 'box-9';
    const defs = await loadDefinitions({ root });
    assert.deepEqual(defs.stations, []);
    assert.ok(!requests.some((r) => r.startsWith('/api/v1/stations')));
    assert.match(/** @type {any} */ (console.warn).mock.calls[0].arguments[0], /No lines at location 'box-9'/);
  });
});

describe('stationsWithoutHandler', () => {
  it('lists defined stations with no src/stations/<CODE>__ folder', () => {
    fs.mkdirSync(path.join(root, 'src', 'stations', 'EM0__fetch'), { recursive: true });
    assert.deepEqual(stationsWithoutHandler([{ id: 'a', short_code: 'EM0', line: 'EM', name: '' }, { id: 'b', short_code: 'EM5', line: 'EM', name: '' }], root), ['EM5']);
  });
});
