import { runJob } from '../src/jobs/job-runtime.js';
import { runMigrate } from '../src/jobs/migrate-job.js';

process.exitCode = await runJob('MIGRATE_RESULT', context => runMigrate(process.env, context));
