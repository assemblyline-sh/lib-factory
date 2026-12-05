import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixtureFactory, removeFixtureFactory, REPO_ROOT } from './helpers/fixture-factory.js';

const BIN = path.join(REPO_ROOT, 'bin', 'factory.js');
let root;

/** The fixture's stations as the orchestrator holds them: `factory stations run` reads them from it. */
const DEFINED = {
  A1: { id: 'st-a1', short_code: 'A1', line: 'A', name: 'greet', config: { name: 'station' }, conveyor: null },
  B1: { id: 'st-b1', short_code: 'B1', line: 'A', name: 'shout', config: { text: 'hello, world' }, conveyor: null },
  C1: { id: 'st-c1', short_code: 'C1', line: 'A', name: 'count', config: { label: 'items' }, conveyor: { from: 'A1/output' } },
};
let orchestrator_url = '';
/** @type {http.Server} */
let server;

before(async () => {
  server = http.createServer((req, res) => {
    const code = decodeURIComponent((req.url ?? '').replace('/api/v1/stations/', ''));
    const station = DEFINED[code];
    res.writeHead(station ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(station ? { data: station } : { error: { message: 'Station not found' } }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  orchestrator_url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
});

after(() => new Promise((r) => server.close(() => r(undefined))));

beforeEach(() => {
  root = makeFixtureFactory();
});

afterEach(() => {
  removeFixtureFactory(root);
});

/**
 * Run `factory <args>` in a directory, with no terminal and no FIXTURE_SUFFIX in the
 * environment (so it can only come from the factory's .env).
 *
 * @param {string[]} args
 * @param {string} [cwd]
 * @returns {Promise<{ code: number|null, stdout: string, stderr: string }>}
 */
function factory(args, cwd = root) {
  const env = { ...process.env, ORCHESTRATOR_URL: orchestrator_url };
  delete env.FIXTURE_SUFFIX;
  const child = spawn(process.execPath, [BIN, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (c) => { stdout += c; });
  child.stderr.on('data', (c) => { stderr += c; });
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, stdout, stderr })));
}

/** @param {string} rel */
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

describe('factory --version / --help', () => {
  it('prints the lib-factory version', async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const { code, stdout } = await factory(['--version']);
    assert.equal(code, 0);
    assert.equal(stdout.trim(), pkg.version);
  });

  it('prints usage with --help, and exits 1 with no command', async () => {
    const { stdout } = await factory(['--help']);
    assert.match(stdout, /factory stations run <CODE>/);
    assert.doesNotMatch(stdout, /steps/);
    assert.equal((await factory([])).code, 1);
  });

  it('rejects an unknown command or option, and the steps commands', async () => {
    assert.equal((await factory(['lines', 'status'])).code, 1);
    assert.match((await factory(['steps', 'list'])).stderr, /Unknown command: steps list/);
    const { code, stderr } = await factory(['stations', 'list', '--bogus']);
    assert.equal(code, 1);
    assert.match(stderr, /Unknown option '--bogus'/);
  });

  it('moves the bins and work records of an older lib into .factory/ first', async () => {
    const old = path.join(root, 'temp', 'stations', 'A1', 'output', 'wp-old');
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, 'pointer.json'), '{}');
    const { code, stdout } = await factory(['stations', 'list']);
    assert.equal(code, 0);
    assert.match(stdout, /Moved temp\/stations to \.factory\/stations/);
    assert.ok(fs.existsSync(path.join(root, '.factory', 'stations', 'A1', 'output', 'wp-old', 'pointer.json')));
    assert.ok(!fs.existsSync(path.join(root, 'temp', 'stations')));
  });

  it('refuses outside a factory repo', async () => {
    const { code, stderr } = await factory(['stations', 'list'], path.join(root, 'src'));
    assert.equal(code, 1);
    assert.match(stderr, /No src\/stations\//);
  });
});

describe('factory stations list', () => {
  it("lists the factory's stations, not their helpers", async () => {
    const { code, stdout } = await factory(['stations', 'list']);
    assert.equal(code, 0);
    assert.match(stdout, /A1\s+A1__greet\/station\.js/);
    assert.match(stdout, /C1\s+C1__count\/station\.js/);
    assert.doesNotMatch(stdout, /describe/);
    assert.match(stdout, /Total: 3 stations/);
  });
});

