/**
 * Bin-watch station triggering: replaces blind cron polling for downstream
 * conveyor stations with a factory-local loop that triggers a run only when
 * the station's own `input` bin has work. The conveyor (conveyor.js) fills
 * `input/` from the bins the station's `conveyor.from` names.
 *
 * Runs concurrently with startFactory()'s own poll loop — both are
 * cooperative async loops in the same process; startBinWatcher() resolves
 * once the definitions are read from the orchestrator (loadDefinitions) and returns.
 */

import { bin, moveOldRuntimeFolders } from './factoryPaths.js';
import { hasWorkpiece } from './files.js';
import { resolveWatchedStations, resolveConveyorStations, findUntriggeredStations } from './utils/watched-stations.js';
import { startIntakeWatcher } from './intake-watcher.js';
import { startConveyor } from './conveyor.js';
import { hasInFlightRun, triggerStationRun } from './utils/bin-watch-trigger.js';
import { loadDefinitions, stationsWithoutHandler } from './definitions.js';

const DEFAULT_INTERVAL_MS = 10_000;

/**
 * True when the given station's bin has at least one workpiece in it. It
 * applies the same per-folder test the conveyor uses to pick what it moves
 * (files.js), but stops at the first hit: the watcher asks only whether there
 * is work, and a big input bin makes the full list expensive.
 *
 * @param {string} station
 * @param {string} binName
 * @returns {Promise<boolean>}
 */
export async function binHasWorkpieces(station, binName) {
  return hasWorkpiece(bin(station, binName));
}

/**
 * Check each watched station and trigger a run when its `input` bin holds a
 * workpiece and no run is already in flight for that station. A run takes at
 * most its batch, so a backlog triggers the next run once this one is done.
 *
 * Errors on one station never block the rest — logged and skipped.
 *
 * @param {import('./utils/watched-stations.js').WatchedStation[]} watched
 */
export async function checkAndTrigger(watched) {
  for (const { station, station_id } of watched) {
    try {
      if (!(await binHasWorkpieces(station, 'input'))) continue;

      // Must check/trigger by station_id, not the short_code in `station` —
      // see the WatchedStation typedef in watched-stations.js for why.
      if (await hasInFlightRun(station_id)) continue;

      const { work_record_id } = await triggerStationRun(station_id);
      console.log(`[bin-watcher] triggered ${station} (work_record_id=${work_record_id})`);
    } catch (err) {
      console.error(`[bin-watcher] ${station}: ${err.message}`);
    }
  }
}

/**
 * Start the bin-watch loop: reads the definitions from the orchestrator, resolves the
 * watch-list once, then re-checks it on an interval. Also starts the conveyor (conveyor.js,
 * every 2 s) for stations with a `conveyor`, and the intake watcher (intake-watcher.js) for
 * auto-drain line-heads, so a factory's entry point needs only this one call. Warns once at
 * startup about any conveyor, or line-head feeding one, that's neither cron'd nor auto-drain —
 * see findUntriggeredStations().
 *
 * @param {object} [opts]
 * @param {number} [opts.intervalMs]
 * @param {number} [opts.conveyorIntervalMs]
 * @returns {Promise<{ stop: () => void }>}
 */
export async function startBinWatcher(opts = {}) {
  moveOldRuntimeFolders();
  const interval_ms = opts.intervalMs ?? DEFAULT_INTERVAL_MS;
  const { stations } = await loadDefinitions();
  for (const code of stationsWithoutHandler(stations, process.cwd())) {
    console.warn(`[Factory] ${code} is defined but has no handler in src/stations/`);
  }
  const watched = resolveWatchedStations(stations);
  const conveyor = startConveyor(resolveConveyorStations(stations), { intervalMs: opts.conveyorIntervalMs });

  const untriggered = findUntriggeredStations(stations);
  if (untriggered.length > 0) {
    console.warn(
      `[bin-watcher] ${untriggered.length} station(s) have neither schedule_enabled nor auto_drain_enabled — nothing triggers them: ${untriggered.join(', ')}`,
    );
  }

  const intake = await startIntakeWatcher({ intervalMs: interval_ms });

  const timer = setInterval(() => {
    checkAndTrigger(watched).catch(err => {
      console.error(`[bin-watcher] tick failed: ${err.message}`);
    });
  }, interval_ms);
  timer.unref();

  return {
    stop: () => {
      clearInterval(timer);
      conveyor.stop();
      intake.stop();
    },
  };
}
