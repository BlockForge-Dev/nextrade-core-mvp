import { PrismaClient } from "@prisma/client";
import { parseEther } from "viem";
import { ASSET, CHAIN, env } from "../../config/env";
import { decimalToBigInt, weiToEth } from "../../utils/money";
import { deriveDepositWallet, getEthBalance, getTransactionReceipt, sendEthFromPrivateKey } from "../chain/chain.service";

const GAS_BUFFER_WEI = parseEther("0.0001");

export async function runSweeps(db: PrismaClient, minAmountWei = parseEther("0.001")) {
  const wallets = await db.wallet.findMany({ where: { type: "DEPOSIT", chain: CHAIN, userId: { not: null } } });
  const queued = [];

  for (const wallet of wallets) {
    const balanceWei = await getEthBalance(wallet.address);
    if (balanceWei <= minAmountWei + GAS_BUFFER_WEI) continue;
    const amountWei = balanceWei - GAS_BUFFER_WEI;
    const sweep = await db.sweep.create({
      data: {
        walletId: wallet.id,
        chain: CHAIN,
        asset: ASSET,
        toAddress: env.TREASURY_ADDRESS,
        amountWei: amountWei.toString(),
        status: "PENDING"
      }
    });
    queued.push(sweep);
  }

  return { chain: CHAIN, queued: queued.length, sweeps: queued.map(serializeSweep) };
}

export async function processSweep(db: PrismaClient, sweepId: string) {
  const sweep = await db.sweep.findUnique({ where: { id: sweepId }, include: { wallet: true } });
  if (!sweep) throw new Error("Sweep not found");
  if (["SUCCEEDED", "FAILED"].includes(sweep.status)) return serializeSweep(sweep);
  if (sweep.txHash) return reconcileSweep(db, sweep.id);

  try {
    const derived = deriveDepositWallet(sweep.wallet.userId!);
    const txHash = await sendEthFromPrivateKey(derived.privateKey, sweep.toAddress, decimalToBigInt(sweep.amountWei));
    const chainTx = await db.chainTransaction.create({
      data: {
        chain: CHAIN,
        type: "SWEEP",
        txHash,
        fromAddress: sweep.wallet.address,
        toAddress: sweep.toAddress,
        amountWei: sweep.amountWei,
        status: "BROADCASTED"
      }
    });
    await db.sweep.update({ where: { id: sweep.id }, data: { txHash, status: "BROADCASTED", chainTransactionId: chainTx.id } });
    return reconcileSweep(db, sweep.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sweep failure";
    const failed = await db.sweep.update({ where: { id: sweep.id }, data: { status: "FAILED", failureReason: message } });
    return serializeSweep(failed);
  }
}

export async function reconcileSweep(db: PrismaClient, sweepId: string) {
  const sweep = await db.sweep.findUniqueOrThrow({ where: { id: sweepId } });
  if (!sweep.txHash) return serializeSweep(sweep);
  const receipt = await getTransactionReceipt(sweep.txHash as `0x${string}`).catch(() => null);
  if (!receipt) {
    return serializeSweep(await db.sweep.update({ where: { id: sweep.id }, data: { status: "CONFIRMING" } }));
  }
  const status = receipt.status === "success" ? "SUCCEEDED" : "FAILED";
  if (sweep.chainTransactionId) {
    await db.chainTransaction.update({
      where: { id: sweep.chainTransactionId },
      data: { status: receipt.status === "success" ? "CONFIRMED" : "FAILED", blockNumber: receipt.blockNumber }
    });
  }
  return serializeSweep(await db.sweep.update({ where: { id: sweep.id }, data: { status } }));
}

export function serializeSweep(sweep: { id: string; walletId: string; toAddress: string; amountWei: unknown; status: string; txHash: string | null; failureReason?: string | null }) {
  return {
    id: sweep.id,
    walletId: sweep.walletId,
    chain: CHAIN,
    asset: ASSET,
    toAddress: sweep.toAddress,
    amount: weiToEth(BigInt(sweep.amountWei!.toString())),
    status: sweep.status,
    txHash: sweep.txHash,
    failureReason: sweep.failureReason ?? null
  };
}