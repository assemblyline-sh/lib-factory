// @ts-check
import { defineStep } from '@assemblyline/lib-factory';

export default defineStep({
  slug: 'B1_01_shout',
  name: 'Shout',
  description: 'Upper-cases config.text and appends FIXTURE_SUFFIX from the env.',

  execute: async (config) => ({ shouted: `${String(config.text).toUpperCase()}${process.env.FIXTURE_SUFFIX ?? ''}` }),
});
