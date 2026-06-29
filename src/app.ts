import Fastify from "fastify";
import { ApiError } from "./utils/errors";
import { registerUserRoutes } from "./modules/users/users.routes";
import { registerWalletRoutes } from "./modules/wallets/wallets.routes";
import { registerDepositRoutes } from "./modules/deposits/deposits.routes";
import { registerLedgerRoutes } from "./modules/ledger/ledger.routes";
import { registerPayoutRoutes } from "./modules/payouts/payouts.routes";
import { registerSweepRoutes } from "./modules/sweeps/sweeps.routes";
import { registerReconciliationRoutes } from "./modules/reconciliation/reconciliation.routes";

export function buildApp() {
  const app = Fastify({ logger: true });

  app.get("/healthz", async () => ({ ok: true }));

  registerUserRoutes(app);
  registerWalletRoutes(app);
  registerDepositRoutes(app);
  registerLedgerRoutes(app);
  registerPayoutRoutes(app);
  registerSweepRoutes(app);
  registerReconciliationRoutes(app);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send({ error: error.message });
    }
    if (error instanceof Error && error.name === "ZodError") {
      return reply.status(400).send({ error: "Validation failed", details: JSON.parse(error.message) });
    }
    app.log.error(error);
    return reply.status(500).send({ error: "Internal server error" });
  });

  return app;
}