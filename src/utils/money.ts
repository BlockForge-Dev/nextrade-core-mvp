import { formatEther, parseEther } from "viem";

export const ethToWei = (amount: string): bigint => parseEther(amount);
export const weiToEth = (amountWei: bigint | number | string): string => formatEther(BigInt(amountWei.toString()));
export const decimalToBigInt = (value: { toString(): string }): bigint => BigInt(value.toString());