// @ts-check

/**
 * Find a factory's station handlers: `src/stations/<CODE>__<name>/station.js`, one per folder.
 * Other files in a station's folder (helpers, templates, prompts) are not imported.
 *
 * A folder's code (before `__`) must equal its handler's `code`, so a renamed folder or a
 * copied file can't silently run under the wrong station.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { isStationDefinition } from './define-station.js';

/**
 * @typedef {import('./define-station.js').StationDefinition<any, any> & { _file: string, _path: string }} DiscoveredStation
 */

/**
 * @param {string | URL} stations_dir - `src/stations` (a path, or `new URL('./stations', import.meta.url)`)
 * @returns {Promise<Record<string, DiscoveredStation>>} Handlers keyed by station code
 */
export async function discoverStations(stations_dir) {
  const dir = stations_dir instanceof URL ? fileURLToPath(stations_dir) : stations_dir;
  /** @type {Record<string, DiscoveredStation>} */
  const stations = {};
  if (!fs.existsSync(dir)) return stations;

  const folders = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  for (const folder of folders) {
    const file = path.join(dir, folder, 'station.js');
    if (!fs.existsSync(file)) continue;

    const module = await import(pathToFileURL(file).href);
    const station = module.default;
    if (!isStationDefinition(station)) {
      throw new Error(`${file}: the default export is not defineStation(...)`);
    }
    if (station.enabled === false) {
      console.log(`[Factory] Skipping disabled station: ${station.code}`);
      continue;
    }

    const folder_code = folder.split('__')[0];
    if (folder_code !== station.code) {
      throw new Error(`${file}: code '${station.code}' doesn't match its folder '${folder}'`);
    }
    if (stations[station.code]) {
      throw new Error(`Two stations with code '${station.code}': ${stations[station.code]._file} and ${path.join(folder, 'station.js')}`);
    }
    stations[station.code] = Object.assign(station, { _file: path.join(folder, 'station.js'), _path: file });
  }

  console.log(`[Factory] Discovered ${Object.keys(stations).length} stations`);
  return stations;
}
