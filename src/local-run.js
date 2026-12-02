// @ts-check

/**
 * Run one station on this machine, outside a factory session.
 *
 * The station gets a task shaped like the orchestrator's, but every id starts with `local-`.
 * `isLocalRun()` recognises those ids, so `attachDocument`, `attachFile`, `attachReport`
 * and `attachWorkpieces` write to `temp/work_records/local-wr-…/` and never call the
 * orchestrator. Both halves of that rule live in this file.
 *
 * The station itself runs for real: an API call or a write to another system happens.
 */

import fs from 'node:fs';
import path from 'node:path';
import { discoverStations } from './discover-stations.js';
import { createStationHandler } from './define-station.js';
import { conveyOnce } from './conveyor.js';

const LOCAL_PREFIX = 'local-';

/**
 * Whether a work record id comes from a local run, so remote calls must be skipped.
 *
 * @param {string} work_record_id
 * @returns {boolean}
 */
export function isLocalRun(work_record_id) {
  return work_record_id.startsWith(LOCAL_PREFIX);
}

/**
 * The factory's station handlers, from `<root>/src/stations`.
 *
 * @param {string} root - Factory repo root
 * @returns {Promise<Record<string, import('./discover-stations.js').DiscoveredStation>>}
 */
export async function discoverFactoryStations(root) {
  return discoverStations(path.join(root, 'src', 'stations'));
}

/**
 * @typedef {object} LocalStationRunResult
 * @property {any} output - What the handler returned
 * @property {string} output_path - Where it was saved: `<root>/temp/<CODE>.json`
 * @property {import('./conveyor.js').ConveyResult | null} conveyed - The conveyor pass, or null when the station has no conveyor
 * @property {import('./index.js').Task} task - The task the handler received
 */

/**
 * Run one station locally, as a factory session would: first one conveyor pass for it (its
 * `conveyor.from` bins into its `input/`, with no settle wait, since nothing else is writing),
 * then its handler. The output is saved to `temp/<CODE>.json`.
 *
 * @param {object} args
 * @param {string} args.code - Station code
 * @param {object} [args.config] - Raw config (the station file's, with any `--set` keys, or `{}`)
 * @param {string | string[]} [args.conveyor_from] - The station's `conveyor.from`
 * @param {string} [args.root] - Factory repo root; defaults to the current directory
 * @param {Record<string, any>} [args.stations] - Discovered stations; discovered from `<root>/src/stations` when omitted
 * @returns {Promise<LocalStationRunResult>}
 */
export async function runStationLocally({ code, config = {}, conveyor_from, root = process.cwd(), stations }) {
  const registry = stations ?? (await discoverFactoryStations(root));
  const station = registry[code];
  if (!station) throw new Error(`Unknown station: ${code}`);

  const from = conveyor_from === undefined ? [] : [conveyor_from].flat();
  const conveyed = from.length > 0 ? conveyOnce([{ station: code, from }], { settle_ms: 0 }) : null;

  const temp_dir = path.join(root, 'temp');
  fs.mkdirSync(temp_dir, { recursive: true });

  const now = Date.now();
  /** @type {import('./index.js').Task} */
  const task = {
    step_queue_id: `${LOCAL_PREFIX}${now}`,
    station: { code, config },
    work_record: { id: `${LOCAL_PREFIX}wr-${now}` },
    org_id: 'local',
  };
  const output = await createStationHandler(station)(task);

  const output_path = path.join(temp_dir, `${code}.json`);
  fs.writeFileSync(output_path, JSON.stringify(output ?? null, null, 2));
  return { output, output_path, conveyed, task };
}
