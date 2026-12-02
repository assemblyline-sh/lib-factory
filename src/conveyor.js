// @ts-check
/**
 * The conveyor: moves workpieces into a station's `input/` from the bins its `conveyor.from`
 * names, as soon as they are ready. It runs in the factory session, with no work record and
 * no batch size; the station's own run takes a batch from `input/`.
 *
 *   { "short_code": "EM1", "conveyor": { "from": "EM0/output" }, ... }
 *   { "short_code": "JB1", "conveyor": { "from": ["JB0a/output", "JB0b/output"] }, ... }
 *
 * - A disabled or archived station is closed: nothing moves into it.
 * - A workpiece whose folder or any file in it changed in the last `settle_ms` is left for a
 *   later scan, so a folder still being written (a line-head seeding it file by file, or a
 *   copy by hand) never moves half-done.
 * - Each workpiece moves on its own. One that fails is logged and the rest go on; one that
 *   vanished between listing and moving (another process took it) is skipped.
 * - Each move appends `{ts, station, event: "conveyed", from}` to the workpiece's `log.jsonl`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { bin } from './factoryPaths.js';
import { listWorkpieces, moveWorkpiece } from './files.js';
import { logEvent } from './utils/workpiece-log.js';

export const DEFAULT_CONVEYOR_INTERVAL_MS = 2_000;
export const DEFAULT_SETTLE_MS = 5_000;

/**
 * @typedef {object} ConveyorStation
 * @property {string} station - Short code; its `input/` is the target.
 * @property {string[]} from - Source bins, e.g. `EM0/output` or `EM1/output/transaction`.
 */

/**
 * @typedef {object} ConveyResult
 * @property {{ station: string, workpiece_id: string, from: string }[]} moved
 * @property {{ station: string, workpiece_id: string, from: string }[]} settling - Changed too recently; left for a later scan
 * @property {{ station: string, workpiece_id: string, from: string, error: string }[]} failed
 */

/**
 * The newest modification time of a folder and everything in it.
 *
 * @param {string} dir
 * @returns {number} Milliseconds since the epoch
 */
export function newestMtimeMs(dir) {
  let newest = fs.statSync(dir).mtimeMs;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const mtime = entry.isDirectory() ? newestMtimeMs(full) : fs.lstatSync(full).mtimeMs;
    if (mtime > newest) newest = mtime;
  }
  return newest;
}

/**
 * Split `EM1/output/transaction` into `['EM1', 'output', 'transaction']`.
 *
 * @param {string} bin_path
 * @returns {string[]}
 */
function binSegments(bin_path) {
  return bin_path.split('/').filter(Boolean);
}

/**
 * One pass: move every ready workpiece from each station's `from` bins into its `input/`.
 *
 * @param {ConveyorStation[]} stations
 * @param {{ settle_ms?: number, now?: number }} [opts]
 * @returns {ConveyResult}
 */
export function conveyOnce(stations, opts = {}) {
  const settle_ms = opts.settle_ms ?? DEFAULT_SETTLE_MS;
  const now = opts.now ?? Date.now();
  /** @type {ConveyResult} */
  const result = { moved: [], settling: [], failed: [] };

  for (const { station, from } of stations) {
    const input_dir = bin(station, 'input');
    for (const from_bin of from) {
      const source_dir = bin(...binSegments(from_bin));
      for (const workpiece_id of listWorkpieces(source_dir)) {
        const src = path.join(source_dir, workpiece_id);
        const dst = path.join(input_dir, workpiece_id);
        try {
          if (settle_ms > 0 && now - newestMtimeMs(src) < settle_ms) {
            result.settling.push({ station, workpiece_id, from: from_bin });
            continue;
          }
          moveWorkpiece(src, dst);
        } catch (err) {
          const e = /** @type {NodeJS.ErrnoException} */ (err);
          if (e.code === 'ENOENT' && !fs.existsSync(src)) continue; // taken by someone else
          console.error(`[conveyor] ${station}: ${workpiece_id} from ${from_bin} failed: ${e.message}`);
          if (fs.existsSync(src)) logEvent(src, station, undefined, 'convey_failed', { from: from_bin, error: e.message });
          result.failed.push({ station, workpiece_id, from: from_bin, error: e.message });
          continue;
        }
        logEvent(dst, station, undefined, 'conveyed', { from: from_bin });
        result.moved.push({ station, workpiece_id, from: from_bin });
      }
    }
  }

  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const { station, from } of result.moved) {
    const key = `${station} from ${from}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [key, count] of counts) console.log(`[conveyor] ${key}: moved ${count}`);

  return result;
}

/**
 * Run conveyOnce now and then on an interval. Errors are logged; the loop keeps going.
 *
 * @param {ConveyorStation[]} stations
 * @param {{ intervalMs?: number, settle_ms?: number }} [opts]
 * @returns {{ stop: () => void }}
 */
export function startConveyor(stations, opts = {}) {
  if (stations.length === 0) return { stop: () => {} };
  const interval_ms = opts.intervalMs ?? DEFAULT_CONVEYOR_INTERVAL_MS;
  const tick = () => {
    try {
      conveyOnce(stations, { settle_ms: opts.settle_ms });
    } catch (err) {
      console.error(`[conveyor] tick failed: ${/** @type {Error} */ (err).message}`);
    }
  };
  console.log(`[conveyor] ${stations.length} station(s), every ${interval_ms / 1000}s: ${stations.map((s) => s.station).join(', ')}`);
  tick();
  const timer = setInterval(tick, interval_ms);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
