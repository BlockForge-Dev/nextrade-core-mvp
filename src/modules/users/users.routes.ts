import { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { ensureLedgerAccount } from "../ledger/ledger.service";

const createUserSchema = z.object({ email: z.string().email() });

export function registerUserRoutes(app: FastifyInstance) {
  app.post("/users", async (request, reply) => {
    const body = createUserSchema.parse(request.body);
    const user = await prisma.user.create({ data: { email: body.email } });
    await ensureLedgerAccount(prisma, user.id);
    return reply.status(201).send({ id: user.id, email: user.email });
  });
}