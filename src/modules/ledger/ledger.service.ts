import { LedgerEntryType, Prisma, PrismaClient } from "@prisma/client";
import { ASSET } from "../../config/env";
import { decimalToBigInt, weiToEth } from "../../utils/money";

type Db = PrismaClient | Prisma.TransactionClient;

export async function ensureLedgerAccount(db: Db, userId: string, asset = ASSET) {
  return db.ledgerAccount.upsert({
    where: { userId_asset: { userId, asset } },
    create: { userId, asset },
    update: {}
  });
}

export async function postLedgerEntry(db: Db, input: {
  userId: string;
  type: LedgerEntryType;
  amountWei: bigint;
  referenceType: string;
  referenceId: string;
  asset?: string;
}) {
  const account = await ensureLedgerAccount(db, input.userId, input.asset ?? ASSET);
  return db.ledgerEntry.create({
    data: {
      ledgerAccountId: account.id,
      type: input.type,
      asset: input.asset ?? ASSET,
      amountWei: input.amountWei.toString(),
      referenceType: input.referenceType,
      referenceId: input.referenceId
    }
  });
}

export async function getUserBalance(db: Db, userId: string) {
  const account = await ensureLedgerAccount(db, userId, ASSET);
  const entries = await db.ledgerEntry.findMany({ where: { ledgerAccountId: account.id, asset: ASSET } });
  const availableWei = entries.reduce((sum, entry) => sum + decimalToBigInt(entry.amountWei), 0n);

  const activePayouts = await db.payout.findMany({
    where: {
      userId,
      asset: ASSET,
      status: { in: ["RESERVED", "QUEUED", "SIGNING", "BROADCASTED", "CONFIRMING", "FAILED_RETRYABLE"] }
    }
  });
  const reservedWei = activePayouts.reduce((sum, payout) => sum + decimalToBigInt(payout.amountWei), 0n);

  const pendingDeposits = await db.deposit.findMany({
    where: { userId, asset: ASSET, status: { in: ["DETECTED", "CONFIRMING"] } }
  });
  const pendingWei = pendingDeposits.reduce((sum, deposit) => sum + decimalToBigInt(deposit.amountWei), 0n);

  return {
    userId,
    asset: ASSET,
    available: weiToEth(availableWei),
    pending: weiToEth(pendingWei),
    reserved: weiToEth(reservedWei),
    availableWei,
    pendingWei,
    reservedWei
  };
}