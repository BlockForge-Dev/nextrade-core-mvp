import { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseEther } from "viem";
import { prisma } from "../../db/prisma";
import { runSweeps, serializeSweep } from "./sweeps.service";
import { notFound } from "../../utils/errors";

const sweepSchema = z.object({ minAmount: z.string().optional() });

export function registerSweepRoutes(app: FastifyInstance) {
  app.post("/sweeps/run", async (request, reply) => {
    const body = sweepSchema.parse(request.body ?? {});
    const result = await runSweeps(prisma, body.minAmount ? parseEther(body.minAmount) : undefined);
    const { sweepQueue } = await import("../../jobs/queues");
    for (const sweep of result.sweeps) {
      await sweepQueue.add("broadcast", { sweepId: sweep.id }, { jobId: sweep.id, attempts: 3, backoff: { type: "exponential", delay: 5000 } });
    }
    return reply.status(202).send(result);
  });

  app.get<{ Params: { sweepId: string } }>("/sweeps/:sweepId", async (request) => {
    const sweep = await prisma.sweep.findUnique({ where: { id: request.params.sweepId } });
    if (!sweep) throw notFound("Sweep");
    return serializeSweep(sweep);
  });
}