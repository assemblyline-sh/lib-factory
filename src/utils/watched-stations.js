// @ts-check
/**
 * Which stations the factory session conveys into and triggers, from the definitions it read
 * from the orchestrator at start (`loadDefinitions`): the stations on the lines at this
 * session's location, not archived.
 *
 * - **Conveyor:** an enabled station with a `conveyor` gets workpieces moved into its `input/`.
 * - **Auto-drain** (`auto_drain_enabled`): the session triggers a run whenever work is waiting,
 *   in `input/` for a station with a conveyor (the bin watcher), in the inbox
 *   (`config.watch_path`) for a line-head (the intake watcher).
 */

import path from 'node:path';
import { isAutoDrain } from '../definitions.js';

/**
 * @typedef {import('../definitions.js').StationDefinition} StationDefinition
 */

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
 * A station nothing should run: turned off (`is_enabled: false`) or archived.
 *
 * @param {StationDefinition} station
 * @returns {boolean}
 */
function isClosed(station) {
  return station.is_enabled === false || Boolean(station.archived_at);
}

/**
 * The bins a station's `conveyor.from` names, as a list.
 *
 * @param {StationDefinition} station
 * @returns {string[]}
 */
function conveyorFrom(station) {
  const from = station.conveyor?.from;
  if (!from) return [];
  return Array.isArray(from) ? from : [from];
}

/**
 * Stations whose conveyor the session runs: enabled, not archived, with a `conveyor`. A
 * disabled station is closed, so nothing moves into it.
 *
 * @param {StationDefinition[]} stations
 * @returns {import('../conveyor.js').ConveyorStation[]}
 */
export function resolveConveyorStations(stations) {
  const result = [];
  for (const station of stations) {
    const from = conveyorFrom(station);
    if (from.length === 0) continue;
    if (isClosed(station)) continue;
    result.push({ station: station.short_code, from });
  }
  return result;
}

/**
 * Auto-drain stations with a conveyor, enabled and not archived: the bin watcher triggers
 * them when `input/` has work.
 * An auto-drain station with neither a conveyor nor a `watch_path` has nothing to watch: it is
 * logged and skipped.
 *
 * @param {StationDefinition[]} stations
 * @returns {WatchedStation[]}
 */
export function resolveWatchedStations(stations) {
  const watched = [];
  for (const station of stations) {
    if (!isAutoDrain(station) || isClosed(station)) continue;
    if (station.conveyor) {
      watched.push({ station: station.short_code, station_id: station.id });
      continue;
    }
    // A line-head watching its inbox belongs to the intake watcher.
    if (station.config?.watch_path) continue;
    console.warn(
      `[bin-watcher] ${station.short_code} has auto_drain_enabled but neither a conveyor nor a config watch_path: nothing to watch`,
    );
  }
  return watched;
}

/**
 * Line-heads to intake-watch: auto-drain stations with no `conveyor` whose config carries a
 * `watch_path`, the inbox folder or file the line-head drains. A relative `watch_path` resolves
 * against the factory root, the same way stations resolve their own paths.
 *
 * @param {StationDefinition[]} stations
 * @param {string} [root] - Factory root
 * @returns {IntakeWatchedStation[]}
 */
export function resolveIntakeWatchedStations(stations, root = process.cwd()) {
  const watched = [];
  for (const station of stations) {
    if (!isAutoDrain(station) || isClosed(station)) continue;
    if (station.conveyor) continue;
    const watch_path = station.config?.watch_path;
    if (!watch_path) continue;
    watched.push({
      station: station.short_code,
      station_id: station.id,
      watch_path: path.resolve(root, watch_path),
    });
  }
  return watched;
}

/**
 * Upstream station codes that a station's conveyor pulls from: the first segment of each
 * `conveyor.from` bin.
 *
 * @param {StationDefinition} station
 * @returns {string[]}
 */
function conveyorSources(station) {
  return conveyorFrom(station).map((b) => b.split('/')[0]).filter(Boolean);
}

/**
 * Short_codes of stations that nothing will ever trigger: enabled, not archived, with NEITHER
 * `schedule_enabled` NOR auto-drain, and either
 *
 *   - a conveyor (`conveyor.from`): structurally eligible for auto-drain. This is the gap that
 *     let BK-SR sit fully dormant and unnoticed; or
 *   - a line-head that feeds a conveyor on this location: the gap that left BK-DI0 with no
 *     trigger at all.
 *
 * A station that feeds nothing and pulls nothing (a single-station line run by hand) is not
 * flagged. Disabled and archived stations are not flagged either. Informational only.
 *
 * @param {StationDefinition[]} stations
 * @returns {string[]}
 */
export function findUntriggeredStations(stations) {
  const feeding = new Set(stations.flatMap(conveyorSources));
  const untriggered = [];

  for (const station of stations) {
    if (station.is_enabled === false) continue;
    if (station.archived_at) continue;
    if (station.schedule_enabled === true || isAutoDrain(station)) continue;

    const is_conveyor = Boolean(station.conveyor);
    if (!is_conveyor && !feeding.has(station.short_code)) continue;

    untriggered.push(station.short_code);
  }

  return untriggered;
}
