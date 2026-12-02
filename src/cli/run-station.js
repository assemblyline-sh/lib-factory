// @ts-check

/**
 * `factory stations list` and `factory stations run <CODE>`.
 */

import path from 'node:path';
import { discoverFactoryStations, runStationLocally } from '../local-run.js';
import { findStation, assertStationFormat } from '../utils/orchestrator-files.js';
import { CliError } from './errors.js';

/**
 * @param {string} root - Factory repo root
 */
export async function listStations(root) {
  const stations = await discoverFactoryStations(root);
  const rows = Object.values(stations)
    .map((s) => ({ code: s.code, file: s._file }))
    .sort((a, b) => a.code.localeCompare(b.code));

  console.log('Source: src/stations/');
  console.log('');
  if (rows.length === 0) {
    console.log('No stations found');
    return;
  }
  const code_width = Math.max(4, ...rows.map((r) => r.code.length));
  console.log(`${'CODE'.padEnd(code_width)}  FILE`);
  console.log('-'.repeat(code_width + 40));
  for (const { code, file } of rows) console.log(`${code.padEnd(code_width)}  ${file}`);
  console.log('');
  console.log(`Total: ${rows.length} stations`);
}

/**
 * @param {string} root - Factory repo root
 * @param {string} code - Station code
 * @param {{ empty?: boolean, set?: string[] }} flags
 */
export async function runStation(root, code, flags) {
  const stations = await discoverFactoryStations(root);
  if (!stations[code]) {
    throw new CliError(`Unknown station: ${code}\nRun "factory stations list" to see the stations in src/stations/`);
  }

  const found = findStation(root, code);
  const overrides = parseSets(flags.set);
  /** @type {object} */
  let base = {};
  let source = 'empty (--empty)';
  if (!flags.empty) {
    if (!found) {
      throw new CliError(`No station file for ${code} in .orchestrator/stations/\nRun "al-orc stations pull ${code}", or pass --empty`);
    }
    assertStationFormat(found.station, found.filepath);
    base = found.station.config ?? {};
    source = `station file: ${path.basename(found.filepath)}`;
  }
  const config = { ...base, ...overrides };

  console.log(`Station: ${code}`);
  console.log(`Config: ${source}`);
  for (const [key, value] of Object.entries(overrides)) console.log(`   --set ${key}=${JSON.stringify(value)}`);

  const { output, output_path, conveyed } = await runStationLocally({
    code,
    config,
    conveyor_from: found?.station.conveyor?.from,
    root,
    stations,
  });

  if (conveyed) {
    console.log(`Conveyed: ${conveyed.moved.length} into ${code}/input${conveyed.failed.length ? `, ${conveyed.failed.length} failed` : ''}`);
  }
  console.log('');
  console.log('-'.repeat(60));
  console.log('Output:');
  console.log('-'.repeat(60));
  console.log(JSON.stringify(output ?? null, null, 2));
  console.log('');
  console.log(`Output saved: ${path.relative(root, output_path)}`);
  console.log('Station completed successfully');
}

/**
 * Turn `--set key=value` flags into config keys. The value is read as JSON (`true`, `2`,
 * `"x"`, `[1,2]`) and, when it isn't JSON, kept as text. A later flag for the same key wins.
 *
 * @param {string[]} [sets]
 * @returns {Record<string, unknown>}
 */
export function parseSets(sets = []) {
  /** @type {Record<string, unknown>} */
  const overrides = {};
  for (const arg of sets) {
    const eq = arg.indexOf('=');
    if (eq < 1) throw new CliError(`--set needs key=value, got: ${arg}`);
    const raw = arg.slice(eq + 1);
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    overrides[arg.slice(0, eq)] = value;
  }
  return overrides;
}
