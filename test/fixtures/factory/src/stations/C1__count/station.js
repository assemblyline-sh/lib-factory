// @ts-check
import { defineStation, bin, listWorkpieces } from '@assemblyline/lib-factory';
import { z } from 'zod';
import { describe as describeCount } from './describe.js';

export default defineStation({
  code: 'C1',
  configSchema: z.object({ label: z.string(), batch_size: z.number().default(10) }),
  execute: async (config, context) => {
    const count = listWorkpieces(bin('C1', 'input')).length;
    await context.attachReport(describeCount(count, config.label));
    return { count, label: config.label, batch_size: config.batch_size, suffix: process.env.FIXTURE_SUFFIX ?? '' };
  },
});
