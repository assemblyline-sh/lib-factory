#!/usr/bin/env node
/**
 * Backfill `bin.json` into sub-bins made before the marker existed.
 *
 * A bin level holds workpieces or sub-bins, never both
 * (https://assemblyline.sh/docs/method/bins). A workpiece carries
 * `pointer.json`. A sub-bin carries `bin.json`. Readers use the markers to
 * tell what a whole level holds from one folder, so a sub-bin without one
 * makes them read every folder in the bin.
 *
 * The rule here: a folder directly under a bin, with no `pointer.json`, that
 * holds no loose file, is a sub-bin.
 *
 *   - "holds no loose file" is what separates a sub-bin from a folder left
 *     behind by accident. Those carry files; sub-bins carry only folders.
 *   - An empty folder counts as a sub-bin. An empty folder left behind by
 *     accident would be marked too, and that costs nothing: an empty sub-bin
 *     reports no workpieces, which is the same answer as today.
 *
 * Usage:
 *   node scripts/backfill-bin-json.mjs <factory-root> [--write]
 *   node scripts/backfill-bin-json.mjs --stations <dir> [--write]
 *
 * It reports what it would do and changes nothing, until `--write`.
 * `--stations` points at one folder that holds station folders, for an
 * archived snapshot that sits outside a factory's runtime folder.
 */

import fs from 'node:fs';
import path from 'node:path';

const BINS = ['input', 'doing', 'output', 'failed', 'done'];
const RUNTIME_ROOTS = ['.factory/stations', 'temp/stations', '.orchestrator/stations'];
const MAX_DEPTH = 4;

const args = process.argv.slice(2);
const write = args.includes('--write');
const stations_flag = args.indexOf('--stations');
const positional = args.filter((a) => !a.startsWith('--'));

/** @returns {string[]} folders that hold station folders */
function stationsRoots() {
  if (stations_flag !== -1) {
    const dir = args[stations_flag + 1];
    if (!dir || !fs.existsSync(dir)) fail(`--stations needs a folder that exists: ${dir}`);
    return [path.resolve(dir)];
  }
  const root = positional[0];
  if (!root) fail('give a factory root, or --stations <dir>');
  if (!fs.existsSync(root)) fail(`no such folder: ${root}`);
  const found = RUNTIME_ROOTS.map((r) => path.join(path.resolve(root), r)).filter((d) => fs.existsSync(d));
  if (found.length === 0) fail(`no station folders under ${root} (looked for ${RUNTIME_ROOTS.join(', ')})`);
  return found;
}

function fail(message) {
  console.error(`backfill-bin-json: ${message}`);
  process.exit(1);
}

/** True when dir holds at least one loose file. */
function holdsFiles(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).some((e) => e.isFile());
  } catch {
    return false;
  }
}

function childDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

const report = { marked: [], already: 0, strays: [], workpiece_levels: 0 };

/**
 * Walk one bin level. Mark its sub-bins, then walk into them.
 * @param {string} dir
 * @param {number} depth
 * @param {string} label - the path shown in the report
 */
function walkLevel(dir, depth, label) {
  if (depth >= MAX_DEPTH) return;
  const names = childDirs(dir);
  if (names.length === 0) return;

  // A level that holds any workpiece holds nothing else. Leave it alone.
  if (names.some((n) => fs.existsSync(path.join(dir, n, 'pointer.json')))) {
    report.workpiece_levels += 1;
    return;
  }

  for (const name of names) {
    const child = path.join(dir, name);
    const child_label = `${label}/${name}`;
    if (holdsFiles(child) && !fs.existsSync(path.join(child, 'bin.json'))) {
      report.strays.push(child_label);
      continue;
    }
    const marker = path.join(child, 'bin.json');
    if (fs.existsSync(marker)) {
      report.already += 1;
    } else {
      report.marked.push(child_label);
      if (write) {
        fs.writeFileSync(marker, `${JSON.stringify({ sub_bin: name, created_at: new Date().toISOString() }, null, 2)}\n`);
      }
    }
    walkLevel(child, depth + 1, child_label);
  }
}

for (const root of stationsRoots()) {
  console.log(`\n${root}`);
  for (const station of childDirs(root)) {
    for (const bin of BINS) {
      const dir = path.join(root, station, bin);
      if (fs.existsSync(dir)) walkLevel(dir, 0, `${station}/${bin}`);
    }
  }
}

console.log('');
if (report.marked.length === 0) console.log('No sub-bin needs a marker.');
else {
  console.log(`${write ? 'Marked' : 'Would mark'} ${report.marked.length} sub-bin(s):`);
  for (const m of report.marked) console.log(`  ${m}`);
}
if (report.already > 0) console.log(`${report.already} sub-bin(s) already carry bin.json.`);
console.log(`${report.workpiece_levels} level(s) hold workpieces and were left alone.`);
if (report.strays.length > 0) {
  console.log(`\n${report.strays.length} folder(s) hold loose files, so they are not sub-bins and were left alone:`);
  for (const s of report.strays) console.log(`  ${s}`);
}
if (!write && report.marked.length > 0) console.log('\nNothing was changed. Run again with --write.');
