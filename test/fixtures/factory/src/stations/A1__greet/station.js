// @ts-check
import { defineStation, attachDocument, attachReport, attachWorkpieces } from '@assemblyline/lib-factory';

export default defineStation({
  code: 'A1',
  execute: async (config, context) => {
    const greeting = `Hello, ${config.name}`;
    await attachDocument(context.work_record.id, 'Greeting', greeting);
    await attachWorkpieces(context.work_record.id, { [config.name]: 'done' });
    await attachReport(context.work_record.id, `# Greeted ${config.name}`);
    return { greeting, work_record_id: context.work_record.id, org_id: context.org_id };
  },
});
