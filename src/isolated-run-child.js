// @ts-check

/**
 * The child process of an isolated run (see `isolated-run.js`). It receives one task, runs its
 * station's handler, sends `{ output }` or `{ error }` to the factory session, and exits.
 *
 * It exits once the reply is sent, so a timer or open connection the station left behind
 * doesn't keep it alive, and it exits when the factory session goes away.
 */

import { pathToFileURL } from 'node:url';
import { createStationHandler } from './define-station.js';
import { setSessionId } from './factory.js';

process.on('disconnect', () => process.exit(1));

process.once('message', async (/** @type {any} */ message) => {
  const { task, station_path, session_id } = message;
  /** @type {{ output?: any, error?: string }} */
  let reply;
  try {
    setSessionId(session_id);
    const station = (await import(pathToFileURL(station_path).href)).default;
    reply = { output: await createStationHandler(station)(task) };
  } catch (err) {
    reply = { error: err instanceof Error ? err.message : String(err) };
  }
  /** @type {NonNullable<typeof process.send>} */ (process.send)(reply, () => process.exit(0));
});
