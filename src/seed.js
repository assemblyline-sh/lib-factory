// @ts-check

/**
 * @fileoverview
 * `ctx.seed(options, fn)`: how a line head creates a workpiece. The lib keeps the station's
 * intake registry (`.factory/stations/<CODE>/intake-registry.jsonl`), so the station only says what
 * the item is and what goes in its folder:
 *
 *   1. Limit: once `config.max_seed_per_run` workpieces are seeded, returns `{ status: 'limit' }`.
 *   2. Dedup: a `dedup_key` already in the registry returns `{ status: 'seen' }`.
 *   3. Id: `workpiece_id` as given, or `<workpiece_prefix>-<N>`, N one past the highest in the
 *      registry. An id already in `output/` fails the call.
 *   4. Build out of sight: `fn(wp)` fills `output/.<id>/`; `fn` returning `{ skip: '<reason>' }`
 *      drops the folder and records the key with the reason, using no number.
 *   5. The lib writes `pointer.json` (`{ workpiece_id, dedup_key, seeded_at, ...pointer }`),
 *      renames the folder into `output/`, then appends the registry line
 *      (`{ workpiece_id, dedup_key, seeded_at }`). A crash between the two leaves the workpiece in
 *      `output/`; the next run finds it there by its `pointer.json` and records it as seen.
 *
 * An error thrown by `fn` drops the folder, records nothing and returns `{ status: 'failed' }`:
 * the next run tries the item again. A `StopError` drops the folder and is rethrown.
 *
 * Seeds run one at a time, in call order. When the run ends, the lib reports every seeded
 * workpiece to the run once and saves `ctx.cursor` if no seed failed (`finish`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { bin } from './factoryPaths.js';
import { makeWorkpiece } from './each-workpiece.js';
import { StopError } from './utils/workpiece-station.js';

const REGISTRY = 'intake-registry.jsonl';
const CURSOR = 'cursor.json';

/**
 * @typedef {object} SeedOptions
 * @property {string} [dedup_key] - What makes this item "the same one" (a message id, a sha256,
 *   `"${repo}#${n}"`). Without it the lib keeps no registry line: the item is seeded every call.
 * @property {string} [workpiece_prefix] - The lib numbers the workpiece `<prefix>-<N>`; needs `dedup_key`
 * @property {string} [workpiece_id] - The workpiece's id, named by the station (source id, date)
 * @property {Record<string, any>} [pointer] - More fields for `pointer.json`; never in the registry.
 *   Read when `fn` returns, so `fn` may add fields it learns while building (a reply it sent).
 */

/**
 * @typedef {{ status: 'seeded', workpiece_id: string }
 *   | { status: 'skipped', reason: string }
 *   | { status: 'seen' }
 *   | { status: 'failed', error: string }
 *   | { status: 'limit' }} SeedResult
 */

/**
 * @typedef {(options: SeedOptions,
 *   fn: (wp: import('./each-workpiece.js').Workpiece) => Promise<{ skip: string } | void>) =>
 *   Promise<SeedResult>} Seed
 */

/**
 * A line head's bookmark in its source (a timestamp, a page token), saved with the run.
 *
 * @typedef {object} Cursor
 * @property {() => any} get - The saved value (or the one `set` this run); null before the first save
 * @property {(value: any) => void} set - Saved when the run ends with no throw and no failed seed
 */

/**
 * @typedef {{ workpiece_id: string | null, dedup_key: string, seeded_at: string, reason?: string }} RegistryLine
 */

/**
 * Read a registry, skipping lines that don't parse (a crash mid-append cuts the last one).
 *
 * @param {string} file
 * @returns {RegistryLine[]}
 */
export function readRegistry(file) {
  if (!fs.existsSync(file)) return [];
  /** @type {RegistryLine[]} */
  const lines = [];
  for (const text of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!text.trim()) continue;
    try {
      lines.push(JSON.parse(text));
    } catch {
      console.warn(`[seed] skipping a line of ${file} that doesn't parse`);
    }
  }
  return lines;
}

/**
 * @param {string} code
 * @param {Record<string, any>} config
 * @returns {number | null}
 */
