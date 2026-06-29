import { Worker } from "bullmq";
import { prisma } from "../db/prisma";
import { connection } from "./queues";
import { processPayout } from "../modules/payouts/payouts.service";

export const payoutWorker = new Worker("payouts", async (job) => {
  await processPayout(prisma, job.data.payoutId);
}, { connection });