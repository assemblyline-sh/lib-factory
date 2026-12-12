// @ts-check
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixtureFactory, removeFixtureFactory } from './helpers/fixture-factory.js';
import { discoverStations } from '../src/discover-stations.js';
import { resetDefinitions } from '../src/definitions.js';

/**
 * startFactory against a fake orchestrator over real HTTP. The fake claims like the
 * real poll route: oldest pending run first, skipping station codes in X-Exclude-Stations.
 *
 * Each test imports a fresh copy of src/factory.js (query string) because the module
 * keeps session state. process.exit is mocked to throw, which ends startFactory.
 */

class Exit extends Error {
  /** @param {number} code */
  constructor(code) { super(`exit ${code}`); this.code = code; }
}

/** @returns {{ promise: Promise<void>, resolve: () => void }} */
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const until = async (/** @type {() => boolean} */ check, ms = 2000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/**
 * @param {Array<{ id: string, code: string, config?: object }>} runs - pending runs, oldest first
 * @param {any[]} [stations] - The stations `/api/v1/stations` returns, on one line `L` at the location
 */
function startFakeOrchestrator(runs, stations = []) {
  const queue = runs.map((r) => ({ ...r, status: 'pending' }));
  /** @type {Array<{ path: string, exclude_stations: string|null, session: string|null, body?: any }>} */
  const requests = [];
  let close_session = false;

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      const exclude_stations = /** @type {string|undefined} */ (req.headers['x-exclude-stations']) ?? null;
      const session = /** @type {string|undefined} */ (req.headers['x-factory-session']) ?? null;
      requests.push({ path: req.url || '', exclude_stations, session, body });
      const send = (/** @type {any} */ obj) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };

      if (req.url === '/api/factory/poll') {
        if (close_session) return send({ task: null, session_id: null, session_closed: true });
        const excluded = exclude_stations ? exclude_stations.split(',') : [];
        const next = queue.find((r) => r.status === 'pending' && !excluded.includes(r.code));
        if (!next) return send({ task: null, session_id: 'sess_1' });
        next.status = 'claimed';
        return send({
          task: {
            station: { code: next.code, config: next.config ?? {} },
            work_record: { id: next.id },
            org_id: 'org_a',
          },
          session_id: 'sess_1',
        });
      }
      if (req.url === '/api/factory/complete') {
        queue.find((r) => r.id === body.work_record_id).status = 'completed';
        return send({ success: true });
      }
      if (req.url === '/api/factory/failed') {
        queue.find((r) => r.id === body.work_record_id).status = 'failed';
        return send({ success: true });
      }
      if (req.url === '/api/factory/disconnect') return send({ success: true });
      if (req.url === '/api/v1/me') return send({ data: { org: 'org_a' } });
      if (req.url?.startsWith('/api/v1/lines')) {
        return send({ data: stations.length ? [{ code: 'L', location: 'laptop1' }] : [], page_context: { has_more: false } });
      }
      if (req.url?.startsWith('/api/v1/stations')) return send({ data: stations, page_context: { has_more: false } });
      if (req.url?.startsWith('/api/factory/attach-')) return send({ success: true });
      res.writeHead(404); res.end();
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = /** @type {import('node:net').AddressInfo} */ (server.address());
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        queue,
        requests,
        polls: () => requests.filter((r) => r.path === '/api/factory/poll'),
        closeSession: () => { close_session = true; },
        stop: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

let import_count = 0;
async function importFactory() {
  import_count++;
  return import(`../src/factory.js?instance=${import_count}`);
}

/**
 * Station handlers, as discoverStations returns them, that record when they start and
 * finish, and finish when the test says so.
 * @param {string[]} codes
 */
function gatedStations(codes) {
  /** @type {Record<string, { started: string[], configs: any[], running: number, max_running: number, gates: ReturnType<typeof deferred>[] }>} */
  const state = {};
  /** @type {Record<string, any>} */
  const stations = {};
  for (const code of codes) {
    const s = { started: [], configs: [], running: 0, max_running: 0, gates: [] };
    state[code] = s;
    stations[code] = {
      code,
      __isStationDefinition: true,
      execute: async (/** @type {any} */ config, /** @type {any} */ context) => {
        const gate = deferred();
        s.gates.push(gate);
        s.started.push(context.work_record.id);
        s.configs.push(config);
        s.running++;
        s.max_running = Math.max(s.max_running, s.running);
        await gate.promise;
        s.running--;
        return { ok: true };
      },
    };
  }
  return { state, stations };
}

const ENV_KEYS = ['ORCHESTRATOR_URL', 'ORCHESTRATOR_API_KEY', 'ORCHESTRATOR_API_SECRET', 'FACTORY_LOCATION', 'POLL_INTERVAL_MS'];
let saved_env;
let signal_listeners;
let fake;

beforeEach(() => {
  resetDefinitions();
  saved_env = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  signal_listeners = { SIGINT: process.listeners('SIGINT'), SIGTERM: process.listeners('SIGTERM') };
  mock.method(console, 'log', () => {});
  mock.method(console, 'error', () => {});
  mock.method(process, 'exit', (code) => { throw new Exit(code); });
});

afterEach(async () => {
  mock.restoreAll();
  for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
    for (const l of process.listeners(sig)) if (!signal_listeners[sig].includes(l)) process.removeListener(sig, l);
  }
  for (const k of ENV_KEYS) {
    if (saved_env[k] === undefined) delete process.env[k];
    else process.env[k] = saved_env[k];
  }
  if (fake) await fake.stop();
  fake = null;
});

