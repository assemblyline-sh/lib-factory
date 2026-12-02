/**
 * Resolves which stations a factory session should bin-watch trigger, by reading the
 * calling factory's own .orchestrator/ files directly (the same files
 * `al-orc lines/stations pull` keep in sync with the orchestrator).
 *
 * A line owns its location (orchestrator D3): `.orchestrator/lines/*.json`
 * carries `{ code, location }`, and every station file names its line by code.
 * A station is "at this location" when its line's location equals
 * `process.env.FACTORY_LOCATION`. A single factory repo may hold lines at several
 * locations, and a factory session only ever executes tasks for its own — so it
 * must not bin-watch-trigger stations meant for a different one.
 *
 * Eligibility to be watched is `watch_enabled === true` on the station itself —
 * a real orchestrator-side column (Stations.watch_enabled), not a hardcoded list.
 * A station with a `conveyor` is triggered when its `input/` has work (the conveyor fills
 * it: resolveConveyorStations); a line-head with a `watch_path` is intake-watched
 * (resolveIntakeWatchedStations).
 */

import path from 'node:path';
import { readJsonDir, linesDir, stationsDir } from './orchestrator-files.js';

/**
 * @typedef {object} WatchedStation
 * @property {string} station - Short_code, used for logging.
 * @property {string} station_id - The station's database id. `/api/v1/work-records?station=` does an
 *   exact match against this id — unlike `/api/v1/stations/:id/run`, it does NOT resolve short_codes —
 *   so the in-flight check and the trigger call must both use this, not `station`.
 */

/**
 * @typedef {object} IntakeWatchedStation
 * @property {string} station - Short_code, used for logging.
 * @property {string} station_id - The station's database id (see WatchedStation).
 * @property {string} watch_path - Absolute path of the inbox to watch: a folder or a file.
 */

/**
 * Codes of the lines served by this factory session's location.
 *
 * A missing `.orchestrator/lines/` is an error, not "no lines": every station
 * needs a line to be routable, so a repo without line files has not been
 * pulled since lines became an object. Fail at boot rather than silently
 * watch nothing.
 *
 * @returns {Promise<Set<string>>}
 */
async function readLocalLineCodes() {
  const lines_dir = linesDir(process.cwd());
  const factory_location = process.env.FACTORY_LOCATION;

  let lines;
  try {
    lines = await readJsonDir(lines_dir);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    throw new Error(
      `watched-stations: ${lines_dir} does not exist. Lines own their location — ` +
        'run `al-orc lines pull --all && al-orc stations pull --all` in this repo.',
    );
  }

  const codes = new Set();
  for (const { file, config } of lines) {
    if (!config.code) throw new Error(`watched-stations: line file ${file} has no code`);
    if (config.location === factory_location) codes.add(config.code);
  }
  return codes;
}

/**
 * Read every station JSON whose line is served by this factory session's location.
 * @returns {Promise<{ file: string, config: object }[]>}
 */
async function readLocationStations() {
  const stations_dir = stationsDir(process.cwd());
  const local_line_codes = await readLocalLineCodes();
  const stations = await readJsonDir(stations_dir);

  const result = [];
  for (const { file, config } of stations) {
    if (!config.line) {
      throw new Error(`watched-stations: station "${config.short_code}" (${file}) has no line`);
    }
    if (!local_line_codes.has(config.line)) continue;
    result.push({ file, config });
  }
  return result;
}

/**
 * The bins a station's `conveyor.from` names, as a list.
 *
 * @param {any} config - A station file's contents.
 * @returns {string[]}
 */
function conveyorFrom(config) {
  const from = config.conveyor?.from;
  if (!from) return [];
  return Array.isArray(from) ? from : [from];
}

/**
 * A station file's config: `config`, or its one step's config in a file from before
 * lib-factory 0.41 (`steps[0].config`).
 *
 * @param {any} station
 * @returns {Record<string, any>}
 */
function stationConfig(station) {
  return station.config ?? station.steps?.[0]?.config ?? {};
}

/**
 * Throw when a station still has a `lib-factory:move_files` step: the step is gone (stage 3
 * of the simplification), and the station names its source bins in `conveyor.from` instead.
 *
 * @param {string} file
 * @param {any} config
 */
