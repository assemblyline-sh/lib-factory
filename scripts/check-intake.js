#!/usr/bin/env node
// @ts-check
/**
 * One-off, for simplify stage 6 (docs/wip/simplify/6-lib-owns-intake.md). Delete it with that
 * WIP. Run from a factory repo's root after migrating a line head's registry and before
 * starting it again:
 *
 *   node ~/ec2code/assemblyline/lib/lib-factory/scripts/check-intake.js <CODE> [--set key=value]
 *
 * Runs the station's `execute` with a stand-in ctx whose `seed` only looks the `dedup_key` up
 * in the migrated registry: it never calls the station's function, so no workpiece is made and
 * no body is fetched. It prints how many items would be seen and how many are new. Right after
 * a migration, new should be about 0 (only what arrived since the last run). Listing the
 * source still happens for real.
 *
 * It reads `.factory/` (lib-factory 0.52), or `temp/stations/` and `.orchestrator/` in a factory
 * whose session hasn't started on 0.52 yet. It moves nothing.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { discoverStations } from '../src/discover-stations.js';
import { readRegistry } from '../src/seed.js';
import { FACTORY_DIR } from '../src/factoryPaths.js';
import fs from 'node:fs';

const args = process.argv.slice(2);
const code = args[0];
if (!code || code.startsWith('--')) {
  console.error('Usage: check-intake.js <CODE> [--set key=value]');
  process.exit(1);
}
const root = process.cwd();
/** @type {Record<string, any>} */
const sets = {};
args.forEach((a, i) => {
  if (a !== '--set') return;
  const [k, ...v] = args[i + 1].split('=');
  const text = v.join('=');
  try { sets[k] = JSON.parse(text); } catch { sets[k] = text; }
});

const stations = await discoverStations(pathToFileURL(path.join(root, 'src', 'stations') + '/'));
const station = stations[code];
if (!station) throw new Error(`Unknown station: ${code}`);
// The config the session read from the orchestrator at its last start.
const factory_file = [path.join(root, FACTORY_DIR, 'factory.json'), path.join(root, '.orchestrator', 'factory.json')]
  .find((f) => fs.existsSync(f)) ?? '';
const defined = fs.existsSync(factory_file)
  ? JSON.parse(fs.readFileSync(factory_file, 'utf8')).stations.find((/** @type {any} */ s) => s.short_code === code)
  : null;
const raw = { ...(defined?.config ?? {}), ...sets };
const config = station.configSchema ? station.configSchema.parse(raw) : raw;

const dir = [FACTORY_DIR, 'temp'].map((d) => path.join(root, d, 'stations', code)).find((d) => fs.existsSync(d))
  ?? path.join(root, FACTORY_DIR, 'stations', code);
const keys = new Set(readRegistry(path.join(dir, 'intake-registry.jsonl')).map((l) => l.dedup_key));
const cursor_file = path.join(dir, 'cursor.json');
/** @type {string[]} */
const fresh = [];
let seen = 0;
let unkeyed = 0;

const ctx = {
  work_record: { id: 'check-intake' },
  org_id: 'check',
  station: { code },
  attachReport: async () => true,
  attachDocument: async () => true,
  attachFile: async () => true,
  attachWorkpieces: async () => true,
  eachWorkpiece: async () => { throw new Error('check-intake is for line heads'); },
  /** @param {{ dedup_key?: string, workpiece_id?: string, workpiece_prefix?: string }} options */
  seed: async (options) => {
    if (!options.dedup_key) {
      unkeyed += 1;
      return { status: 'seeded', workpiece_id: options.workpiece_id ?? `${options.workpiece_prefix}-?` };
    }
    if (keys.has(options.dedup_key)) {
      seen += 1;
      return { status: 'seen' };
    }
    fresh.push(options.dedup_key);
    return { status: 'seeded', workpiece_id: `${options.workpiece_prefix ?? options.workpiece_id}-?` };
  },
  cursor: {
    get: () => (fs.existsSync(cursor_file) ? JSON.parse(fs.readFileSync(cursor_file, 'utf8')) : null),
    set: () => {},
  },
};

await station.execute(config, ctx);
console.log(`${code}: ${seen} seen, ${fresh.length} new, ${unkeyed} without a dedup_key (registry: ${keys.size} keys)`);
for (const k of fresh.slice(0, 20)) console.log(`  new: ${k}`);
if (fresh.length > 20) console.log(`  … ${fresh.length - 20} more`);
