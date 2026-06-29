import { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { syncDeposits } from "./deposits.service";

const syncSchema = z.object({
  fromBlock: z.coerce.bigint().optional(),
  toBlock: z.coerce.bigint().optional()
});

export function registerDepositRoutes(app: FastifyInstance) {
  app.post("/deposits/sync", async (request) => {
    const body = syncSchema.parse(request.body ?? {});
    return syncDeposits(prisma, body);
  });
}