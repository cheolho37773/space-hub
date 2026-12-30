import { runDemoMigrate } from '../src/jobs/demo-reset-job.js';
import { runJob } from '../src/jobs/job-runtime.js';

process.exitCode = await runJob('DEMO_MIGRATE_RESULT', context => runDemoMigrate(process.env, context));
