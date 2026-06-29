import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  RPC_URL: z.string().url(),
  TREASURY_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  TESTNET_PRIVATE_KEY: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
  CONFIRMATION_THRESHOLD: z.coerce.number().int().positive().default(2),
  PORT: z.coerce.number().int().positive().default(4000)
});

export const env = envSchema.parse(process.env);
export const CHAIN = "sepolia";
export const ASSET = "ETH";