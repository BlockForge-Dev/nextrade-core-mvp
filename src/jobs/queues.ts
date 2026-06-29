import { Queue } from "bullmq";
import { env } from "../config/env";

const redisUrl = new URL(env.REDIS_URL);
export const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  username: redisUrl.username || undefined,
  password: redisUrl.password || undefined,
  maxRetriesPerRequest: null
};

export const payoutQueue = new Queue("payouts", { connection });
export const depositQueue = new Queue("deposits", { connection });
export const sweepQueue = new Queue("sweeps", { connection });