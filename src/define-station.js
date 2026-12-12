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
 *   execute: async (config, ctx) => {
 *     await ctx.attachReport('# Classified 12');
 *     return { classified: 12 };
 *   },
 * });
 * ```
 *
 * The station's name, description, triggers and config live in the Orchestrator, which the
 * factory session reads at start; the handler is found by `code`.
 */

import { attachDocument, attachFile, attachReport, attachWorkpieces } from './orchestrator.js';
import { createEachWorkpiece } from './each-workpiece.js';
import { createSeed } from './seed.js';

/**
 * What a station's `execute` gets besides its config: which run this is, and the calls that
 * attach things to that run's work record.
 *
 * @typedef {object} StationContext
 * @property {{ id: string }} work_record - The run's work record
 * @property {string} org_id - Organization ID
 * @property {{ code: string }} station - The station being run
 * @property {(content: string) => Promise<boolean>} attachReport - Attach the run's summary report (markdown)
 * @property {(title: string, content: string) => Promise<boolean>} attachDocument - Attach a supporting markdown document
 * @property {(title: string, filepath: string) => Promise<boolean>} attachFile - Attach a file from disk
 * @property {import('./each-workpiece.js').EachWorkpiece} eachWorkpiece - Work through a batch of `input/`; reads `config.batch_size` and `config.concurrency`
 * @property {import('./seed.js').Seed} seed - A line head creates a workpiece in its `output/`; the lib keeps the intake registry and reports what was seeded
 * @property {import('./seed.js').Cursor} cursor - A line head's bookmark in its source, saved when the run ends cleanly
 */

/**
 * The context for one run. Each attach call is bound to the run's work record. `finish` is the
 * lib's, not the station's: the handler calls it when `execute` ends, to report what was seeded
 * and save the cursor.
 *
 * @param {object} args
 * @param {{ id: string }} args.work_record
 * @param {string} args.org_id
 * @param {string} args.code
 * @param {Record<string, any>} args.config - The run's validated config
 * @param {boolean} [args.local] - A local run (`factory stations run`): attachments stay on disk
 * @param {import('./check-outputs.js').Output[] | null} [args.outputs] - The station's declared outputs
 * @returns {{ ctx: StationContext, finish: (args: { threw: boolean }) => Promise<void> }}
 */
export function createStationContext({ work_record, org_id, code, config, local = false, outputs = null }) {
  const id = work_record.id;
  /** @param {Record<string, 'done' | 'failed'>} workpieces */
  const attachRunWorkpieces = (workpieces) => attachWorkpieces(id, workpieces, local);
  const { seed, cursor, finish } = createSeed({ code, work_record_id: id, config, attachWorkpieces: attachRunWorkpieces });
  const ctx = {
    work_record,
    org_id,
    station: { code },
    attachReport: (content) => attachReport(id, content, local),
    attachDocument: (title, content) => attachDocument(id, title, content, local),
    attachFile: (title, filepath) => attachFile(id, title, filepath, local),
    eachWorkpiece: createEachWorkpiece({ code, work_record_id: id, config, attachWorkpieces: attachRunWorkpieces, outputs }),
    seed,
    cursor,
  };
  return { ctx, finish };
}

/**
 * @template TConfig, TOutput
 * @typedef {object} StationDefinition
 * @property {string} code - The station's short code (`EM1`); the handler is found by it
 * @property {import('zod').ZodType<TConfig>} [configSchema] - Validates and defaults the config
 * @property {(config: TConfig, context: StationContext) => Promise<TOutput>} execute - What the station does; its return value is the run's output
 * @property {boolean} [isolate] - Run each run in its own child process, so the station's CPU work or a crash can't stall or end the factory session and other stations (default: false)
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
  const { code, configSchema, execute, isolate = false } = definition;
  if (!code) throw new Error('defineStation: code is required');
  if (typeof execute !== 'function') throw new Error('defineStation: execute must be a function');
  if ('enabled' in definition) {
    throw new Error(`defineStation: ${code} sets enabled, which is gone; turn a station off in the Orchestrator (is_enabled)`);
  }
  return { code, configSchema, execute, isolate, __isStationDefinition: true };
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
 * `configSchema`, runs `execute`, and returns its output. When `execute` ends, even with a
 * throw, the run reports what `ctx.seed` created.
 *
 * @param {StationDefinition<any, any>} definition
 * @param {{ local?: boolean }} [options] - `local`: a `factory stations run`; attachments stay on disk
 * @returns {(task: import('./index.js').Task) => Promise<any>}
 */
export function createStationHandler(definition, { local = false } = {}) {
  const { code, configSchema, execute } = definition;

  return async function handler(task) {
    const { work_record, org_id } = task;
    const raw_config = task.station?.config ?? {};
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

    const { ctx, finish } = createStationContext({ work_record, org_id, code, config, local, outputs: task.station?.outputs ?? null });
    let threw = false;
    try {
      return await execute(config, ctx);
    } catch (err) {
      threw = true;
      throw err;
    } finally {
      await finish({ threw });
    }
  };
}