/** @param {string} url */
function setEnv(url) {
  process.env.ORCHESTRATOR_URL = url;
  process.env.ORCHESTRATOR_API_KEY = 'key';
  process.env.ORCHESTRATOR_API_SECRET = 'secret';
  process.env.FACTORY_LOCATION = 'laptop1';
  process.env.POLL_INTERVAL_MS = '5';
}

describe('startFactory — stations run side by side, one run per station', () => {
  it('runs a second station while a long one is still running', async () => {
    fake = await startFakeOrchestrator([
      { id: 'wr_upload', code: 'AR2' },
      { id: 'wr_ingest', code: 'AR0' },
    ]);
    setEnv(fake.url);
    const { state, stations } = gatedStations(['AR2', 'AR0']);
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => state.AR0.started.length === 1);
    assert.equal(state.AR2.running, 1, 'the upload is still running');

    state.AR0.gates[0].resolve();
    await until(() => fake.queue.find((r) => r.id === 'wr_ingest').status === 'completed');
    assert.equal(fake.queue.find((r) => r.id === 'wr_upload').status, 'claimed');

    state.AR2.gates[0].resolve();
    await until(() => fake.queue.find((r) => r.id === 'wr_upload').status === 'completed');

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('runs the handler for the task\'s code with its config, and reports the output', async () => {
    fake = await startFakeOrchestrator([{ id: 'wr_1', code: 'EM1', config: { batch_size: 3 } }]);
    setEnv(fake.url);
    const { state, stations } = gatedStations(['EM1']);
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => state.EM1.started.length === 1);
    assert.deepEqual(state.EM1.configs[0], { batch_size: 3 });
    state.EM1.gates[0].resolve();
    await until(() => fake.queue[0].status === 'completed');
    const complete = fake.requests.find((r) => r.path === '/api/factory/complete');
    assert.deepEqual(complete.body, { work_record_id: 'wr_1', output: { ok: true } });

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('never runs a station twice at once, and sends its code on every poll', async () => {
    fake = await startFakeOrchestrator([
      { id: 'wr_1', code: 'VM3' },
      { id: 'wr_2', code: 'VM3' },
    ]);
    setEnv(fake.url);
    const { state, stations } = gatedStations(['VM3']);
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });
    const vm3 = state.VM3;

    await until(() => vm3.started.length === 1);
    const polls_before = fake.polls().length;
    await until(() => fake.polls().length >= polls_before + 3);
    assert.equal(vm3.started.length, 1, 'the second run waits');
    assert.equal(fake.queue.find((r) => r.id === 'wr_2').status, 'pending');
    assert.ok(fake.polls().slice(polls_before).every((p) => p.exclude_stations === 'VM3'));

    vm3.gates[0].resolve();
    await until(() => vm3.started.length === 2);
    assert.deepEqual(vm3.started, ['wr_1', 'wr_2']);
    vm3.gates[1].resolve();
    await until(() => fake.queue.every((r) => r.status === 'completed'));
    assert.equal(vm3.max_running, 1);

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('sends no exclusions while nothing runs', async () => {
    fake = await startFakeOrchestrator([]);
    setEnv(fake.url);
    const { startFactory } = await importFactory();
    const session = startFactory({ stations: {} });

    await until(() => fake.polls().length >= 2);
    assert.ok(fake.polls().every((p) => p.exclude_stations === null));

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('frees a station for the next run after it fails', async () => {
    fake = await startFakeOrchestrator([
      { id: 'wr_1', code: 'Y1' },
      { id: 'wr_2', code: 'Y1' },
    ]);
    setEnv(fake.url);
    let calls = 0;
    const stations = {
      Y1: {
        code: 'Y1',
        __isStationDefinition: true,
        execute: async () => {
          calls++;
          if (calls === 1) throw new Error('yt-dlp failed');
          return { ok: true };
        },
      },
    };
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => fake.queue.find((r) => r.id === 'wr_2').status === 'completed');
    assert.equal(fake.queue.find((r) => r.id === 'wr_1').status, 'failed');
    const failed = fake.requests.find((r) => r.path === '/api/factory/failed');
    assert.deepEqual(failed.body, { work_record_id: 'wr_1', error: 'yt-dlp failed', retryable: true });

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('fails a run whose station has no handler, without retry', async () => {
    fake = await startFakeOrchestrator([{ id: 'wr_1', code: 'ZZ9' }]);
    setEnv(fake.url);
    const { startFactory } = await importFactory();
    const session = startFactory({ stations: {} });

    await until(() => fake.queue[0].status === 'failed');
    const failed = fake.requests.find((r) => r.path === '/api/factory/failed');
    assert.deepEqual(failed.body, { work_record_id: 'wr_1', error: 'Unknown station: ZZ9', retryable: false });

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('refuses to start without stations', async () => {
    const { startFactory } = await importFactory();
    await assert.rejects(startFactory({}), /startFactory: pass stations/);
  });
});

describe('startFactory — stopping', () => {
  it('on SIGINT disconnects and exits while a run is in progress', async () => {
    fake = await startFakeOrchestrator([{ id: 'wr_upload', code: 'AR2' }]);
    setEnv(fake.url);
    const { state, stations } = gatedStations(['AR2']);
    const exited = deferred();
    const exit_mock = mock.method(process, 'exit', (code) => { exited.resolve(code); });
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => state.AR2.started.length === 1);
    process.emit('SIGINT');
    assert.equal(await exited.promise, 0);
    assert.equal(fake.requests.filter((r) => r.path === '/api/factory/disconnect').length, 1);

    // process.exit is mocked, so the loop is still polling: end it.
    exit_mock.mock.mockImplementation((code) => { throw new Exit(code); });
    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });
});

describe('startFactory — isolate: true runs the station in its own process', () => {
  /** @type {string} */
  let root;
  /** @type {string} */
  let cwd;
  beforeEach(() => {
    root = makeFixtureFactory();
    cwd = process.cwd();
    process.chdir(root);
  });
  afterEach(() => {
    process.chdir(cwd);
    removeFixtureFactory(root);
  });

  /** @param {string} folder @param {string} body */
  const writeStation = (folder, body) => {
    const dir = path.join(root, 'src', 'stations', folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'station.js'), `import { defineStation } from '@assemblyline/lib-factory';\n${body}\n`);
  };
  const discover = () => discoverStations(path.join(root, 'src', 'stations'));

  it("keeps the session polling and other stations running while an isolated station hogs the CPU", async () => {
    writeStation('HV1__heavy', `export default defineStation({
      code: 'HV1',
      isolate: true,
      execute: async () => {
        const end = Date.now() + 1500;
        while (Date.now() < end) {}
        return { pid: process.pid };
      },
    });`);
    fake = await startFakeOrchestrator([
      { id: 'wr_heavy', code: 'HV1' },
      { id: 'wr_light', code: 'A1', config: { name: 'Ada' } },
    ]);
    setEnv(fake.url);
    const stations = await discover();
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => fake.queue.find((r) => r.id === 'wr_light').status === 'completed', 1000);
    assert.equal(fake.queue.find((r) => r.id === 'wr_heavy').status, 'claimed', 'the heavy run is still going');

    await until(() => fake.queue.find((r) => r.id === 'wr_heavy').status === 'completed', 5000);
    const complete = fake.requests.find((r) => r.path === '/api/factory/complete' && r.body.work_record_id === 'wr_heavy');
    assert.notEqual(complete.body.output.pid, process.pid, 'it ran in another process');

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it('reports a crash in an isolated run as a retryable failure, and the session keeps going', async () => {
    writeStation('CR1__crash', `export default defineStation({
      code: 'CR1',
      isolate: true,
      execute: async () => { process.exit(3); },
    });`);
    fake = await startFakeOrchestrator([
      { id: 'wr_crash', code: 'CR1' },
      { id: 'wr_after', code: 'A1', config: { name: 'Ada' } },
    ]);
    setEnv(fake.url);
    const stations = await discover();
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => fake.queue.every((r) => r.status !== 'pending' && r.status !== 'claimed'), 5000);
    assert.equal(fake.queue.find((r) => r.id === 'wr_after').status, 'completed');
    const failed = fake.requests.find((r) => r.path === '/api/factory/failed');
    assert.deepEqual(failed.body, {
      work_record_id: 'wr_crash',
      error: 'Isolated run ended without a result (exit code 3)',
      retryable: true,
    });

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it("reports a thrown error with its message, as an in-process run does", async () => {
    writeStation('TH1__throw', `export default defineStation({
      code: 'TH1',
      isolate: true,
      execute: async () => { throw new Error('yt-dlp failed'); },
    });`);
    fake = await startFakeOrchestrator([{ id: 'wr_1', code: 'TH1' }]);
    setEnv(fake.url);
    const stations = await discover();
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => fake.queue[0].status === 'failed', 5000);
    const failed = fake.requests.find((r) => r.path === '/api/factory/failed');
    assert.deepEqual(failed.body, { work_record_id: 'wr_1', error: 'yt-dlp failed', retryable: true });

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });

  it("runs the station's handler with its config, and its attach calls carry the session id", async () => {
    writeStation('IS1__greet', `export default defineStation({
      code: 'IS1',
      isolate: true,
      execute: async (config, ctx) => {
        await ctx.attachReport('# Greeted ' + config.name);
        return { greeting: 'Hello, ' + config.name, work_record_id: ctx.work_record.id };
      },
    });`);
    fake = await startFakeOrchestrator([{ id: 'wr_1', code: 'IS1', config: { name: 'Ada' } }]);
    setEnv(fake.url);
    const stations = await discover();
    const { startFactory } = await importFactory();
    const session = startFactory({ stations });

    await until(() => fake.queue[0].status === 'completed', 5000);
    const complete = fake.requests.find((r) => r.path === '/api/factory/complete');
    assert.deepEqual(complete.body.output, { greeting: 'Hello, Ada', work_record_id: 'wr_1' });
    const attach = fake.requests.find((r) => r.path === '/api/factory/attach-report');
    assert.equal(attach.body.content, '# Greeted Ada');
    assert.equal(attach.session, 'sess_1');

    fake.closeSession();
    await assert.rejects(session, (e) => e instanceof Exit && e.code === 0);
  });
});

describe('startFactory — the pre-start check of outputs', () => {
  it('exits 1 before the first poll when a conveyor bin has no reader', async () => {
    fake = await startFakeOrchestrator([{ id: 'wr_1', code: 'A' }], [
      { short_code: 'A', line: 'L', conveyor: null, outputs: [{ bin: 'output/x', type: 'conveyor', description: 'x' }] },
    ]);
    setEnv(fake.url);
    const errors = /** @type {any} */ (console.error).mock;
    const { startFactory } = await importFactory();
    await assert.rejects(startFactory({ stations: {} }), (err) => err instanceof Exit && err.code === 1);
    assert.equal(fake.polls().length, 0);
    assert.ok(errors.calls.some((c) => /A\/output\/x is a conveyor bin, but no station takes from it/.test(c.arguments[0])));
  });

  it('starts when the outputs agree with the conveyors', async () => {
    fake = await startFakeOrchestrator([], [
      { short_code: 'A', line: 'L', conveyor: null, outputs: [{ bin: 'output/x', type: 'conveyor', description: 'x' }, { bin: 'output/y', type: 'end', description: 'y' }] },
      { short_code: 'B', line: 'L', conveyor: { from: 'A/output/x' }, outputs: null },
    ]);
    setEnv(fake.url);
    const { startFactory } = await importFactory();
    const session = startFactory({ stations: {} });
    await until(() => fake.polls().length > 0);
    fake.closeSession();
    await assert.rejects(session, (err) => err instanceof Exit && err.code === 0);
  });
});
