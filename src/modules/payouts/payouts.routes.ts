import { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { notFound } from "../../utils/errors";
import { requestPayout, serializePayout } from "./payouts.service";

const payoutSchema = z.object({
  userId: z.string().min(1),
  toAddress: z.string().min(1),
  amount: z.string().min(1)
});

export function registerPayoutRoutes(app: FastifyInstance) {
  app.post("/payouts", async (request, reply) => {
    const body = payoutSchema.parse(request.body);
    const idempotencyKey = request.headers["idempotency-key"]?.toString() ?? "";
    const result = await requestPayout(prisma, { ...body, idempotencyKey });
    return reply.status(202).send(result);
  });

  app.get<{ Params: { payoutId: string } }>("/payouts/:payoutId", async (request) => {
    const payout = await prisma.payout.findUnique({ where: { id: request.params.payoutId } });
    if (!payout) throw notFound("Payout");
    return serializePayout(payout);
  });
}