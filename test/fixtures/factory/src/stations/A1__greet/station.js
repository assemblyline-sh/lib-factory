// @ts-check
import { defineStation } from '@assemblyline/lib-factory';

export default defineStation({
  code: 'A1',
  execute: async (config, ctx) => {
    const greeting = `Hello, ${config.name}`;
    await ctx.attachDocument('Greeting', greeting);
    await ctx.attachWorkpieces({ [config.name]: 'done' });
    await ctx.attachReport(`# Greeted ${config.name}`);
    return { greeting, work_record_id: ctx.work_record.id, org_id: ctx.org_id };
  },
});
