import { Worker } from "bullmq";
import { prisma } from "../db/prisma";
import { connection } from "./queues";
import { syncDeposits } from "../modules/deposits/deposits.service";

export const depositWorker = new Worker("deposits", async () => {
  await syncDeposits(prisma);
}, { connection });