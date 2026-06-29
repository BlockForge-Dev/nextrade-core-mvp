import { buildApp } from "./app";
import { env } from "./config/env";

async function main() {
  const app = buildApp();
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});