function maxSeedPerRun(code, config) {
  const value = config?.max_seed_per_run;
  if (value === undefined) return null;
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`[${code}] config.max_seed_per_run must be a positive integer`);
  }
  return value;
}

/**
 * @param {string} code
 * @param {SeedOptions} options
 */
function checkOptions(code, options) {
  const { dedup_key, workpiece_prefix, workpiece_id } = options ?? {};
  if ((workpiece_prefix === undefined) === (workpiece_id === undefined)) {
    throw new Error(`[${code}] ctx.seed needs one of workpiece_prefix or workpiece_id`);
  }
  if (workpiece_prefix !== undefined && !dedup_key) {
    throw new Error(`[${code}] ctx.seed with workpiece_prefix needs a dedup_key`);
  }
  if (dedup_key !== undefined && (typeof dedup_key !== 'string' || !dedup_key)) {
    throw new Error(`[${code}] ctx.seed: dedup_key must be a non-empty string`);
  }
  const name = workpiece_id ?? workpiece_prefix;
  // A folder name in output/: not empty, no path separator, not a dot folder (those are hidden).
  if (typeof name !== 'string' || !name || name.startsWith('.') || /[/\\]/.test(name)) {
    throw new Error(`[${code}] ctx.seed: invalid workpiece name ${JSON.stringify(name)}`);
  }
}

/**
 * @param {RegistryLine[]} lines
 * @param {string} prefix
 * @returns {number}
 */
