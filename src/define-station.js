// @ts-check

/**
 * @fileoverview
 * A station's handler: what the station does when it runs.
 *
 * ```javascript
 * // src/stations/EM1__classify_email/station.js
 * import { defineStation } from '@assemblyline/lib-factory';
 * import { z } from 'zod';
 *
 * export default defineStation({
 *   code: 'EM1',
 *   configSchema: z.object({ batch_size: z.number().default(50) }),
 *   execute: async (config, context) => {
 *     return { classified: 12 };
 *   },
 * });
 * ```
 *
 * The station's name, description, trigger and config live in its station file
 * (`.orchestrator/stations/<CODE>__<name>.json`); the handler is found by `code`.
 */

/**
 * @typedef {object} StationContext
 * @property {{ id: string }} work_record - The run's work record
 * @property {string} step_queue_id - The task id, for reporting
 * @property {string} org_id - Organization ID
 * @property {{ code: string }} station - The station being run
 */

/**
 * @template TConfig, TOutput
 * @typedef {object} StationDefinition
 * @property {string} code - The station's short code (`EM1`); the handler is found by it
 * @property {import('zod').ZodType<TConfig>} [configSchema] - Validates and defaults the config
 * @property {(config: TConfig, context: StationContext) => Promise<TOutput>} execute - What the station does; its return value is the run's output
 * @property {boolean} [enabled] - Whether the station is discovered (default: true)
 * @property {boolean} [__isStationDefinition] - Internal marker
 */

/**
 * Define a station's handler.
 *
 * @template TConfig, TOutput
 * @param {StationDefinition<TConfig, TOutput>} definition
 * @returns {StationDefinition<TConfig, TOutput>}
 */
export function defineStation(definition) {
  const { code, configSchema, execute, enabled = true } = definition;
  if (!code) throw new Error('defineStation: code is required');
  if (typeof execute !== 'function') throw new Error('defineStation: execute must be a function');
  return { code, configSchema, execute, enabled, __isStationDefinition: true };
}

/**
 * @param {any} value
 * @returns {boolean}
 */
export function isStationDefinition(value) {
  return Boolean(value && value.__isStationDefinition === true && typeof value.execute === 'function');
}

/**
 * The handler a factory session calls with a task: validates the config with
 * `configSchema`, runs `execute`, and returns its output.
 *
 * @param {StationDefinition<any, any>} definition
 * @returns {(task: import('./index.js').Task) => Promise<any>}
 */
export function createStationHandler(definition) {
  const { code, configSchema, execute } = definition;

  return async function handler(task) {
    const { work_record, step_queue_id, org_id } = task;
    const raw_config = task.station?.config ?? task.step?.config ?? {};
    console.log(`[${code}] Config:`, JSON.stringify(raw_config));

    let config = raw_config;
    if (configSchema) {
      const result = configSchema.safeParse(raw_config);
      if (!result.success) {
        const errors = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
        throw new Error(`[${code}] Invalid config:\n${errors}`);
      }
      config = result.data;
    }

    return execute(config, { work_record, step_queue_id, org_id, station: { code } });
  };
}
