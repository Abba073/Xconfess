import { registerAs } from '@nestjs/config';

const DEFAULT_RECONCILIATION_CRON = '*/15 * * * *';
const DEFAULT_EVENT_RANGE_CRON = '*/30 * * * *';

export const STELLAR_RECONCILIATION_CRON =
  process.env.STELLAR_RECONCILIATION_INTERVAL ??
  DEFAULT_RECONCILIATION_CRON;
export const STELLAR_EVENT_RANGE_VERIFY_CRON =
  process.env.STELLAR_EVENT_RANGE_VERIFY_INTERVAL ??
  DEFAULT_EVENT_RANGE_CRON;
export const STELLAR_SAGA_RECONCILIATION_CRON =
  process.env.STELLAR_SAGA_RECONCILIATION_INTERVAL ??
  DEFAULT_RECONCILIATION_CRON;

function numberFromEnv(name: string, defaultValue: number): number {
  return Number(process.env[name] ?? defaultValue);
}

function enabledFromEnv(name: string, defaultValue: boolean): boolean {
  return (process.env[name] ?? String(defaultValue)) === 'true';
}

export default registerAs('stellarReconciliation', () => ({
  reconciliation: {
    interval: STELLAR_RECONCILIATION_CRON,
    minAgeMinutes: numberFromEnv('STELLAR_RECONCILIATION_MIN_AGE', 5),
    batchSize: numberFromEnv('STELLAR_RECONCILIATION_BATCH_SIZE', 50),
    maxRetries: numberFromEnv('STELLAR_RECONCILIATION_MAX_RETRIES', 5),
    backoffBaseMinutes: numberFromEnv(
      'STELLAR_RECONCILIATION_BACKOFF_BASE',
      2,
    ),
    sagaInterval: STELLAR_SAGA_RECONCILIATION_CRON,
    sagaBatchSize: numberFromEnv('STELLAR_SAGA_RECONCILIATION_BATCH_SIZE', 50),
    sagaMaxRetries: numberFromEnv('STELLAR_SAGA_RECONCILIATION_MAX_RETRIES', 5),
    sagaBackoffBaseMinutes: numberFromEnv(
      'STELLAR_SAGA_RECONCILIATION_BACKOFF_BASE',
      2,
    ),
  },
  eventRange: {
    enabled: enabledFromEnv('STELLAR_EVENT_RANGE_VERIFY_ENABLED', true),
    interval: STELLAR_EVENT_RANGE_VERIFY_CRON,
    checkpointWindow: numberFromEnv('STELLAR_EVENT_RANGE_VERIFY_WINDOW', 10),
    maxReprocessRanges: numberFromEnv(
      'STELLAR_EVENT_RANGE_MAX_REPROCESS_RANGES',
      5,
    ),
    maxLedgersPerRange: numberFromEnv(
      'STELLAR_EVENT_RANGE_MAX_LEDGERS_PER_RANGE',
      1000,
    ),
    reprocessEnabled: enabledFromEnv(
      'STELLAR_EVENT_RANGE_REPROCESS_ENABLED',
      true,
    ),
  },
}));
