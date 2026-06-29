import { FastifyInstance } from "fastify";
import { prisma } from "../../db/prisma";
import { CHAIN } from "../../config/env";
import { notFound } from "../../utils/errors";
import { deriveDepositWallet } from "../chain/chain.service";

export function registerWalletRoutes(app: FastifyInstance) {
  app.post<{ Params: { userId: string } }>("/users/:userId/deposit-address", async (request, reply) => {
    const user = await prisma.user.findUnique({ where: { id: request.params.userId } });
    if (!user) throw notFound("User");

    const existing = await prisma.wallet.findFirst({
      where: { userId: user.id, type: "DEPOSIT", chain: CHAIN }
    });
    if (existing) {
      return { userId: user.id, chain: CHAIN, address: existing.address };
    }

    const derived = deriveDepositWallet(user.id);
    const wallet = await prisma.wallet.create({
      data: { userId: user.id, type: "DEPOSIT", chain: CHAIN, address: derived.address, path: derived.path }
    });

    return reply.status(201).send({ userId: user.id, chain: wallet.chain, address: wallet.address });
  });
}