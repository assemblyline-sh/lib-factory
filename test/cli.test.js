import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixtureFactory, removeFixtureFactory, REPO_ROOT } from './helpers/fixture-factory.js';

const BIN = path.join(REPO_ROOT, 'bin', 'factory.js');
let root;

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
 */
function factory(args, cwd = root) {
  const env = { ...process.env, ORCHESTRATOR_URL: 'http://127.0.0.1:9' };
  delete env.FIXTURE_SUFFIX;
  const result = spawnSync(process.execPath, [BIN, ...args], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** @param {string} rel */
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

describe('factory --version / --help', () => {
  it('prints the lib-factory version', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const { code, stdout } = factory(['--version']);
    assert.equal(code, 0);
    assert.equal(stdout.trim(), pkg.version);
  });

  it('prints usage with --help, and exits 1 with no command', () => {
    const { stdout } = factory(['--help']);
    assert.match(stdout, /factory stations run <CODE>/);
    assert.doesNotMatch(stdout, /steps/);
    assert.equal(factory([]).code, 1);
  });

  it('rejects an unknown command or option, and the steps commands', () => {
    assert.equal(factory(['lines', 'status']).code, 1);
    assert.match(factory(['steps', 'list']).stderr, /Unknown command: steps list/);
    const { code, stderr } = factory(['stations', 'list', '--bogus']);
    assert.equal(code, 1);
    assert.match(stderr, /Unknown option '--bogus'/);
  });

  it('refuses outside a factory repo', () => {
    const { code, stderr } = factory(['stations', 'list'], path.join(root, 'src'));
    assert.equal(code, 1);
    assert.match(stderr, /No src\/stations\//);
  });
});

describe('factory stations list', () => {
  it("lists the factory's stations, not their helpers", () => {
    const { code, stdout } = factory(['stations', 'list']);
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
    const dir = path.join(root, 'temp', 'stations', 'A1', 'output', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pointer.json'), '{}');
  };

  it('conveys first, then runs with the station file config and --set, loading the .env', () => {
    seedUpstream('wp1');
    seedUpstream('wp2');
    const { code, stdout, stderr } = factory(['stations', 'run', 'C1', '--set', 'batch_size=2']);
    assert.equal(code, 0, stderr);
    assert.match(stdout, /Config: station file: C1__count\.json\n   --set batch_size=2/);
    assert.match(stdout, /Conveyed: 2 into C1\/input/);
    assert.deepEqual(readJson('temp/C1.json'), { count: 2, label: 'items', batch_size: 2, suffix: '!' });
    assert.ok(fs.existsSync(path.join(root, 'temp', 'stations', 'C1', 'input', 'wp1', 'log.jsonl')), 'the move is logged');
    assert.equal(fs.readdirSync(path.join(root, 'temp', 'stations', 'A1', 'output')).length, 0);
  });

  it('keeps the report local', () => {
    const { code } = factory(['stations', 'run', 'C1']);
    assert.equal(code, 0);
    const wr = fs.readdirSync(path.join(root, 'temp', 'work_records'));
    assert.equal(wr.length, 1);
    assert.match(wr[0], /^local-wr-/);
    assert.equal(fs.readFileSync(path.join(root, 'temp', 'work_records', wr[0], 'report.md'), 'utf8'), '0 items in input');
  });

  it('fails the config check with --empty when the schema needs a key', () => {
    const { code, stderr } = factory(['stations', 'run', 'C1', '--empty']);
    assert.equal(code, 1);
    assert.match(stderr, /\[C1\] Invalid config:\n  - label/);
  });

  it('exits 1 for an unknown station or a missing code', () => {
    assert.match(factory(['stations', 'run', 'ZZ9']).stderr, /Unknown station: ZZ9/);
    assert.match(factory(['stations', 'run']).stderr, /Missing station code/);
  });
  it('writes attachments under temp/work_records and never reaches the orchestrator', () => {
    const { code, stderr } = factory(['stations', 'run', 'A1']);
    assert.equal(code, 0, stderr);
    const { work_record_id, greeting } = readJson('temp/A1.json');
    assert.equal(greeting, 'Hello, station');
    assert.match(work_record_id, /^local-wr-/);
    const wr = path.join(root, 'temp', 'work_records', work_record_id);
    assert.deepEqual(fs.readdirSync(wr).sort(), ['Greeting.md', 'report.md', 'workpieces.json']);
  });

  it('runs with --empty, and --set adds keys to it', () => {
    const { code, stdout } = factory(['stations', 'run', 'A1', '--empty']);
    assert.equal(code, 0);
    assert.match(stdout, /Config: empty/);
    assert.equal(readJson('temp/A1.json').greeting, 'Hello, undefined');

    const set = factory(['stations', 'run', 'A1', '--empty', '--set', 'name=7', '--set', 'name=acme']);
    assert.equal(set.code, 0, set.stderr);
    assert.equal(readJson('temp/A1.json').greeting, 'Hello, acme');
  });

  it('exits 1 for a --set without =', () => {
    const { code, stderr } = factory(['stations', 'run', 'A1', '--set', 'name']);
    assert.equal(code, 1);
    assert.match(stderr, /--set needs key=value, got: name/);
  });

  it('exits 1 when the station throws, and saves no output', () => {
    fs.mkdirSync(path.join(root, 'src', 'stations', 'Z1__fail'));
    fs.writeFileSync(
      path.join(root, 'src', 'stations', 'Z1__fail', 'station.js'),
      "import { defineStation } from '@assemblyline/lib-factory';\n" +
        "export default defineStation({ code: 'Z1', execute: async () => { throw new Error('boom'); } });\n",
    );
    const { code, stderr } = factory(['stations', 'run', 'Z1', '--empty']);
    assert.equal(code, 1);
    assert.match(stderr, /boom/);
    assert.equal(fs.existsSync(path.join(root, 'temp', 'Z1.json')), false);
  });

  it('refuses a station file from before 0.41, with steps in place of config', () => {
    const file = path.join(root, '.orchestrator', 'stations', 'A1__greet.json');
    const station = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete station.config;
    station.steps = [{ slug: 'A1_01_greet', config: { name: 'station' } }];
    fs.writeFileSync(file, JSON.stringify(station));
    const { code, stderr } = factory(['stations', 'run', 'A1']);
    assert.equal(code, 1);
    assert.match(stderr, /has "steps", the station file format before lib-factory 0\.41\. Run lib-factory's scripts\/migrate-to-stations\.js/);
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
