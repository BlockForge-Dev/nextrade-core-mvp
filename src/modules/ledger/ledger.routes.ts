import { FastifyInstance } from "fastify";
import { prisma } from "../../db/prisma";
import { notFound } from "../../utils/errors";
import { getUserBalance } from "./ledger.service";

export function registerLedgerRoutes(app: FastifyInstance) {
  app.get<{ Params: { userId: string } }>("/users/:userId/balance", async (request) => {
    const user = await prisma.user.findUnique({ where: { id: request.params.userId } });
    if (!user) throw notFound("User");
    const balance = await getUserBalance(prisma, user.id);
    return {
      userId: balance.userId,
      asset: balance.asset,
      available: balance.available,
      pending: balance.pending,
      reserved: balance.reserved
    };
  });
}