// @ts-check

/**
 * Run one task of an `isolate: true` station in its own child process.
 *
 * The factory session's process keeps polling, running the conveyor and watchers, and serving
 * other stations while the station works: its CPU work blocks only the child, and a crash
 * (or `process.exit`, or running out of memory) ends only the child. The child
 * (`isolated-run-child.js`) imports the station from its file, runs the same handler an
 * in-process run gets, and sends back the output or the error message.
 */

import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHILD = fileURLToPath(new URL('./isolated-run-child.js', import.meta.url));

/**
 * @param {import('./index.js').Task} task
 * @param {string | undefined} station_path - Absolute path of the station's `station.js`, from `discoverStations`
 * @param {string | null} session_id - The factory session's id, so the child's attach calls send it
 * @returns {Promise<any>} The station's output
 */
export function runIsolated(task, station_path, session_id) {
  if (!station_path) {
    return Promise.reject(new Error(`isolate: true needs the station's file; pass stations from discoverStations`));
  }

  return new Promise((resolve, reject) => {
    const child = fork(CHILD);

    /** @type {{ output?: any, error?: string } | null} */
    let reply = null;
    child.on('message', (message) => { reply = /** @type {any} */ (message); });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (reply && reply.error !== undefined) return reject(new Error(reply.error));
      if (reply) return resolve(reply.output);
      reject(new Error(`Isolated run ended without a result (${signal ? `signal ${signal}` : `exit code ${code}`})`));
    });

    child.send({ task, station_path, session_id });
  });
}
