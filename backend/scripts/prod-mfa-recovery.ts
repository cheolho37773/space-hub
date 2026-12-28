import { runJob } from '../src/jobs/job-runtime.js';
import { runMfaRecovery } from '../src/jobs/mfa-recovery-job.js';

process.exitCode = await runJob('MFA_RECOVERY_RESULT', context => runMfaRecovery(process.env, context));
