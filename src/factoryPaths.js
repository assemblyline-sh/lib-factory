/**
 * Standard factory repo path conventions.
 *
 * Everything the runtime writes lives in `.factory/` at the factory root (gitignored, not
 * synced):
 *   .factory/factory.json                — the definitions the session read at start
 *   .factory/stations/{station}/{type}/  — assembly-line station bins
 *   .factory/work_records/{id}/          — per-run copies of what a run attached
 *   .factory/runs/{CODE}.json            — output of `factory stations run`
 * `temp/` is the factory's own scratch: the lib never writes there.
 *
 * All directories auto-create on first access.
 */

import path from 'node:path';
import fs from 'node:fs';

/** The runtime folder, relative to the factory root. */
export const FACTORY_DIR = '.factory';

const BASE = process.cwd();
const STATIONS = path.join(BASE, FACTORY_DIR, 'stations');
const WORK_RECORDS = path.join(BASE, FACTORY_DIR, 'work_records');

/**
 * Move the runtime folders from where lib-factory before 0.52 kept them: `temp/stations` and
 * `temp/work_records` into `.factory/`. Each moves only when its new place doesn't exist yet; a
 * rename on one disk copies nothing and loses nothing. Runs when the lib is imported, before
 * the bin watcher or a station can create `.factory/stations`. Goes once every factory has
 * started on 0.52 (simplify 9, contract).
 *
 * @param {string} [root] - Factory repo root
 * @returns {string[]} Names of the folders moved
 */
export function moveOldRuntimeFolders(root = process.cwd()) {
  const moved = [];
  for (const name of ['stations', 'work_records']) {
    const from = path.join(root, 'temp', name);
    const to = path.join(root, FACTORY_DIR, name);
    if (!fs.existsSync(from)) continue;
    if (fs.existsSync(to)) {
      console.warn(`[Factory] Both temp/${name} and ${FACTORY_DIR}/${name} exist; ${FACTORY_DIR}/${name} is used. Move what temp/${name} still holds by hand.`);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    console.log(`[Factory] Moved temp/${name} to ${FACTORY_DIR}/${name}`);
    moved.push(name);
  }
  return moved;
}

moveOldRuntimeFolders(BASE);

/**
 * Resolve an assembly-line station bin path.
 *
 * @param {string} station - Process short code (e.g. 'HI1', 'CP1', 'ZP1')
 * @param {string} type - Lifecycle phase ('input', 'doing', 'output', 'done', 'failed')
 * @returns {string} Absolute path to the bin directory (auto-created)
 */
export function bin(station, ...segments) {
  const dir = path.join(STATIONS, station, ...segments);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * The folder that holds every station's folder (not created).
 *
 * @returns {string} Absolute path
 */
export function stationsDir() {
  return STATIONS;
}

/**
 * Resolve a per-work-record scratch directory.
 *
 * @param {string} work_record_id - Work record ID (e.g. 'wr_abc123')
 * @returns {string} Absolute path to the scratch directory (auto-created)
 */
export function workRecordDir(work_record_id) {
  const dir = path.join(WORK_RECORDS, work_record_id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Resolve a file path inside a work record's scratch directory.
 *
 * @param {string} work_record_id - Work record ID
 * @param {string} filename - File name
 * @returns {string} Absolute path to the file
 */
export function workRecordFile(work_record_id, filename) {
  return path.join(workRecordDir(work_record_id), filename);
}
