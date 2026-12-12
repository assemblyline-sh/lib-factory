// @ts-check

/**
 * Run one station on this machine, outside a factory session.
 *
 * The station gets a task shaped like the orchestrator's, with `local-` ids, and a context
 * whose attach calls write to `.factory/work_records/local-wr-…/` and never call the
 * orchestrator.
 *
 * The station itself runs for real: an API call or a write to another system happens.
 */

import fs from 'node:fs';
import path from 'node:path';
import { discoverStations } from './discover-stations.js';
import { createStationHandler } from './define-station.js';
import { conveyOnce } from './conveyor.js';
import { FACTORY_DIR } from './factoryPaths.js';

const LOCAL_PREFIX = 'local-';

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
 * @property {string} output_path - Where it was saved: `<root>/.factory/runs/<CODE>.json`
 * @property {import('./conveyor.js').ConveyResult | null} conveyed - The conveyor pass, or null when the station has no conveyor
 * @property {import('./index.js').Task} task - The task the handler received
 */

/**
 * Run one station locally, as a factory session would: first one conveyor pass for it (its
 * `conveyor.from` bins into its `input/`, with no settle wait, since nothing else is writing),
 * then its handler. The output is saved to `.factory/runs/<CODE>.json`.
 *
 * @param {object} args
 * @param {string} args.code - Station code
 * @param {object} [args.config] - Raw config (the station's, from the Orchestrator, with any `--set` keys, or `{}`)
 * @param {string | string[]} [args.conveyor_from] - The station's `conveyor.from`
 * @param {import('./check-outputs.js').Output[] | null} [args.outputs] - The station's declared outputs
 * @param {string} [args.root] - Factory repo root; defaults to the current directory
 * @param {Record<string, any>} [args.stations] - Discovered stations; discovered from `<root>/src/stations` when omitted
 * @returns {Promise<LocalStationRunResult>}
 */
export async function runStationLocally({ code, config = {}, conveyor_from, outputs = null, root = process.cwd(), stations }) {
  const registry = stations ?? (await discoverFactoryStations(root));
  const station = registry[code];
  if (!station) throw new Error(`Unknown station: ${code}`);

  const from = conveyor_from === undefined ? [] : [conveyor_from].flat();
  const conveyed = from.length > 0 ? conveyOnce([{ station: code, from }], { settle_ms: 0 }) : null;

  const runs_dir = path.join(root, FACTORY_DIR, 'runs');
  fs.mkdirSync(runs_dir, { recursive: true });

  const now = Date.now();
  /** @type {import('./index.js').Task} */
  const task = {
    station: { code, config, outputs },
    work_record: { id: `${LOCAL_PREFIX}wr-${now}` },
    org_id: 'local',
  };
  const output = await createStationHandler(station, { local: true })(task);

  const output_path = path.join(runs_dir, `${code}.json`);
  fs.writeFileSync(output_path, JSON.stringify(output ?? null, null, 2));
  return { output, output_path, conveyed, task };
}
