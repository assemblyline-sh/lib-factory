#!/usr/bin/env node
// @ts-check
/**
 * One-off, for simplify stage 3 (docs/decisions/0003-conveyor-as-station-field.md). Delete it
 * once the Ather laptop's factories have run it (docs/wip/simplify/ae-lp-factories.md). Run
 * from a factory repo's root:
 *
 *   node ~/ec2code/assemblyline/lib/lib-factory/scripts/migrate-conveyor.js [--dry-run]
 *
 * Each station file in `.orchestrator/stations/` whose step 0 is `lib-factory:move_files`
 * gets `conveyor.from` (the step's `source_bin`, or the list from `moves`) and loses that
 * step, with its `mode` and `batch_size`. `dependencies` is left alone. Refuses a station
 * whose move step isn't step 0 or doesn't target the station's own `input`.
 */

import fs from 'node:fs';
import path from 'node:path';

const dry_run = process.argv.includes('--dry-run');
const dir = path.join(process.cwd(), '.orchestrator', 'stations');
const SLUG = 'lib-factory:move_files';

let changed = 0;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const full = path.join(dir, file);
  const text = fs.readFileSync(full, 'utf8');
  const station = JSON.parse(text);
  const steps = station.steps ?? [];
  const index = steps.findIndex((s) => s.slug === SLUG);
  if (index === -1) continue;
  if (index !== 0) throw new Error(`${file}: ${SLUG} is step ${index}, not step 0`);
  if (station.conveyor) throw new Error(`${file}: has a conveyor already`);

  const config = steps[0].config ?? {};
  const moves = config.moves ?? [config];
  for (const m of moves) {
    if (m.target_bin !== `${station.short_code}/input`) {
      throw new Error(`${file}: moves into ${m.target_bin}, not ${station.short_code}/input`);
    }
  }
  const sources = moves.map((m) => m.source_bin);
  const from = sources.length === 1 ? sources[0] : sources;

  // Keep the key order, with conveyor just before steps.
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, value] of Object.entries(station)) {
    if (key === 'steps') {
      out.conveyor = { from };
      out.steps = steps.slice(1);
    } else {
      out[key] = value;
    }
  }

  console.log(`${station.short_code}: conveyor.from ${JSON.stringify(from)}`);
  changed++;
  if (!dry_run) fs.writeFileSync(full, JSON.stringify(out, null, 2) + (text.endsWith('\n') ? '\n' : ''));
}
console.log(`${changed} station(s) ${dry_run ? 'would change' : 'changed'}`);
