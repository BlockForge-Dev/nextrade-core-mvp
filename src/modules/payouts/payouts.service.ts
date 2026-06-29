import { PrismaClient } from "@prisma/client";
import { isAddress } from "viem";
import { ASSET, CHAIN, env } from "../../config/env";
import { badRequest, conflict, notFound } from "../../utils/errors";
import { ethToWei, weiToEth } from "../../utils/money";
import { hashRequest } from "../../utils/idempotency";
import { getTransactionReceipt, sendTreasuryEth } from "../chain/chain.service";
import { getUserBalance, postLedgerEntry } from "../ledger/ledger.service";

export async function requestPayout(db: PrismaClient, input: {
  idempotencyKey: string;
  userId: string;
  toAddress: string;
  amount: string;
}) {
  if (!input.idempotencyKey) throw badRequest("Idempotency-Key header is required");
  if (!isAddress(input.toAddress)) throw badRequest("Invalid payout address");

  const requestHash = hashRequest({ userId: input.userId, toAddress: input.toAddress, amount: input.amount });
  const existingKey = await db.idempotencyKey.findUnique({ where: { key: input.idempotencyKey } });
  if (existingKey) {
    if (existingKey.scope !== "payout" || existingKey.requestHash !== requestHash) {
      throw conflict("Idempotency key was already used for a different payout request");
    }
    return existingKey.responseJson;
  }

  const amountWei = ethToWei(input.amount);
  if (amountWei <= 0n) throw badRequest("Payout amount must be positive");

  const user = await db.user.findUnique({ where: { id: input.userId } });
  if (!user) throw notFound("User");

  const balance = await getUserBalance(db, input.userId);
  if (balance.availableWei < amountWei) throw conflict("Insufficient available balance");

  const response = await db.$transaction(async (trx) => {
    const payout = await trx.payout.create({
      data: {
        userId: input.userId,
        chain: CHAIN,
        asset: ASSET,
        toAddress: input.toAddress,
        amountWei: amountWei.toString(),
        status: "RESERVED",
        idempotencyKey: input.idempotencyKey
      }
    });

    await postLedgerEntry(trx, {
      userId: input.userId,
      type: "PAYOUT_RESERVE",
      amountWei: -amountWei,
      referenceType: "payout",
      referenceId: payout.id
    });

    const queued = await trx.payout.update({ where: { id: payout.id }, data: { status: "QUEUED" } });
    const result = serializePayout(queued);
    await trx.idempotencyKey.create({
      data: { key: input.idempotencyKey, scope: "payout", requestHash, responseJson: result }
    });
    return result;
  });

  const { payoutQueue } = await import("../../jobs/queues");
  await payoutQueue.add("broadcast", { payoutId: response.id }, { jobId: input.idempotencyKey, attempts: 3, backoff: { type: "exponential", delay: 5000 } });
  return response;
}

export async function processPayout(db: PrismaClient, payoutId: string) {
  const payout = await db.payout.findUnique({ where: { id: payoutId } });
  if (!payout) throw notFound("Payout");
  if (["SUCCEEDED", "FAILED_TERMINAL"].includes(payout.status)) return serializePayout(payout);

  if (payout.txHash) {
    return reconcileBroadcastPayout(db, payout.id);
  }

  await db.payout.update({ where: { id: payout.id }, data: { status: "SIGNING" } });

  try {
    const txHash = await sendTreasuryEth(payout.toAddress, BigInt(payout.amountWei.toString()));
    const chainTx = await db.chainTransaction.create({
      data: {
        chain: CHAIN,
        type: "PAYOUT",
        txHash,
        fromAddress: env.TREASURY_ADDRESS,
        toAddress: payout.toAddress,
        amountWei: payout.amountWei,
        status: "BROADCASTED"
      }
    });
    await db.payout.update({
      where: { id: payout.id },
      data: { txHash, status: "BROADCASTED", chainTransactionId: chainTx.id }
    });
    return reconcileBroadcastPayout(db, payout.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown payout broadcast failure";
    const terminal = message.toLowerCase().includes("insufficient") || message.toLowerCase().includes("invalid");
    await db.payout.update({
      where: { id: payout.id },
      data: { status: terminal ? "FAILED_TERMINAL" : "FAILED_RETRYABLE", failureReason: message }
    });
    if (terminal) {
      await postLedgerEntry(db, {
        userId: payout.userId,
        type: "PAYOUT_RESERVE_RELEASE",
        amountWei: BigInt(payout.amountWei.toString()),
        referenceType: "payout",
        referenceId: payout.id
      });
    }
    if (!terminal) throw error;
    return serializePayout(await db.payout.findUniqueOrThrow({ where: { id: payout.id } }));
  }
}

export async function reconcileBroadcastPayout(db: PrismaClient, payoutId: string) {
  const payout = await db.payout.findUniqueOrThrow({ where: { id: payoutId } });
  if (!payout.txHash) return serializePayout(payout);

  const receipt = await getTransactionReceipt(payout.txHash as `0x${string}`).catch(() => null);
  if (!receipt) {
    const pending = await db.payout.update({ where: { id: payout.id }, data: { status: "CONFIRMING" } });
    return serializePayout(pending);
  }

  if (receipt.status === "success") {
    const finalized = await db.$transaction(async (trx) => {
      const existingDebit = await trx.ledgerEntry.findFirst({ where: { referenceType: "payout", referenceId: payout.id, type: "PAYOUT_DEBIT" } });
      if (!existingDebit) {
        const amountWei = BigInt(payout.amountWei.toString());
        await postLedgerEntry(trx, { userId: payout.userId, type: "PAYOUT_RESERVE_RELEASE", amountWei, referenceType: "payout", referenceId: payout.id });
        await postLedgerEntry(trx, { userId: payout.userId, type: "PAYOUT_DEBIT", amountWei: -amountWei, referenceType: "payout", referenceId: payout.id });
      }
      if (payout.chainTransactionId) {
        await trx.chainTransaction.update({ where: { id: payout.chainTransactionId }, data: { status: "CONFIRMED", blockNumber: receipt.blockNumber } });
      }
      return trx.payout.update({ where: { id: payout.id }, data: { status: "SUCCEEDED" } });
    });
    return serializePayout(finalized);
  }

  const failed = await db.$transaction(async (trx) => {
    const existingRelease = await trx.ledgerEntry.findFirst({ where: { referenceType: "payout", referenceId: payout.id, type: "PAYOUT_RESERVE_RELEASE" } });
    if (!existingRelease) {
      await postLedgerEntry(trx, { userId: payout.userId, type: "PAYOUT_RESERVE_RELEASE", amountWei: BigInt(payout.amountWei.toString()), referenceType: "payout", referenceId: payout.id });
    }
    if (payout.chainTransactionId) {
      await trx.chainTransaction.update({ where: { id: payout.chainTransactionId }, data: { status: "FAILED", blockNumber: receipt.blockNumber } });
    }
    return trx.payout.update({ where: { id: payout.id }, data: { status: "FAILED_TERMINAL", failureReason: "Transaction reverted" } });
  });
  return serializePayout(failed);
}

export function serializePayout(payout: { id: string; userId: string; toAddress: string; amountWei: unknown; status: string; txHash: string | null; failureReason?: string | null }) {
  return {
    id: payout.id,
    userId: payout.userId,
    chain: CHAIN,
    asset: ASSET,
    toAddress: payout.toAddress,
    amount: weiToEth(BigInt(payout.amountWei!.toString())),
    status: payout.status,
    txHash: payout.txHash,
    failureReason: payout.failureReason ?? null
  };
}