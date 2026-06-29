import crypto from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";

export function hashRequest(body: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

export async function resolveIdempotent<T>(
  tx: PrismaClient | Prisma.TransactionClient,
  scope: string,
  key: string,
  requestHash: string,
  execute: () => Promise<T>
): Promise<{ reused: boolean; response: T }> {
  const existing = await tx.idempotencyKey.findUnique({ where: { key } });
  if (existing) {
    if (existing.scope !== scope || existing.requestHash !== requestHash) {
      throw new Error("Idempotency key was already used for a different request");
    }
    return { reused: true, response: existing.responseJson as T };
  }

  const response = await execute();
  await tx.idempotencyKey.create({
    data: { key, scope, requestHash, responseJson: response as object }
  });
  return { reused: false, response };
}