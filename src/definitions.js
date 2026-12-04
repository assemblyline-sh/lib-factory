// @ts-check

/**
 * The factory session's lines and stations, read from the orchestrator once, when the session
 * starts. The orchestrator holds every definition: its UI and `al-orc` change it there. A change
 * the session acts on (a station's `conveyor.from`, `auto_drain_enabled`, a line-head's
 * `watch_path`, a line's location, a new or archived station) takes effect at the next start;
 * the orchestrator warns so when it is saved.
 *
 * The session also writes what it read to `.orchestrator/factory.json`, a generated file (like
 * `.next`), never committed: al-control and control-room read it to show this location's lines.
 */

import fs from 'node:fs';
import path from 'node:path';
import { orchestratorGet } from './orchestrator.js';
import { orchestratorUrl } from './utils/orchestrator-url.js';

/**
 * @typedef {object} LineDefinition
 * @property {string} id
 * @property {string} code
 * @property {string} name
 * @property {string} location
 */

/**
 * @typedef {object} StationDefinition
 * @property {string} id
 * @property {string} short_code
 * @property {string} line - The line's code
 * @property {string} name
 * @property {Record<string, any>} [config]
 * @property {{ from: string | string[] } | null} [conveyor]
 * @property {boolean} [is_enabled]
 * @property {boolean} [schedule_enabled]
 * @property {boolean} [auto_drain_enabled]
 * @property {boolean} [watch_enabled] - The old name of auto_drain_enabled, until the orchestrator drops it
 * @property {string|null} [archived_at]
 */

/**
 * @typedef {object} Definitions
 * @property {string} location
 * @property {string} fetched_at
 * @property {string} orchestrator_url
 * @property {{ id: string, name: string } | null} org
 * @property {LineDefinition[]} lines - The lines at this location
 * @property {StationDefinition[]} stations - The stations on those lines, not archived
 */

/** Waits between attempts while the orchestrator can't be reached; the last repeats. */
const RETRY_DELAYS_MS = [2000, 5000, 10000, 30000, 60000];

/**
 * Every row of a list endpoint, following pages.
 * @param {string} url_path - With its query, without page or limit
 * @returns {Promise<any[]>}
 */
async function getAll(url_path) {
  const rows = [];
  const sep = url_path.includes('?') ? '&' : '?';
  for (let page = 1; ; page++) {
    const body = await orchestratorGet(`${url_path}${sep}limit=500&page=${page}`);
    rows.push(...(body.data ?? []));
    if (!body.page_context?.has_more) return rows;
  }
}

/**
 * This location's lines and their stations, from the orchestrator.
 *
 * @param {string} location
 * @returns {Promise<Definitions>}
 */
export async function fetchDefinitions(location) {
  const me = await orchestratorGet('/api/v1/me');
  const lines = await getAll(`/api/v1/lines?location=${encodeURIComponent(location)}`);
  const codes = new Set(lines.map((l) => l.code));
  const stations = codes.size === 0 ? [] : (await getAll('/api/v1/stations')).filter((s) => codes.has(s.line));
  return {
    location,
    fetched_at: new Date().toISOString(),
    orchestrator_url: orchestratorUrl(),
    org: me.data?.org ?? null,
    lines,
    stations,
  };
}

/**
 * Write the definitions to `.orchestrator/factory.json` under the factory root.
 *
 * @param {string} root
 * @param {Definitions} definitions
 * @returns {string} The file's path
 */
export function writeFactoryFile(root, definitions) {
  const file = path.join(root, '.orchestrator', 'factory.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(definitions, null, 2) + '\n');
  return file;
}

/** @type {Promise<Definitions> | null} */
let loading = null;

/**
 * The session's definitions: fetched from the orchestrator on the first call, retrying until it
 * answers, and the same for every later call in this process. Writes `.orchestrator/factory.json`.
 *
 * @param {{ root?: string, sleep?: (ms: number) => Promise<void> }} [opts]
 * @returns {Promise<Definitions>}
 */
export function loadDefinitions({ root = process.cwd(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  loading ??= (async () => {
    const location = process.env.FACTORY_LOCATION ?? '';
    for (let attempt = 0; ; attempt++) {
      try {
        const definitions = await fetchDefinitions(location);
        writeFactoryFile(root, definitions);
        if (definitions.lines.length === 0) {
          console.warn(`[Factory] No lines at location '${location}' in the orchestrator: nothing to watch or convey`);
        } else {
          console.log(`[Factory] Definitions: ${definitions.lines.length} line(s), ${definitions.stations.length} station(s) at ${location}`);
        }
        return definitions;
      } catch (err) {
        const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
        console.error(`[Factory] Could not read definitions from the orchestrator (${err.message}); retrying in ${delay / 1000}s`);
        await sleep(delay);
      }
    }
  })();
  return loading;
}

/**
 * Codes of defined stations with no handler folder in `src/stations/` (`<CODE>__<name>/`): their
 * runs would fail with "Unknown station". Empty when the factory has no `src/stations/`.
 *
 * @param {StationDefinition[]} stations
 * @param {string} root - Factory root
 * @returns {string[]}
 */
export function stationsWithoutHandler(stations, root) {
  const dir = path.join(root, 'src', 'stations');
  if (!fs.existsSync(dir)) return [];
  const codes = new Set(
    fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name.split('__')[0]),
  );
  return stations.filter((s) => !codes.has(s.short_code)).map((s) => s.short_code);
}

/** Forget the loaded definitions (tests). */
export function resetDefinitions() {
  loading = null;
}

/**
 * Whether the session runs the station whenever work is waiting.
 * @param {StationDefinition} station
 * @returns {boolean}
 */
export function isAutoDrain(station) {
  return (station.auto_drain_enabled ?? station.watch_enabled) === true;
}
