/**
 * Factory session polling loop
 *
 * Polls orchestrator for tasks, dispatches to handlers, reports results.
 */

import { validateEnv } from './validate-env.js';
import { moveOldRuntimeFolders } from './factoryPaths.js';
import { buildUserAgent } from './utils/build-user-agent.js';
import { cleanupOrphanedDoing } from './utils/workpiece-station.js';
import { orchestratorUrl } from './utils/orchestrator-url.js';
import { createStationHandler } from './define-station.js';
import { runIsolated } from './isolated-run.js';
import { loadDefinitions } from './definitions.js';
import { checkOutputs } from './check-outputs.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** User agent string (built once at startup) */
let factory_user_agent = null;

/** Session ID assigned by the orchestrator */
let session_id = null;

/** Set when the orchestrator reports our session was deliberately closed */
let is_session_closed = false;

/** Set when another factory session already holds our location — retrying cannot help */
let has_location_conflict = false;

/** Get the current session ID (for use by orchestrator.js helpers) */
export function getSessionId() {
  return session_id;
}

/**
 * Set the session ID in an isolated run's child process, so its attach calls send it
 * @param {string | null} id
 */
export function setSessionId(id) {
  session_id = id;
}

/**
 * Poll the orchestrator for a task
 * @param {string[]} running - Codes of the stations this session is running now; the
 *   orchestrator does not hand out another run of them
 * @returns {Promise<object|null>}
 */
async function pollForTask(running) {
  const url = orchestratorUrl();

  const headers = {
    'api-key': process.env.ORCHESTRATOR_API_KEY,
    'api-secret': process.env.ORCHESTRATOR_API_SECRET,
    'X-Location': process.env.FACTORY_LOCATION,
  };

  if (factory_user_agent) {
    headers['X-Factory-User-Agent'] = factory_user_agent;
  }
  if (session_id) {
    headers['X-Factory-Session'] = session_id;
  }
  if (running.length > 0) {
    headers['X-Exclude-Stations'] = running.join(',');
  }

  try {
    const response = await fetch(`${url}/api/factory/poll`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.text();

      // 409 — another factory session already holds this location. Retrying cannot
      // help (the orchestrator allows one session per location), so say why once and
      // exit rather than logging the same refusal every poll interval forever.
      if (response.status === 409) {
        let message = error;
        try {
          message = JSON.parse(error)?.error?.message || error;
        } catch {
          // Non-JSON body — fall back to the raw text.
        }
        console.error(`[Factory] ${message}`);
        has_location_conflict = true;
        return null;
      }

      console.error('[Factory] Poll failed:', response.status, error);
      return null;
    }

    const data = await response.json();

    // The orchestrator deliberately ended this session — an admin closed it, or
    // it was evicted so another factory session could take the location. Stop polling and
    // let startFactory() exit; a process manager may restart us, and we will then
    // register a fresh session.
    if (data.session_closed) {
      is_session_closed = true;
      return null;
    }

    // Store session ID assigned by the orchestrator
    if (data.session_id && data.session_id !== session_id) {
      if (!session_id) {
        console.log(`[Factory] Session established: ${data.session_id}`);
      }
      session_id = data.session_id;
    }

    return data.task;
  } catch (error) {
    console.error('[Factory] Poll error:', error.message);
    return null;
  }
}

/**
 * Report a run's completion to the orchestrator
 * @param {string} work_record_id
 * @param {object} output
 */
async function reportComplete(work_record_id, output) {
  const url = orchestratorUrl();

  const headers = {
    'api-key': process.env.ORCHESTRATOR_API_KEY,
    'api-secret': process.env.ORCHESTRATOR_API_SECRET,
    'Content-Type': 'application/json',
  };
  if (session_id) {
    headers['X-Factory-Session'] = session_id;
  }

  try {
    const response = await fetch(`${url}/api/factory/complete`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ work_record_id, output }),
    });

    if (!response.ok) {
      const error = await response.text();
      console.error(`[Factory] Complete report failed (wr:${work_record_id}):`, response.status, error);
    }
  } catch (error) {
    console.error(`[Factory] Complete report error (wr:${work_record_id}):`, error.message);
  }
}

/**
 * Report a run's failure to the orchestrator; a retryable one is queued again
 * @param {string} work_record_id
 * @param {string} error
 * @param {boolean} retryable
 */
async function reportFailed(work_record_id, error, retryable = true) {
  const url = orchestratorUrl();

  const headers = {
    'api-key': process.env.ORCHESTRATOR_API_KEY,
    'api-secret': process.env.ORCHESTRATOR_API_SECRET,
    'Content-Type': 'application/json',
  };
  if (session_id) {
    headers['X-Factory-Session'] = session_id;
  }

  try {
    const response = await fetch(`${url}/api/factory/failed`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ work_record_id, error, retryable }),
    });

    if (!response.ok) {
      const err = await response.text();
      console.error(`[Factory] Failed report failed (wr:${work_record_id}):`, response.status, err);
    }
  } catch (err) {
    console.error(`[Factory] Failed report error (wr:${work_record_id}):`, err.message);
  }
}

/**
 * Tell the orchestrator this session is ending, so it can free the location
 * immediately instead of waiting out the 5-minute expiry.
 *
 * Without this, a restart is refused by its own stale session for up to five
 * minutes once one-session-per-location is enforced. Best-effort: shutdown must
 * never hang or fail on a network error, so this swallows everything and is
 * bounded by a short timeout.
 */
