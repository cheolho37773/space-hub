import { runDemoReset } from '../src/jobs/demo-reset-job.js';
import { runJob } from '../src/jobs/job-runtime.js';

process.exitCode = await runJob('DEMO_RESET_RESULT', context => runDemoReset(process.env, context));
