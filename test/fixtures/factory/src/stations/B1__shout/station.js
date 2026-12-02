// @ts-check
import { defineStation } from '@assemblyline/lib-factory';

export default defineStation({
  code: 'B1',
  execute: async (config) => ({ shouted: `${String(config.text).toUpperCase()}${process.env.FIXTURE_SUFFIX ?? ''}` }),
});
