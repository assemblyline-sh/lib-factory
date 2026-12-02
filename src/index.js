/**
 * @assemblyline/lib-factory
 *
 * The runtime for Assembly Line factories: the factory session loop, steps, bins
 * and workpieces, watchers, and the orchestrator client.
 */

/**
 * A run the orchestrator hands a factory session.
 *
 * @typedef {object} Task
 * @property {string} step_queue_id - Task id, for reporting completion
 * @property {{ code: string, config: object }} [station] - The station to run and its config
 * @property {{ slug: string, config: object }} [step] - The same run by step slug, for a
 *   factory still on `defineStep` (until lib-factory simplify stage 4 contracts it)
 * @property {{ id: string, step_outputs?: Object<string, object> }} work_record - The run's work record
 * @property {string} org_id - Organization ID
 */

// Factory session
export { startFactory } from './factory.js';

// Station handlers: src/stations/<CODE>__<name>/station.js
export { defineStation, createStationHandler } from './define-station.js';
export { discoverStations } from './discover-stations.js';

// Step definition (until lib-factory simplify stage 4 contracts it)
export { defineStep, createHandler } from './define-step.js';

// Step discovery
export { discoverSteps, createGetHandler } from './discover-steps.js';

// Orchestrator integration
export {
  attachDocument,
  attachFile,
  attachReport,
  attachWorkpieces,
} from './orchestrator.js';

// Template rendering
export { renderLocal } from './renderLocal.js';

// Factory repo path conventions
export { bin, workRecordFile } from './factoryPaths.js';

// File utilities
export { listWorkpieces } from './files.js';

// Workpiece-mode step helpers (5-bin doing-bin contract)
export { processWorkpiece } from './utils/workpiece-station.js';
export { logEvent } from './utils/workpiece-log.js';

// General step-authoring helpers
export { pooled } from './utils/pooled.js';
export { stripFrontmatter, countWords } from './utils/markdown.js';

// Watch-triggered stations (event-driven alternative/addition to cron — see
// Stations.watch_enabled): bin-watch for conveyors, intake watch for
// line-heads. startBinWatcher() starts both.
export { startBinWatcher } from './bin-watcher.js';