describe('factory stations run', () => {
  /** @param {string} id */
  const seedUpstream = (id) => {
    const dir = path.join(root, '.factory', 'stations', 'A1', 'output', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pointer.json'), '{}');
  };

  it('conveys first, then runs with the station config from the Orchestrator and --set, loading the .env', async () => {
    seedUpstream('wp1');
    seedUpstream('wp2');
    const { code, stdout, stderr } = await factory(['stations', 'run', 'C1', '--set', 'batch_size=2']);
    assert.equal(code, 0, stderr);
    assert.match(stdout, /Config: orchestrator\n   --set batch_size=2/);
    assert.match(stdout, /Conveyed: 2 into C1\/input/);
    assert.deepEqual(readJson('.factory/runs/C1.json'), { count: 2, label: 'items', batch_size: 2, suffix: '!' });
    assert.ok(fs.existsSync(path.join(root, '.factory', 'stations', 'C1', 'input', 'wp1', 'log.jsonl')), 'the move is logged');
    assert.equal(fs.readdirSync(path.join(root, '.factory', 'stations', 'A1', 'output')).length, 0);
  });

  it('keeps the report local', async () => {
    const { code } = await factory(['stations', 'run', 'C1']);
    assert.equal(code, 0);
    const wr = fs.readdirSync(path.join(root, '.factory', 'work_records'));
    assert.equal(wr.length, 1);
    assert.match(wr[0], /^local-wr-/);
    assert.equal(fs.readFileSync(path.join(root, '.factory', 'work_records', wr[0], 'report.md'), 'utf8'), '0 items in input');
  });

  it('fails the config check with --empty when the schema needs a key', async () => {
    const { code, stderr } = await factory(['stations', 'run', 'C1', '--empty']);
    assert.equal(code, 1);
    assert.match(stderr, /\[C1\] Invalid config:\n  - label/);
  });

  it('exits 1 for an unknown station or a missing code', async () => {
    assert.match((await factory(['stations', 'run', 'ZZ9'])).stderr, /Unknown station: ZZ9/);
    assert.match((await factory(['stations', 'run'])).stderr, /Missing station code/);
  });
  it('writes attachments under .factory/work_records and never reaches the orchestrator', async () => {
    const { code, stderr } = await factory(['stations', 'run', 'A1']);
    assert.equal(code, 0, stderr);
    const { work_record_id, greeting } = readJson('.factory/runs/A1.json');
    assert.equal(greeting, 'Hello, station');
    assert.match(work_record_id, /^local-wr-/);
    const wr = path.join(root, '.factory', 'work_records', work_record_id);
    assert.deepEqual(fs.readdirSync(wr).sort(), ['Greeting.md', 'report.md']);
  });

  it('runs with --empty, and --set adds keys to it', async () => {
    const { code, stdout } = await factory(['stations', 'run', 'A1', '--empty']);
    assert.equal(code, 0);
    assert.match(stdout, /Config: empty/);
    assert.equal(readJson('.factory/runs/A1.json').greeting, 'Hello, undefined');

    const set = await factory(['stations', 'run', 'A1', '--empty', '--set', 'name=7', '--set', 'name=acme']);
    assert.equal(set.code, 0, set.stderr);
    assert.equal(readJson('.factory/runs/A1.json').greeting, 'Hello, acme');
  });

  it('exits 1 for a --set without =', async () => {
    const { code, stderr } = await factory(['stations', 'run', 'A1', '--set', 'name']);
    assert.equal(code, 1);
    assert.match(stderr, /--set needs key=value, got: name/);
  });

  it('exits 1 when the station throws, and saves no output', async () => {
    fs.mkdirSync(path.join(root, 'src', 'stations', 'Z1__fail'));
    fs.writeFileSync(
      path.join(root, 'src', 'stations', 'Z1__fail', 'station.js'),
      "import { defineStation } from '@assemblyline/lib-factory';\n" +
        "export default defineStation({ code: 'Z1', execute: async () => { throw new Error('boom'); } });\n",
    );
    const { code, stderr } = await factory(['stations', 'run', 'Z1', '--empty']);
    assert.equal(code, 1);
    assert.match(stderr, /boom/);
    assert.equal(fs.existsSync(path.join(root, '.factory', 'runs', 'Z1.json')), false);
  });

  it('exits 1 for a station the orchestrator does not define', async () => {
    fs.mkdirSync(path.join(root, 'src', 'stations', 'D1__new'));
    fs.writeFileSync(
      path.join(root, 'src', 'stations', 'D1__new', 'station.js'),
      "import { defineStation } from '@assemblyline/lib-factory';\n" +
        "export default defineStation({ code: 'D1', execute: async () => ({}) });\n",
    );
    const { code, stderr } = await factory(['stations', 'run', 'D1']);
    assert.equal(code, 1);
    assert.match(stderr, /D1 is not defined in the orchestrator/);
  });
});

describe('parseSets', () => {
  it('reads each value as JSON, else as text', async () => {
    const { parseSets } = await import('../src/cli/run-station.js');
    assert.deepEqual(parseSets(['dry_run=true', 'batch_size=2', 'name="7"', 'month=2026-10', 'ids=[1,2]', 'note=a=b']), {
      dry_run: true,
      batch_size: 2,
      name: '7',
      month: '2026-10',
      ids: [1, 2],
      note: 'a=b',
    });
    assert.deepEqual(parseSets(), {});
    assert.throws(() => parseSets(['=x']), /--set needs key=value, got: =x/);
  });
});
