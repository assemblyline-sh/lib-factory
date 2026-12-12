/**
 * @assemblyline/lib-factory
 *
 * The runtime for Assembly Line factories: the factory session loop, stations, bins
 * and workpieces, watchers, and the orchestrator client.
 */

/**
 * A run the orchestrator hands a factory session. The session reports its outcome by the
 * work record's id.
 *
 * @typedef {object} Task
 * @property {{ code: string, config: object, outputs?: import('./check-outputs.js').Output[] | null }} station - The station to run, its config and its declared outputs
 * @property {{ id: string }} work_record - The run's work record
 * @property {string} org_id - Organization ID
 */

/**
 * Types for station code, e.g. `@param {import('@assemblyline/lib-factory').StationContext} ctx`.
 *
 * @typedef {import('./define-station.js').StationContext} StationContext
 * @typedef {import('./each-workpiece.js').Workpiece} Workpiece
 * @typedef {import('./each-workpiece.js').WorkpieceResult} WorkpieceResult
 * @typedef {import('./seed.js').SeedOptions} SeedOptions
 * @typedef {import('./seed.js').SeedResult} SeedResult
 * @typedef {import('./seed.js').Cursor} Cursor
 * @typedef {import('./claude.js').ClaudeCall} ClaudeCall
 * @typedef {import('./check-outputs.js').Output} Output
 */

// Factory session
export { startFactory } from './factory.js';

// Station handlers: src/stations/<CODE>__<name>/station.js
export { defineStation, createStationHandler } from './define-station.js';
export { discoverStations } from './discover-stations.js';

// Template rendering
export { renderLocal } from './renderLocal.js';

// Factory repo path conventions
export { bin, workRecordFile } from './factoryPaths.js';

// File utilities
export { listWorkpieces, listWorkpieceBatch, hasWorkpiece, isSubBinDir } from './files.js';

// Workpieces: ctx.eachWorkpiece runs the doing-bin contract; StopError stops a batch
export { StopError } from './utils/workpiece-station.js';
export { checkOutputs, outputsShapeProblems } from './check-outputs.js';
export { logEvent } from './utils/workpiece-log.js';

// General station-authoring helpers
export { pooled } from './utils/pooled.js';
export { stripFrontmatter, countWords } from './utils/markdown.js';

// A structured call to the Claude Code CLI (`claude -p`) on the host's login
export { runClaude, userTurnWithImages } from './claude.js';

// Auto-drain stations (event-driven alternative/addition to cron — see
// Stations.auto_drain_enabled): bin-watch for conveyors, intake watch for
// line-heads. startBinWatcher() starts both.
export { startBinWatcher } from './bin-watcher.js';

