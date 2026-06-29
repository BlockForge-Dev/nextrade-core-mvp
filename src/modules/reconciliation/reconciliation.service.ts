import { PrismaClient } from "@prisma/client";
import { CHAIN } from "../../config/env";
import { getLatestBlockNumber } from "../chain/chain.service";
import { creditMatureDeposits } from "../deposits/deposits.service";
import { reconcileBroadcastPayout } from "../payouts/payouts.service";
import { reconcileSweep } from "../sweeps/sweeps.service";

export async function runReconciliation(db: PrismaClient) {
  const latestBlock = await getLatestBlockNumber();
  const creditedDeposits = await creditMatureDeposits(db, latestBlock);

  const broadcastPayouts = await db.payout.findMany({ where: { chain: CHAIN, status: { in: ["BROADCASTED", "CONFIRMING", "FAILED_RETRYABLE"] } } });
  const reconciledPayouts = [];
  for (const payout of broadcastPayouts) {
    if (payout.txHash) reconciledPayouts.push(await reconcileBroadcastPayout(db, payout.id));
  }

  const activeSweeps = await db.sweep.findMany({ where: { chain: CHAIN, status: { in: ["BROADCASTED", "CONFIRMING"] } } });
  const reconciledSweeps = [];
  for (const sweep of activeSweeps) {
    if (sweep.txHash) reconciledSweeps.push(await reconcileSweep(db, sweep.id));
  }

  const ledgerEntriesWithoutLifecycle = await db.ledgerEntry.findMany({
    where: {
      OR: [
        { referenceType: "deposit", referenceId: { notIn: (await db.deposit.findMany({ select: { id: true } })).map((d) => d.id) } },
        { referenceType: "payout", referenceId: { notIn: (await db.payout.findMany({ select: { id: true } })).map((p) => p.id) } }
      ]
    }
  });

  const stalePayouts = await db.payout.findMany({
    where: {
      status: { in: ["QUEUED", "SIGNING", "BROADCASTED", "CONFIRMING", "FAILED_RETRYABLE"] },
      updatedAt: { lt: new Date(Date.now() - 30 * 60 * 1000) }
    }
  });

  return {
    chain: CHAIN,
    latestBlock: latestBlock.toString(),
    creditedDeposits,
    reconciledPayouts,
    reconciledSweeps,
    anomalies: {
      ledgerEntriesWithoutLifecycle: ledgerEntriesWithoutLifecycle.map((entry) => entry.id),
      stalePayouts: stalePayouts.map((payout) => payout.id)
    }
  };
}