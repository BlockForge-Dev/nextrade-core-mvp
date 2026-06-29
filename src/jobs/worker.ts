import { depositWorker } from "./deposit.worker";
import { payoutWorker } from "./payout.worker";
import { sweepWorker } from "./sweep.worker";

const workers = [depositWorker, payoutWorker, sweepWorker];

for (const worker of workers) {
  worker.on("completed", (job) => {
    console.log(`[worker:${worker.name}] completed job ${job.id}`);
  });

  worker.on("failed", (job, error) => {
    console.error(`[worker:${worker.name}] failed job ${job?.id ?? "unknown"}`, error);
  });
}

async function shutdown() {
  await Promise.all(workers.map((worker) => worker.close()));
}

process.on("SIGINT", () => {
  shutdown().finally(() => process.exit(0));
});

process.on("SIGTERM", () => {
  shutdown().finally(() => process.exit(0));
});

console.log("Nextrade workers started: deposits, payouts, sweeps");