function assertNoMoveStep(file, config) {
  if ((config.steps ?? []).some((/** @type {any} */ s) => s.slug === 'lib-factory:move_files')) {
    throw new Error(
      `watched-stations: station "${config.short_code}" (${file}) has a lib-factory:move_files step, which lib-factory 0.40 removed — ` +
        'name its source bins in "conveyor": { "from": … } instead, drop the step, and push the station',
    );
  }
}

/**
 * Stations at this location whose conveyor the session runs: enabled, not archived, with a
 * `conveyor`. A disabled station is closed, so nothing moves into it.
 *
 * @returns {Promise<import('../conveyor.js').ConveyorStation[]>}
 */
export async function resolveConveyorStations() {
  const stations = await readLocationStations();
  const result = [];
  for (const { file, config } of stations) {
    assertNoMoveStep(file, config);
    const from = conveyorFrom(config);
    if (from.length === 0) continue;
    if (config.is_enabled === false || config.archived_at) continue;
    result.push({ station: config.short_code, from });
  }
  return result;
}

/**
 * @returns {Promise<WatchedStation[]>}
 */
export async function resolveWatchedStations() {
  const stations = await readLocationStations();
  const watched = [];

  for (const { file, config } of stations) {
    if (config.watch_enabled !== true) continue;
    assertNoMoveStep(file, config);

    if (!config.id) {
      throw new Error(`watched-stations: station "${config.short_code}" (${file}) has no id — push it live first`);
    }

    if (config.conveyor) {
      watched.push({ station: config.short_code, station_id: config.id });
      continue;
    }

    // A line-head watching its inbox belongs to the intake watcher.
    if (stationConfig(config).watch_path) continue;
    throw new Error(
      `watched-stations: station "${config.short_code}" (${file}) has watch_enabled but neither a conveyor nor a config watch_path to watch`,
    );
  }

  return watched;
}

/**
 * Line-heads to intake-watch: `watch_enabled` stations with no `conveyor` whose config
 * carries a `watch_path` — the inbox folder or file
 * the line-head drains. A relative `watch_path` resolves against the factory
 * root, the same way steps resolve their own paths.
 *
 * Stations without a `watch_path` are left to resolveWatchedStations(), which
 * also raises the boot error for a `watch_enabled` station with neither.
 *
 * @returns {Promise<IntakeWatchedStation[]>}
 */
export async function resolveIntakeWatchedStations() {
  const stations = await readLocationStations();
  const watched = [];

  for (const { file, config } of stations) {
    if (config.watch_enabled !== true) continue;

    if (config.conveyor) continue;
    const watch_path = stationConfig(config).watch_path;
    if (!watch_path) continue;

    if (!config.id) {
      throw new Error(`watched-stations: station "${config.short_code}" (${file}) has no id — push it live first`);
    }

    watched.push({
      station: config.short_code,
      station_id: config.id,
      watch_path: path.resolve(process.cwd(), watch_path),
    });
  }

  return watched;
}

/**
 * Upstream station codes that a station's conveyor pulls from: the first segment of each
 * `conveyor.from` bin.
 *
 * @param {any} config - A station file's contents.
 * @returns {string[]}
 */
function conveyorSources(config) {
  return conveyorFrom(config).map((b) => b.split('/')[0]).filter(Boolean);
}

/**
 * Short_codes of stations that nothing will ever trigger: enabled, not
 * archived, with NEITHER `schedule_enabled` NOR `watch_enabled`, and either
 *
 *   - a conveyor (`conveyor.from`) — structurally eligible for bin-watch.
 *     This is the gap that let BK-SR sit fully dormant and unnoticed; or
 *   - a line-head that feeds a conveyor on this location — the gap that left
 *     BK-DI0 with no trigger at all.
 *
 * A station that feeds nothing and pulls nothing (a single-station line run by
 * hand) is not flagged. Disabled and archived stations are not flagged either
 * — those are already unambiguous.
 *
 * Informational only — this never throws, just reports.
 *
 * @returns {Promise<string[]>}
 */
export async function findUntriggeredStations() {
  const stations = await readLocationStations();
  const feeding = new Set(stations.flatMap(({ config }) => conveyorSources(config)));
  const untriggered = [];

  for (const { config } of stations) {
    if (config.is_enabled === false) continue;
    if (config.archived_at) continue;
    if (config.schedule_enabled === true || config.watch_enabled === true) continue;

    const is_conveyor = Boolean(config.conveyor);
    if (!is_conveyor && !feeding.has(config.short_code)) continue;

    untriggered.push(config.short_code);
  }

  return untriggered;
}
