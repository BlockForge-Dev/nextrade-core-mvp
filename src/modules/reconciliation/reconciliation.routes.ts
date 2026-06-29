import { FastifyInstance } from "fastify";
import { prisma } from "../../db/prisma";
import { runReconciliation } from "./reconciliation.service";

export function registerReconciliationRoutes(app: FastifyInstance) {
  app.post("/reconciliation/run", async () => runReconciliation(prisma));
}