async function reportDisconnect() {
  if (!session_id) return;

  const url = orchestratorUrl();

  try {
    await fetch(`${url}/api/factory/disconnect`, {
      method: 'POST',
      headers: {
        'api-key': process.env.ORCHESTRATOR_API_KEY,
        'api-secret': process.env.ORCHESTRATOR_API_SECRET,
        'X-Factory-Session': session_id,
      },
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Orchestrator unreachable or slow — the session expires on its own in 5
    // minutes. Nothing useful to do while shutting down.
  }
}

/**
 * Execute a task with its station's handler, found by code: in this process, or in a child
 * process when the station sets `isolate: true`.
 * @param {any} task
 * @param {Record<string, any>} stations - Station handlers by code
 */
async function executeTask(task, stations) {
  const { work_record } = task;

  const label = task.station?.code ?? 'unknown';
  const definition = stations[label];
  const isolated = Boolean(definition?.isolate);

  console.log(`--- wr:${work_record.id} start${isolated ? ' (isolated)' : ''}`);

  if (!definition) {
    console.error(`[Factory] wr:${work_record.id} No handler for station: ${label}`);
    console.log(`--- wr:${work_record.id} failed`);
    await reportFailed(work_record.id, `Unknown station: ${label}`, false);
    return;
  }

  try {
    const output = isolated
      ? await runIsolated(task, definition._path, session_id)
      : await createStationHandler(definition)(task);
    console.log(`--- wr:${work_record.id} done`);
    await reportComplete(work_record.id, output);
  } catch (error) {
    console.error(`[Factory] wr:${work_record.id} [${label}] error: ${error.message}`);
    console.log(`--- wr:${work_record.id} failed`);
    await reportFailed(work_record.id, error.message, true);
  }
}

/**
 * Start a factory session: the polling loop that runs this factory's stations
 * @param {object} options
 * @param {Record<string, any>} options.stations - Station handlers by code, from `discoverStations()`
 * @param {string} options.callerUrl - import.meta.url from the factory's entry point (for the user-agent)
 */
export async function startFactory({ stations, callerUrl }) {
  if (!stations) throw new Error('startFactory: pass stations (from discoverStations)');
  validateEnv();
  moveOldRuntimeFolders();

  // Build user agent string once at startup
  factory_user_agent = buildUserAgent({ callerUrl });

  const orchestrator_url = orchestratorUrl();
  const poll_interval = parseInt(process.env.POLL_INTERVAL_MS) || 2000;

  console.log('================================================');
  console.log('[Factory] Starting factory session...');
  console.log('[Factory] Orchestrator:', orchestrator_url);
  console.log('[Factory] Location:', process.env.FACTORY_LOCATION);
  console.log('[Factory] Poll interval:', poll_interval, 'ms');
  console.log('[Factory] User-Agent:', factory_user_agent);
  console.log('================================================');

  // The pre-start check: the stations' declared outputs must agree with what the conveyors
  // take from. Exit non-zero before the first poll, so no run is claimed and then dropped.
  const problems = checkOutputs((await loadDefinitions()).stations);
  if (problems.length > 0) {
    console.error(`[Factory] Not starting: ${problems.length} problem(s) with the stations' outputs at '${process.env.FACTORY_LOCATION}'. Fix them in the Orchestrator, then restart:`);
    for (const p of problems) console.error(`[Factory]   - ${p.message}`);
    process.exit(1);
  }

  // Recover from any crash that left a workpiece stranded in a doing/ bin.
  // Safe to call unconditionally — no-op if no stations or no doing/ bins exist.
  const orphans = cleanupOrphanedDoing();
  if (orphans.length > 0) {
    console.log(`[Factory] Orphan cleanup: discarded ${orphans.length} stranded workpiece(s) from doing/:`);
    for (const o of orphans) console.log(`[Factory]   - ${o}`);
  }

  // Runs in progress: work record id → station code. Each poll sends the codes as
  // exclusions, so stations run side by side but no station runs twice at once: two runs of
  // one station would pick up the same workpieces from its input bin.
  /** @type {Map<string, string>} */
  const running_tasks = new Map();
  const running = () => [...new Set(running_tasks.values())];

  // Handle graceful shutdown. Announce departure so the orchestrator can free
  // this location immediately rather than waiting out the 5-minute expiry —
  // pm2 sends SIGINT on restart, so this is the common path, not the rare one.
  let shutting_down = false;
  const shutdown = async (signal) => {
    if (shutting_down) return;
    shutting_down = true;
    console.log(`[Factory] Received ${signal}, shutting down...`);
    await reportDisconnect();
    process.exit(0);
  };

  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });

  while (true) {
    const task = await pollForTask(running());

    // Session closed by the orchestrator — stop. Exit 0 so a process manager
    // restarts us cleanly; we then register a fresh session.
    if (is_session_closed) {
      console.log('[Factory] Session was closed by the orchestrator. Exiting.');
      process.exit(0);
    }

    // Another factory session owns this location. Exit non-zero: a restart would just be
    // refused again, so we want the process to stay down (and a supervisor's
    // restart loop to be visibly failing) rather than spin quietly.
    if (has_location_conflict) {
      console.error(
        `[Factory] Location '${process.env.FACTORY_LOCATION}' is served by another factory session. ` +
        'Stop that session, or set a different FACTORY_LOCATION for this one. Exiting.'
      );
      process.exit(1);
    }

    // Start the task without waiting for it, and keep polling: other stations run while
    // this one does.
    if (task) {
      running_tasks.set(task.work_record.id, task.station?.code ?? 'unknown');
      executeTask(task, stations).finally(() => running_tasks.delete(task.work_record.id));
    }

    await sleep(poll_interval);
  }
}
