import { runBootstrap } from '../src/jobs/bootstrap-job.js';
import { runJob } from '../src/jobs/job-runtime.js';

process.exitCode = await runJob('BOOTSTRAP_RESULT', context => runBootstrap(process.env, context));
