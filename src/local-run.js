// @ts-check

/**
 * Run one station (or, until lib-factory simplify stage 4 contracts it, one step) on this
 * machine, outside a factory session.
 *
 * The step gets a task shaped like the orchestrator's, but every id starts with `local-`.
 * `isLocalRun()` recognises those ids, so `attachDocument`, `attachFile`, `attachReport`
 * and `attachWorkpieces` write to `temp/work_records/local-wr-…/` and never call the
 * orchestrator. Both halves of that rule live in this file.
 *
 * Outputs chain through `temp/`: each run writes `temp/<slug>.json`, and the next run
 * reads every `temp/*.json` as `work_record.step_outputs`, as the orchestrator passes
 * a station's earlier outputs.
 *
 * The step itself runs for real: an API call or a write to another system happens.
 */

import fs from 'node:fs';
import path from 'node:path';
import { discoverSteps } from './discover-steps.js';
import { createHandler } from './define-step.js';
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
 * `temp/` file name for a step's output. `/` in a slug becomes `__`.
 *
 * @param {string} slug
 * @returns {string}
 */
export function outputFilename(slug) {
  return slug.replace(/\//g, '__') + '.json';
}

/**
 * Every saved step output in `temp/`, keyed by slug. `*.config.json` files are skipped;
 * a file that isn't valid JSON is skipped with a warning.
 *
 * @param {string} temp_dir
 * @returns {Object<string, any>}
 */
export function loadStepOutputs(temp_dir) {
  if (!fs.existsSync(temp_dir)) return {};
  /** @type {Object<string, any>} */
  const outputs = {};
  for (const file of fs.readdirSync(temp_dir)) {
    if (!file.endsWith('.json') || file.endsWith('.config.json')) continue;
    const slug = file.slice(0, -'.json'.length).replace(/__/g, '/');
    try {
      outputs[slug] = JSON.parse(fs.readFileSync(path.join(temp_dir, file), 'utf8'));
    } catch {
      console.warn(`[Factory] Skipping ${file}: not valid JSON`);
    }
  }
  return outputs;
}

/**
 * A task shaped like the orchestrator's, with `local-` ids.
 *
 * @param {object} args
 * @param {string} args.slug
 * @param {object} args.config - Step config, validated by the step's inputSchema
 * @param {Object<string, any>} args.step_outputs
 * @param {number} [args.now]
 * @returns {import('./index.js').Task}
 */
export function buildLocalTask({ slug, config, step_outputs, now = Date.now() }) {
  return {
    step_queue_id: `${LOCAL_PREFIX}${now}`,
    step: { slug, config },
    work_record: { id: `${LOCAL_PREFIX}wr-${now}`, step_outputs },
    org_id: 'local',
  };
}

/**
 * The factory's steps, from `<root>/src/steps`.
 *
 * @param {string} root - Factory repo root
 * @returns {Promise<Object<string, import('./define-step.js').StepDefinition<any, any> & { _file?: string }>>}
 */
export async function discoverFactorySteps(root) {
  const steps_dir = path.join(root, 'src', 'steps');
  if (!fs.existsSync(steps_dir)) {
    throw new Error(`No steps folder at ${steps_dir}. Run this from a factory repo's root.`);
  }
  return discoverSteps(steps_dir);
}

/**
 * @typedef {object} LocalRunResult
 * @property {any} output - What the step returned
 * @property {string} output_path - Where it was saved: `<root>/temp/<slug>.json`
 * @property {import('./index.js').Task} task - The task the step received
 */

/**
 * Run one step locally and save its output to `temp/`.
 *
 * @param {object} args
 * @param {string} args.slug - Step slug
 * @param {object} [args.config] - Raw step config (a station's, with any `--set` keys, or `{}`)
 * @param {string} [args.root] - Factory repo root; defaults to the current directory
 * @param {Object<string, any>} [args.steps] - Discovered steps; discovered from `<root>/src/steps` when omitted
 * @returns {Promise<LocalRunResult>}
 */
export async function runStepLocally({ slug, config = {}, root = process.cwd(), steps }) {
  const registry = steps ?? (await discoverFactorySteps(root));
  const step = registry[slug];
  if (!step) throw new Error(`Unknown step: ${slug}`);

  const temp_dir = path.join(root, 'temp');
  fs.mkdirSync(temp_dir, { recursive: true });

  const task = buildLocalTask({ slug, config, step_outputs: loadStepOutputs(temp_dir) });
  const output = await createHandler(step)(task);

  const output_path = path.join(temp_dir, outputFilename(slug));
  fs.writeFileSync(output_path, JSON.stringify(output ?? null, null, 2));
  return { output, output_path, task };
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
