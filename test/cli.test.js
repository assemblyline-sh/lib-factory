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
    assert.match(factory(['--help']).stdout, /factory steps run <slug>/);
    assert.equal(factory([]).code, 1);
  });

  it('rejects an unknown command or option', () => {
    assert.equal(factory(['lines', 'status']).code, 1);
    const { code, stderr } = factory(['steps', 'list', '--bogus']);
    assert.equal(code, 1);
    assert.match(stderr, /Unknown option '--bogus'/);
  });
});

describe('factory stations list', () => {
  it("lists the factory's stations, not its helpers", () => {
    const { code, stdout } = factory(['stations', 'list']);
    assert.equal(code, 0);
    assert.match(stdout, /C1\s+C1__count\/station\.js/);
    assert.doesNotMatch(stdout, /describe/);
    assert.match(stdout, /Total: 1 stations/);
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
});

describe('factory steps list', () => {
  it("lists the factory's steps", () => {
    const { code, stdout } = factory(['steps', 'list']);
    assert.equal(code, 0);
    assert.match(stdout, /A1_01_greet\s+A1__greet\s+A1_01_greet\.js/);
    assert.match(stdout, /B1_01_shout/);
    assert.doesNotMatch(stdout, /move_files/);
    assert.match(stdout, /Total: 2 steps/);
  });

  it('refuses outside a factory repo', () => {
    const { code, stderr } = factory(['steps', 'list'], path.join(root, 'src'));
    assert.equal(code, 1);
    assert.match(stderr, /No src\/stations\//);
  });
});

describe('factory steps run', () => {
  it('runs with a station config and --set, then chains, loading the factory .env', () => {
    const first = factory(['steps', 'run', 'A1_01_greet', '--station', 'A1', '--set', 'name=world']);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /Config: station: greet \(A1\)\n   --set name="world"/);
    assert.match(first.stdout, /Output saved: temp\/A1_01_greet\.json/);
    assert.equal(readJson('temp/A1_01_greet.json').greeting, 'Hello, world');

    const second = factory(['steps', 'run', 'B1_01_shout', '--station', 'B1']);
    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /Config: station: shout \(B1\)/);
    assert.match(second.stdout, /Step outputs it could read: A1_01_greet/);
    assert.equal(readJson('temp/B1_01_shout.json').shouted, 'HELLO, WORLD!');
  });

  it('writes attachments under temp/work_records and never reaches the orchestrator', () => {
    const { code } = factory(['steps', 'run', 'A1_01_greet', '--station', 'A1']);
    assert.equal(code, 0);
    const { work_record_id } = readJson('temp/A1_01_greet.json');
    assert.match(work_record_id, /^local-wr-/);
    const wr = path.join(root, 'temp', 'work_records', work_record_id);
    assert.deepEqual(fs.readdirSync(wr).sort(), ['Greeting.md', 'report.md', 'workpieces.json']);
  });

  it('runs with --empty, and --set adds keys to it', () => {
    const { code, stdout } = factory(['steps', 'run', 'A1_01_greet', '--empty']);
    assert.equal(code, 0);
    assert.match(stdout, /Config: empty/);
    assert.equal(readJson('temp/A1_01_greet.json').greeting, 'Hello, undefined');

    const set = factory(['steps', 'run', 'A1_01_greet', '--empty', '--set', 'name=7', '--set', 'name=acme']);
    assert.equal(set.code, 0, set.stderr);
    assert.equal(readJson('temp/A1_01_greet.json').greeting, 'Hello, acme');
  });

  it('exits 1 for an unknown step or station, or a --set without =', () => {
    assert.match(factory(['steps', 'run', 'nope', '--empty']).stderr, /Unknown step: nope/);
    const station = factory(['steps', 'run', 'A1_01_greet', '--station', 'Z9']);
    assert.equal(station.code, 1);
    assert.match(station.stderr, /Station not found locally: Z9\nRun "al-orc stations pull Z9" first/);
    const step = factory(['steps', 'run', 'A1_01_greet', '--station', 'B1']);
    assert.match(step.stderr, /Step "A1_01_greet" not found in station "B1"\nAvailable steps: B1_01_shout/);
    const set = factory(['steps', 'run', 'A1_01_greet', '--station', 'A1', '--set', 'name']);
    assert.equal(set.code, 1);
    assert.match(set.stderr, /--set needs key=value, got: name/);
    assert.match(factory(['steps', 'run', 'A1_01_greet', '--scenario', 'x']).stderr, /Unknown option '--scenario'/);
  });

  it('asks for a flag instead of the picker when there is no terminal', () => {
    const { code, stderr } = factory(['steps', 'run', 'A1_01_greet']);
    assert.equal(code, 1);
    assert.match(stderr, /needs a terminal\. Pass --station or --empty\./);
  });

  it('exits 1 when the step throws', () => {
    fs.writeFileSync(
      path.join(root, 'src', 'steps', 'A1__greet', 'A1_02_fail.js'),
      "import { defineStep } from '@assemblyline/lib-factory';\n" +
        "export default defineStep({ slug: 'A1_02_fail', name: 'Fail', description: 'Always throws.', execute: async () => { throw new Error('boom'); } });\n",
    );
    const { code, stderr } = factory(['steps', 'run', 'A1_02_fail', '--empty']);
    assert.equal(code, 1);
    assert.match(stderr, /boom/);
    assert.equal(fs.existsSync(path.join(root, 'temp', 'A1_02_fail.json')), false);
  });
});

describe('factory stations update-step-metadata', () => {
  it("copies each step's name and description into station files that run it", () => {
    const { code, stdout } = factory(['stations', 'update-step-metadata']);
    assert.equal(code, 0);
    assert.match(stdout, /Updated: greet \(A1\)/);
    assert.match(stdout, /Updated 1 of 3 stations/);
    const step = readJson('.orchestrator/stations/A1__greet.json').steps[0];
    assert.equal(step.name, 'Greet');
    assert.equal(step.description, 'Greets config.name and attaches a document, a report and a workpiece outcome.');
    assert.deepEqual(step.config, { name: 'station' });
  });

  it('says to pull when there are no station files', () => {
    fs.rmSync(path.join(root, '.orchestrator', 'stations'), { recursive: true });
    const { code, stdout } = factory(['stations', 'update-step-metadata']);
    assert.equal(code, 0);
    assert.match(stdout, /No local stations found\nRun "al-orc stations pull --all" first/);
  });
});

describe('parseSets', () => {
  it('reads each value as JSON, else as text', async () => {
    const { parseSets } = await import('../src/cli/steps.js');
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
