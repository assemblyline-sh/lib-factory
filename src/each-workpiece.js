// @ts-check

/**
 * @fileoverview
 * `ctx.eachWorkpiece(fn)`: the loop a station that works through workpieces would otherwise
 * write itself. It takes a batch from the station's `input/`, runs `fn` on each under the
 * doing-bin contract with up to `concurrency` at once, moves each to `output/` or
 * `output/<sub_bin>/`, and reports every workpiece to the run once, at the end. A workpiece
 * whose `fn` returns `{ wait: '<reason>' }` stays in `input/` for a later run and isn't
 * reported (where waiting work should sit is an open question:
 * docs/issues/method-waiting-work-sits-in-input.md).
 */

import fs from 'node:fs';
import path from 'node:path';
import { bin } from './factoryPaths.js';
import { listWorkpieceBatch } from './files.js';
import { pooled } from './utils/pooled.js';
import { processWorkpiece, StopError } from './utils/workpiece-station.js';
import { logEvent } from './utils/workpiece-log.js';

/**
 * The workpiece `fn` works on: its folder in `doing/`, with helpers for files in it.
 *
 * @typedef {object} Workpiece
 * @property {string} id - The workpiece's folder name
 * @property {string} dir - Its folder: in `doing/`, or for `ctx.seed` the one being built in `output/`
 * @property {(name: string) => any} readJson - Parse a JSON file in the folder
 * @property {(name: string, value: unknown) => void} writeJson - Write a JSON file in the folder
 * @property {(name: string) => string} readText - Read a text file in the folder
 * @property {(name: string, text: string) => void} writeText - Write a text file in the folder
 * @property {(event: string, details?: Record<string, unknown>) => void} log - Append an event to its `log.jsonl`
 */

/**
 * One workpiece's row: what `fn` returned, with its id and status, or its error.
 *
 * @typedef {({ workpiece_id: string, status: 'done', sub_bin?: string } & Record<string, any>)
 *   | ({ workpiece_id: string, status: 'waiting', wait: string } & Record<string, any>)
 *   | { workpiece_id: string, status: 'failed', error: string }} WorkpieceResult
 */

/**
 * @typedef {object} WorkpieceCounts
 * @property {number} done - Workpieces that finished
 * @property {number} failed - Workpieces that failed (now in `failed/`)
 * @property {number} waiting - Workpieces that returned `{ wait }` and stay in `input/`
 * @property {Record<string, number>} sub_bins - Finished workpieces by the sub-bin they went to
 */

/**
 * @typedef {(fn: (wp: Workpiece) => Promise<Record<string, any> | void>) =>
 *   Promise<{ results: WorkpieceResult[], counts: WorkpieceCounts }>} EachWorkpiece
 */

/**
 * @param {object} args
 * @param {string} args.code
 * @param {string} args.work_record_id
 * @param {string} args.dir
 * @returns {Workpiece}
 */
export function makeWorkpiece({ code, work_record_id, dir }) {
  return {
    id: path.basename(dir),
    dir,
    readJson: (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')),
    writeJson: (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2)),
    readText: (name) => fs.readFileSync(path.join(dir, name), 'utf8'),
    writeText: (name, text) => fs.writeFileSync(path.join(dir, name), text),
    log: (event, details) => logEvent(dir, code, work_record_id, event, details),
  };
}

/**
 * @param {string} code
 * @param {Record<string, any>} config
 * @param {'batch_size' | 'concurrency'} key
 * @returns {number}
 */
function positiveInt(code, config, key) {
  const value = config?.[key];
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(
      `[${code}] ctx.eachWorkpiece needs config.${key}, a positive integer: declare it in the station's configSchema`,
    );
  }
  return value;
}

/**
 * Build `ctx.eachWorkpiece` for one run.
 *
 * @param {object} args
 * @param {string} args.code - Station code
 * @param {string} args.work_record_id - The run's work record
 * @param {Record<string, any>} args.config - The run's validated config; holds `batch_size` and `concurrency`
 * @param {(workpieces: Record<string, 'done' | 'failed'>) => Promise<boolean>} args.attachWorkpieces - Bound to the run
 * @param {import('./check-outputs.js').Output[] | null} [args.outputs] - The station's declared outputs, from the Orchestrator
 * @returns {EachWorkpiece}
 */
export function createEachWorkpiece({ code, work_record_id, config, attachWorkpieces, outputs = null }) {
  return async function eachWorkpiece(fn) {
    const batch_size = positiveInt(code, config, 'batch_size');
    const concurrency = positiveInt(code, config, 'concurrency');
    const batch = listWorkpieceBatch(bin(code, 'input'), batch_size);

    /** @type {StopError | null} */
    let stopped = null;

    /** @type {(WorkpieceResult | null)[]} */
    const rows = await pooled(batch, concurrency, async (workpiece_id) => {
      if (stopped) return null;
      try {
        const run = await processWorkpiece({
          station: code,
          workpiece_id,
          work_record_id,
          outputs,
          body: async (dir) => (await fn(makeWorkpiece({ code, work_record_id, dir }))) ?? {},
        });
        if (run.status === 'failed') {
          console.error(`[${code}] ${workpiece_id} failed: ${run.error.message}`);
          return { workpiece_id, status: 'failed', error: run.error.message };
        }
        if (run.status === 'waiting') return { ...run.value, workpiece_id, status: 'waiting', wait: run.wait };
        return { ...run.value, workpiece_id, status: 'done' };
      } catch (err) {
        if (!(err instanceof StopError)) throw err;
        stopped = stopped ?? err;
        return null;
      }
    });

    const results = /** @type {WorkpieceResult[]} */ (rows.filter(Boolean));

    /** @type {Record<string, 'done' | 'failed'>} */
    const workpieces = {};
    /** @type {WorkpieceCounts} */
    const counts = { done: 0, failed: 0, waiting: 0, sub_bins: {} };
    for (const row of results) {
      counts[row.status] += 1;
      if (row.status === 'waiting') continue;
      workpieces[row.workpiece_id] = row.status;
      if (row.status === 'done' && row.sub_bin) {
        counts.sub_bins[row.sub_bin] = (counts.sub_bins[row.sub_bin] ?? 0) + 1;
      }
    }
    await attachWorkpieces(workpieces);

    console.log(`[${code}] ${counts.done} done, ${counts.failed} failed, ${counts.waiting} waiting of ${batch.length}`);
    if (stopped) throw stopped;
    return { results, counts };
  };
}
