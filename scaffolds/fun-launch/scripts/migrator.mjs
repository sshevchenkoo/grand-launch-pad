// Migration keeper: when a pool on our config fills its curve, send the (permissionless)
// migrate-to-DAMM-v2 transaction so trading continues on Meteora. If anyone else
// (e.g. Meteora's own keeper) migrates first, the pool shows isMigrated and is skipped.
//
// The keeper wallet only pays network fees and rent (~0.025 SOL per migration on devnet tests).
// LP positions go to the partner (feeClaimer) and the creator as set in the config, never to it.
//
// Env: RPC_URL, POOL_CONFIG_KEY, KEEPER_KEYPAIR (default /var/lib/neon-keys/keeper.json)
import fs from 'node:fs';
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, ComputeBudgetProgram } from '@solana/web3.js';
import {
  DAMM_V2_MIGRATION_FEE_ADDRESS,
  DynamicBondingCurveClient,
  deriveBaseKeyForLocker,
  deriveEscrow,
} from '@meteora-ag/dynamic-bonding-curve-sdk';

const { RPC_URL, POOL_CONFIG_KEY } = process.env;
const KEY_PATH = process.env.KEEPER_KEYPAIR || '/var/lib/neon-keys/keeper.json';
if (!RPC_URL || !POOL_CONFIG_KEY) throw new Error('RPC_URL and POOL_CONFIG_KEY are required');

const POLL_MS = 15_000;
const LOW_BALANCE_SOL = 0.05;
const PRIORITY_MICROLAMPORTS = 50_000; // small priority fee so the migration lands quickly

// Generate the keeper wallet on first start; the secret never leaves this file (mode 600).
if (!fs.existsSync(KEY_PATH)) {
  fs.writeFileSync(KEY_PATH, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
}
const keeper = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'))));

const conn = new Connection(RPC_URL, 'confirmed');
const client = new DynamicBondingCurveClient(conn, 'confirmed');
const configKey = new PublicKey(POOL_CONFIG_KEY);
const state = (acc) => acc.poolState ?? acc;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const config = await client.state.getPoolConfig(configKey);
const dammConfig = DAMM_V2_MIGRATION_FEE_ADDRESS[config.migrationFeeOption];
if (!dammConfig) throw new Error(`No DAMM v2 config for migrationFeeOption ${config.migrationFeeOption}`);
const hasVesting = config.lockedVestingConfig.amountPerPeriod.gtn(0);
console.log(`migrator: keeper ${keeper.publicKey.toBase58()}, config ${POOL_CONFIG_KEY}`);

const failures = new Map(); // pool -> consecutive failures, to back off on a stuck pool

async function migrate(pool) {
  if (hasVesting) {
    const escrow = deriveEscrow(deriveBaseKeyForLocker(pool));
    if (!(await conn.getAccountInfo(escrow))) {
      const tx = await client.migration.createLocker({ pool, payer: keeper.publicKey });
      await sendAndConfirmTransaction(conn, tx, [keeper], { commitment: 'confirmed' });
    }
  }
  const { transaction, firstPositionNftKeypair, secondPositionNftKeypair } = await client.migration.migrateToDammV2({
    payer: keeper.publicKey,
    pool,
    dammConfig,
  });
  transaction.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS }));
  return sendAndConfirmTransaction(conn, transaction, [keeper, firstPositionNftKeypair, secondPositionNftKeypair], {
    commitment: 'confirmed',
    maxRetries: 3,
  });
}

let lastBalanceWarn = 0;
for (;;) {
  try {
    const pools = await client.state.getPoolsByConfig(configKey);
    const ready = pools.filter((p) => {
      const s = state(p.account);
      return !s.isMigrated && s.quoteReserve.gte(config.migrationQuoteThreshold);
    });
    if (ready.length) {
      const bal = (await conn.getBalance(keeper.publicKey)) / 1e9;
      if (bal < LOW_BALANCE_SOL && Date.now() - lastBalanceWarn > 600_000) {
        console.error(`LOW BALANCE: keeper has ${bal} SOL, top up ${keeper.publicKey.toBase58()}`);
        lastBalanceWarn = Date.now();
      }
    }
    for (const p of ready) {
      const key = p.publicKey.toBase58();
      const n = failures.get(key) ?? 0;
      if (n >= 3 && n % 20 !== 0) {
        failures.set(key, n + 1); // after 3 failures retry only every ~5 minutes
        continue;
      }
      try {
        const sig = await migrate(p.publicKey);
        console.log(`migrated ${state(p.account).baseMint.toBase58()} pool ${key}: ${sig}`);
        failures.delete(key);
      } catch (e) {
        failures.set(key, n + 1);
        console.error(`migrate ${key} failed (${n + 1}):`, e.message);
      }
    }
  } catch (e) {
    console.error('poll failed:', e.message);
  }
  await sleep(POLL_MS);
}
