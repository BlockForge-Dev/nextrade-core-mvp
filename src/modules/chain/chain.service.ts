import crypto from "node:crypto";
import { createPublicClient, createWalletClient, http, isAddress, parseGwei } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { env } from "../../config/env";

export const publicClient = createPublicClient({ chain: sepolia, transport: http(env.RPC_URL) });

export function getTreasuryAccount() {
  return privateKeyToAccount(env.TESTNET_PRIVATE_KEY as `0x${string}`);
}

export function getWalletClient(privateKey = env.TESTNET_PRIVATE_KEY as `0x${string}`) {
  return createWalletClient({ account: privateKeyToAccount(privateKey), chain: sepolia, transport: http(env.RPC_URL) });
}

export function assertAddress(address: string) {
  if (!isAddress(address)) throw new Error("Invalid EVM address");
  return address as `0x${string}`;
}

export function deriveDepositWallet(userId: string) {
  const seed = crypto.createHash("sha256").update(`${env.TESTNET_PRIVATE_KEY}:${userId}:deposit`).digest("hex");
  const privateKey = `0x${seed}` as `0x${string}`;
  const account = privateKeyToAccount(privateKey);
  return { address: account.address, privateKey, path: `sha256:testnet-deposit:${userId}` };
}

export async function getLatestBlockNumber() {
  return publicClient.getBlockNumber();
}

export async function getBlockWithTransactions(blockNumber: bigint) {
  return publicClient.getBlock({ blockNumber, includeTransactions: true });
}

export async function getTransactionReceipt(txHash: `0x${string}`) {
  return publicClient.getTransactionReceipt({ hash: txHash });
}

export async function getEthBalance(address: string) {
  return publicClient.getBalance({ address: assertAddress(address) });
}

export async function sendTreasuryEth(toAddress: string, amountWei: bigint) {
  return sendEthFromPrivateKey(env.TESTNET_PRIVATE_KEY as `0x${string}`, toAddress, amountWei);
}

export async function sendEthFromPrivateKey(privateKey: `0x${string}`, toAddress: string, amountWei: bigint) {
  const walletClient = getWalletClient(privateKey);
  return walletClient.sendTransaction({
    to: assertAddress(toAddress),
    value: amountWei,
    maxPriorityFeePerGas: parseGwei("1")
  });
}