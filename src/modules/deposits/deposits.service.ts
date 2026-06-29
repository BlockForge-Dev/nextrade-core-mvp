import { Prisma, PrismaClient } from "@prisma/client";
import { ASSET, CHAIN, env } from "../../config/env";
import { getBlockWithTransactions, getLatestBlockNumber } from "../chain/chain.service";
import { postLedgerEntry } from "../ledger/ledger.service";

type Tx = Prisma.TransactionClient;

export function depositIdempotencyKey(txHash: string, toAddress: string) {
  return `${CHAIN}:${txHash.toLowerCase()}:${toAddress.toLowerCase()}`;
}

export async function syncDeposits(db: PrismaClient, options: { fromBlock?: bigint; toBlock?: bigint } = {}) {
  const latest = options.toBlock ?? await getLatestBlockNumber();
  const fromBlock = options.fromBlock ?? (latest > 20n ? latest - 20n : 0n);
  const wallets = await db.wallet.findMany({ where: { type: "DEPOSIT", chain: CHAIN, userId: { not: null } } });
  const walletByAddress = new Map(wallets.map((wallet) => [wallet.address.toLowerCase(), wallet]));
  let detected = 0;
  let credited = 0;

  for (let blockNumber = fromBlock; blockNumber <= latest; blockNumber++) {
    const block = await getBlockWithTransactions(blockNumber);
    for (const tx of block.transactions) {
      if (!tx.to || tx.value === 0n) continue;
      const wallet = walletByAddress.get(tx.to.toLowerCase());
      if (!wallet || !wallet.userId) continue;

      const confirmations = Number(latest - blockNumber + 1n);
      const status = confirmations >= env.CONFIRMATION_THRESHOLD ? "CREDITED" : "CONFIRMING";
      const key = depositIdempotencyKey(tx.hash, wallet.address);

      const result = await db.$transaction(async (trx: Tx) => {
        const existing = await trx.deposit.findUnique({ where: { idempotencyKey: key } });
        if (existing) return { created: false, credited: false };

        const chainTx = await trx.chainTransaction.create({
          data: {
            chain: CHAIN,
            type: "DEPOSIT",
            txHash: tx.hash,
            fromAddress: tx.from,
            toAddress: wallet.address,
            amountWei: tx.value.toString(),
            blockNumber,
            confirmationCount: confirmations,
            status: status === "CREDITED" ? "CONFIRMED" : "CONFIRMING"
          }
        });

        const deposit = await trx.deposit.create({
          data: {
            userId: wallet.userId!,
            walletId: wallet.id,
            chain: CHAIN,
            asset: ASSET,
            txHash: tx.hash,
            fromAddress: tx.from,
            toAddress: wallet.address,
            amountWei: tx.value.toString(),
            blockNumber,
            confirmationCount: confirmations,
            status,
            idempotencyKey: key,
            chainTransactionId: chainTx.id
          }
        });

        if (status === "CREDITED") {
          await postLedgerEntry(trx, {
            userId: wallet.userId!,
            type: "DEPOSIT_CREDIT",
            amountWei: tx.value,
            referenceType: "deposit",
            referenceId: deposit.id
          });
        }

        return { created: true, credited: status === "CREDITED" };
      });

      if (result.created) detected += 1;
      if (result.credited) credited += 1;
    }
  }

  credited += await creditMatureDeposits(db, latest);
  return { chain: CHAIN, scannedFromBlock: fromBlock.toString(), scannedToBlock: latest.toString(), detected, credited };
}

export async function creditMatureDeposits(db: PrismaClient, latestBlock: bigint) {
  const deposits = await db.deposit.findMany({ where: { chain: CHAIN, status: { in: ["DETECTED", "CONFIRMING"] } } });
  let credited = 0;

  for (const deposit of deposits) {
    const confirmations = Number(latestBlock - deposit.blockNumber + 1n);
    if (confirmations < env.CONFIRMATION_THRESHOLD) {
      await db.deposit.update({ where: { id: deposit.id }, data: { confirmationCount: confirmations, status: "CONFIRMING" } });
      continue;
    }

    const existingCredit = await db.ledgerEntry.findFirst({
      where: { referenceType: "deposit", referenceId: deposit.id, type: "DEPOSIT_CREDIT" }
    });
    if (existingCredit) continue;

    await db.$transaction(async (trx: Tx) => {
      await trx.deposit.update({ where: { id: deposit.id }, data: { confirmationCount: confirmations, status: "CREDITED" } });
      if (deposit.chainTransactionId) {
        await trx.chainTransaction.update({
          where: { id: deposit.chainTransactionId },
          data: { confirmationCount: confirmations, status: "CONFIRMED" }
        });
      }
      await postLedgerEntry(trx, {
        userId: deposit.userId,
        type: "DEPOSIT_CREDIT",
        amountWei: BigInt(deposit.amountWei.toString()),
        referenceType: "deposit",
        referenceId: deposit.id
      });
    });
    credited += 1;
  }

  return credited;
}