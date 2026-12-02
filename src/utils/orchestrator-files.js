// @ts-check

/**
 * Readers for a factory repo's `.orchestrator/` folder: the station and line files that
 * `al-orc lines/stations pull` keep in sync with the orchestrator.
 *
 *   .orchestrator/stations/<CODE>__<snake_name>.json   one station, its `line` names its line
 *   .orchestrator/lines/<CODE>.json                    one line, with its `location`
 */

import fs from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * @param {string} root - Factory repo root
 * @returns {string}
 */
export function stationsDir(root) {
  return path.join(root, '.orchestrator', 'stations');
}

/**
 * @param {string} root - Factory repo root
 * @returns {string}
 */
export function linesDir(root) {
  return path.join(root, '.orchestrator', 'lines');
}

/**
 * Read every `.json` file in a directory. Throws ENOENT when the directory is missing.
 *
 * @param {string} dir
 * @returns {Promise<{ file: string, config: any }[]>}
 */
export async function readJsonDir(dir) {
  const files = await readdir(dir);
  const result = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const raw = await readFile(path.join(dir, file), 'utf8');
    result.push({ file, config: JSON.parse(raw) });
  }
  return result;
}

/**
 * Every station file, sorted by filename. Empty when the folder is missing.
 *
 * @param {string} root - Factory repo root
 * @returns {{ filepath: string, station: any }[]}
 */
export function listStationFiles(root) {
  const dir = stationsDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const filepath = path.join(dir, f);
      return { filepath, station: JSON.parse(fs.readFileSync(filepath, 'utf8')) };
    });
}

/**
 * Find a station by short_code or id: first by filename prefix (`<CODE>__`), then by the
 * `id` or `short_code` inside the file.
 *
 * @param {string} root - Factory repo root
 * @param {string} identifier - Station short_code or id
 * @returns {{ filepath: string, station: any } | null}
 */
export function findStation(root, identifier) {
  const all = listStationFiles(root);
  const by_name = all.find(({ filepath }) => path.basename(filepath).startsWith(`${identifier}__`));
  if (by_name) return by_name;
  return all.find(({ station }) => station.id === identifier || station.short_code === identifier) ?? null;
}

/**
 * Refuse a station file from before lib-factory 0.41: one with `steps` in place of `config`.
 *
 * @param {any} station
 * @param {string} file - For the message
 */
export function assertStationFormat(station, file) {
  if (station.steps !== undefined) {
    throw new Error(
      `${file}: has "steps", the station file format before lib-factory 0.41. Run ` +
        "lib-factory's scripts/migrate-to-stations.js in this factory, then push its stations.",
    );
  }
}
