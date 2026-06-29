import { Worker } from "bullmq";
import { prisma } from "../db/prisma";
import { connection } from "./queues";
import { processSweep } from "../modules/sweeps/sweeps.service";

export const sweepWorker = new Worker("sweeps", async (job) => {
  await processSweep(prisma, job.data.sweepId);
}, { connection });