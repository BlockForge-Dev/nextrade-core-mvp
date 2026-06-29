# Nextrade Core Backend MVP

## Overview

Nextrade Core Backend MVP is a Sepolia ETH money-movement service for deposits, internal balance accounting, payouts, sweeps, and reconciliation. The implementation is intentionally scoped to one chain and one asset so the correctness boundaries are easy to inspect.

## Engineering Approach

This MVP treats crypto money movement as a lifecycle problem, not a simple transfer problem.

The system records intent before external side effects, tracks every lifecycle transition, and uses an internal ledger as the source of accounting truth. Blockchain transactions are treated as external evidence that must be confirmed, reconciled, and linked back to internal records.

The main correctness goals are:

* A deposit should not credit a user twice.
* A payout should not be broadcast twice because of retries.
* A user should not withdraw funds that are pending or already reserved.
* A worker crash should not lose transaction state.
* A chain transaction should be traceable to an internal deposit, payout, or sweep record.
* Internal accounting should remain auditable even when RPC providers timeout, lag, or return incomplete information.

The MVP uses Sepolia testnet and environment-based keys for demonstration only. In production, private key handling should move to KMS, HSM, MPC, or a custody provider with signing policies, access control, and audit logs.

## Scope

The MVP supports:

* User creation
* Idempotent deposit wallet creation
* Deposit detection from recent Sepolia blocks
* Confirmation-aware ledger crediting
* Available, pending, and reserved balance reporting
* Idempotent payout requests
* Async worker-style payout execution
* Deposit-wallet sweep creation and execution
* Reconciliation for stuck or mismatched lifecycle records

It does not support mainnet funds, ERC-20 tokens, multiple chains, dashboards, smart contracts, or production custody.

## Chosen Chain

* Chain: Ethereum Sepolia
* Asset: Native test ETH
* Environment: Testnet only

The design can be extended to ERC-20 tokens and stablecoins by adding token metadata, contract event scanning, token decimal handling, and per-asset ledger accounts. Sepolia ETH keeps the assessment focused on state, idempotency, and recoverability.

## Architecture

```txt
src/
  app.ts
  server.ts
  config/env.ts
  db/prisma.ts
  modules/
    users/
    wallets/
    ledger/
    deposits/
    payouts/
    sweeps/
    chain/
    reconciliation/
  jobs/
    queues.ts
    payout.worker.ts
    deposit.worker.ts
    sweep.worker.ts
  utils/
    idempotency.ts
    errors.ts
    money.ts
prisma/schema.prisma
```

Business domains are separated from the chain adapter. API handlers create durable intent, workers execute external side effects, and reconciliation repairs or reports ambiguous states.

## Core Money Movement Lifecycle

Deposit lifecycle:

```txt
DETECTED -> CONFIRMING -> CREDITED
```

Duplicate deposit events are ignored through the `chainId + txHash + toAddress` idempotency key.

Payout lifecycle:

```txt
REQUESTED -> RESERVED -> QUEUED -> SIGNING -> BROADCASTED -> CONFIRMING -> SUCCEEDED
```

Retryable failures remain recoverable. Terminal failures release the reserved balance.

Sweep lifecycle:

```txt
PENDING -> BROADCASTED -> CONFIRMING -> SUCCEEDED
```

Sweeping is an internal treasury movement. It does not debit user balance because the user has already been credited by the ledger.

## Database Model

Important tables:

* `users`
* `wallets`
* `ledger_accounts`
* `ledger_entries`
* `deposits`
* `payouts`
* `sweeps`
* `chain_transactions`
* `idempotency_keys`

`ledger_entries` is the accounting source of truth. User balances are derived from immutable entries rather than a mutable balance column.

Example ledger entries:

* `DEPOSIT_CREDIT`
* `PAYOUT_RESERVE`
* `PAYOUT_DEBIT`
* `PAYOUT_RESERVE_RELEASE`
* `SWEEP_INTERNAL_MOVE`
* `FEE_DEBIT`

## Security Model

The MVP uses one testnet private key from `.env` and derives deterministic deposit wallets for repeatable testing. The key is never committed and `.env` is ignored.

Production should replace raw environment keys with KMS, HSM, MPC, or a custody provider. Signing should be isolated behind approval policy, audit logs, rate limits, and withdrawal controls.

## Failure Handling

Documented failure boundaries:

* Duplicate deposit detection
* Duplicate payout request
* RPC timeout during payout
* Worker crash after broadcast
* Invalid payout address
* Insufficient balance
* Deposit below confirmation threshold
* Sweep transaction failure
* Treasury wallet gas issue
* Transaction pending too long

The backend does not trust a single RPC response. It records intent first, executes second, and reconciles after.

## API Endpoints

```txt
GET  /healthz
POST /users
POST /users/:userId/deposit-address
POST /deposits/sync
GET  /users/:userId/balance
POST /payouts
GET  /payouts/:payoutId
POST /sweeps/run
GET  /sweeps/:sweepId
POST /reconciliation/run
```

## How to Run

1. Install dependencies:

```bash
npm install
```

2. Start infrastructure:

```bash
docker compose up -d
```

3. Create `.env` from `.env.example` and fill in Sepolia RPC and testnet key values.

4. Generate Prisma client and migrate:

```bash
npm run prisma:generate
npm run prisma:migrate -- --name init
```

5. Start the API:

```bash
npm run dev
```

Workers are implemented in `src/jobs/*.worker.ts`. In production they should run as separate processes. For local testing, run all workers with `npm run worker`, or run one queue with `npm run worker:payout`, `npm run worker:deposit`, or `npm run worker:sweep`.

## How to Test

Create a user:

```bash
curl -X POST http://localhost:4000/users \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@nextrade.test"}'
```

Get deposit address:

```bash
curl -X POST http://localhost:4000/users/USER_ID/deposit-address
```

Sync deposits:

```bash
curl -X POST http://localhost:4000/deposits/sync \
  -H "Content-Type: application/json" \
  -d '{"fromBlock":"1234567"}'
```

Get balance:

```bash
curl http://localhost:4000/users/USER_ID/balance
```

Create payout:

```bash
curl -X POST http://localhost:4000/payouts \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: payout-user123-001" \
  -d '{"userId":"USER_ID","toAddress":"0xExternalAddress","amount":"0.01"}'
```

Get payout status:

```bash
curl http://localhost:4000/payouts/PAYOUT_ID
```

Run sweep:

```bash
curl -X POST http://localhost:4000/sweeps/run \
  -H "Content-Type: application/json" \
  -d '{"minAmount":"0.001"}'
```

Run reconciliation:

```bash
curl -X POST http://localhost:4000/reconciliation/run
```


Import the Postman collection from:

```txt
postman/Nextrade-Core-MVP.postman_collection.json
```

## Trade-offs

* Native Sepolia ETH only, no ERC-20 scanning.
* Environment key storage is acceptable for testnet demonstration only.
* Block scanning is simple and bounded; production would need persisted cursors and backfill jobs.
* Queue workers are implemented but should run as separate deployed processes.
* Nonce management is delegated to the wallet client for the MVP.
* Observability is limited to structured logs and database state.

## Production Improvements

Production would require KMS/HSM/MPC custody, better observability, alerting, rate limits, withdrawal approval policy, nonce management hardening, webhook/event subscriptions, persisted scanner cursors, deeper reconciliation, admin review flows, address risk screening, hot-wallet limits, and stronger operational runbooks.

This is a testnet MVP. Production would require KMS/HSM/MPC, better observability, alerting, rate limits, withdrawal approval policy, nonce management hardening, and deeper reconciliation.