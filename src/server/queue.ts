import { Queue } from 'bullmq';
import IORedis from 'ioredis';

export const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
export const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
export const QUEUE = 'flowstate-runs';
export const EVENT_CHANNEL = 'flowstate:events';

export const runQueue = new Queue(QUEUE, { connection, defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000 } });
export const deadLetters = new Queue('flowstate-dlq', { connection });

export async function syncSchedule(wf: { id: string; active: boolean; triggerType: string; cron: string | null }) {
  const key = `cron:${wf.id}`;
  if (wf.active && wf.triggerType === 'cron' && wf.cron) {
    await runQueue.upsertJobScheduler(key, { pattern: wf.cron }, { name: 'cron', data: { workflowId: wf.id } });
  } else {
    await runQueue.removeJobScheduler(key).catch(() => {});
  }
}