function maxNumber(lines, prefix) {
  let max = 0;
  const pattern = new RegExp(`^${prefix.replace(/[.]/g, '\\.')}-(\\d+)$`);
  for (const line of lines) {
    const match = typeof line.workpiece_id === 'string' && line.workpiece_id.match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}

/**
 * Build `ctx.seed` and `ctx.cursor` for one run, and the `finish` the run calls when `execute`
 * ends.
 *
 * @param {object} args
 * @param {string} args.code - Station code
 * @param {string} args.work_record_id - The run's work record
 * @param {Record<string, any>} args.config - The run's validated config; may hold `max_seed_per_run`
 * @param {(workpieces: Record<string, 'done' | 'failed'>) => Promise<boolean>} args.attachWorkpieces - Bound to the run
 * @returns {{ seed: Seed, cursor: Cursor, finish: (args: { threw: boolean }) => Promise<void> }}
 */
export function createSeed({ code, work_record_id, config, attachWorkpieces }) {
  const station_dir = path.dirname(bin(code, 'output'));
  const registry_file = path.join(station_dir, REGISTRY);
  const cursor_file = path.join(station_dir, CURSOR);

  /** @type {RegistryLine[] | null} */
  let registry = null;
  /** @type {Set<string>} */
  const keys = new Set();
  /** @type {string[]} */
  const seeded = [];
  const counts = { seeded: 0, skipped: 0, seen: 0, failed: 0 };
  let used = false;
  let limited = false;
  let queue = Promise.resolve();

  /** @type {{ value: any } | null} */
  let cursor_pending = null;

  const loadRegistry = () => {
    if (!registry) {
      registry = readRegistry(registry_file);
      for (const line of registry) if (line.dedup_key) keys.add(line.dedup_key);
    }
    return registry;
  };

  /** @param {RegistryLine} line */
  const record = (line) => {
    fs.appendFileSync(registry_file, `${JSON.stringify(line)}\n`);
    loadRegistry().push(line);
    keys.add(line.dedup_key);
  };

  /**
   * @param {SeedOptions} options
   * @param {(wp: import('./each-workpiece.js').Workpiece) => Promise<{ skip: string } | void>} fn
   * @param {number | null} limit - `config.max_seed_per_run`
   * @returns {Promise<SeedResult>}
   */
  const seedOne = async (options, fn, limit) => {
    const { dedup_key, workpiece_prefix, pointer = {} } = options;
    if (limit !== null && counts.seeded >= limit) {
      limited = true;
      return { status: 'limit' };
    }

    const output = bin(code, 'output');
    if (dedup_key) {
      loadRegistry();
      if (keys.has(dedup_key)) {
        counts.seen += 1;
        return { status: 'seen' };
      }
    }

    const workpiece_id = workpiece_prefix
      ? `${workpiece_prefix}-${maxNumber(loadRegistry(), workpiece_prefix) + 1}`
      : /** @type {string} */ (options.workpiece_id);
    const final_dir = path.join(output, workpiece_id);

    if (fs.existsSync(final_dir)) {
      const existing = readPointer(final_dir);
      if (dedup_key && existing?.dedup_key === dedup_key) {
        // A crash after the rename and before the registry line: record it now.
        record({ workpiece_id, dedup_key, seeded_at: existing.seeded_at ?? new Date().toISOString() });
        counts.seen += 1;
        return { status: 'seen' };
      }
      counts.failed += 1;
      const error = `${workpiece_id} is already in output/`;
      console.error(`[${code}] seed failed: ${error}`);
      return { status: 'failed', error };
    }

    const dir = path.join(output, `.${workpiece_id}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    const wp = makeWorkpiece({ code, work_record_id, dir });
    wp.id = workpiece_id;

    try {
      const value = await fn(wp);
      const skip = value && typeof value === 'object' ? /** @type {any} */ (value).skip : undefined;
      const seeded_at = new Date().toISOString();
      if (skip !== undefined) {
        if (typeof skip !== 'string' || !skip) {
          throw new Error(`Invalid skip ${JSON.stringify(skip)}: give the reason as text`);
        }
        fs.rmSync(dir, { recursive: true, force: true });
        if (dedup_key) record({ workpiece_id: null, dedup_key, seeded_at, reason: skip });
        counts.skipped += 1;
        return { status: 'skipped', reason: skip };
      }
      if (fs.existsSync(path.join(dir, 'pointer.json'))) {
        throw new Error('the station wrote pointer.json: pass its fields as the pointer option');
      }
      // The registry's fields come first and can't be overridden by the pointer option.
      const head = dedup_key ? { workpiece_id, dedup_key, seeded_at } : { workpiece_id, seeded_at };
      fs.writeFileSync(path.join(dir, 'pointer.json'), JSON.stringify({ ...head, ...pointer, ...head }, null, 2));
      wp.log('workpiece_created', dedup_key ? { dedup_key } : {});
      fs.renameSync(dir, final_dir);
      if (dedup_key) record({ workpiece_id, dedup_key, seeded_at });
      seeded.push(workpiece_id);
      counts.seeded += 1;
      return { status: 'seeded', workpiece_id };
    } catch (err) {
      fs.rmSync(dir, { recursive: true, force: true });
      if (err instanceof StopError) throw err;
      counts.failed += 1;
      const error = err instanceof Error ? err.message : String(err);
      console.error(`[${code}] seed ${workpiece_id} failed: ${error}`);
      return { status: 'failed', error };
    }
  };

  /** @type {Seed} */
  const seed = (options, fn) => {
    checkOptions(code, options);
    if (typeof fn !== 'function') throw new Error(`[${code}] ctx.seed needs a function that fills the workpiece`);
    const limit = maxSeedPerRun(code, config);
    used = true;
    const run = queue.then(() => seedOne(options, fn, limit));
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  /** @type {Cursor} */
  const cursor = {
    get: () => {
      if (cursor_pending) return cursor_pending.value;
      if (!fs.existsSync(cursor_file)) return null;
      return JSON.parse(fs.readFileSync(cursor_file, 'utf8'));
    },
    set: (value) => {
      if (value === undefined) throw new Error(`[${code}] ctx.cursor.set needs a value`);
      cursor_pending = { value };
    },
  };

  const finish = async ({ threw }) => {
    await queue;
    if (used) {
      await attachWorkpieces(Object.fromEntries(seeded.map((id) => [id, /** @type {'done'} */ ('done')])));
      const { seeded: n, skipped, seen, failed } = counts;
      console.log(`[${code}] ${n} seeded, ${skipped} skipped, ${seen} seen, ${failed} failed${limited ? ', limit reached' : ''}`);
    }
    if (cursor_pending && !threw && counts.failed === 0) {
      fs.writeFileSync(cursor_file, JSON.stringify(cursor_pending.value, null, 2));
    }
  };

  return { seed, cursor, finish };
}

/**
 * @param {string} dir
 * @returns {Record<string, any> | null}
 */
function readPointer(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'pointer.json'), 'utf8'));
  } catch {
    return null;
  }
}
