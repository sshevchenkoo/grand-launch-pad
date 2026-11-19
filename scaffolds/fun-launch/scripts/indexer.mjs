// Trade + holder indexer for launchpad pools. Runs as its own process (systemd: neon-keys-indexer)
// and writes to SQLite; the Next.js API only reads that DB.
//
// Trades are read from the pool vaults' balance changes in each transaction, so no
// event decoding is needed: base vault goes down + quote vault goes up = buy, and the reverse = sell.
// Anything else (pool creation, migration) is skipped.
//
// Env: RPC_URL, POOL_CONFIG_KEY, INDEXER_DB (default /var/lib/neon-keys/indexer.db)
import { Connection, PublicKey } from '@solana/web3.js';
import { DynamicBondingCurveClient, deriveDammV2PoolAuthority, deriveDbcPoolAuthority } from '@meteora-ag/dynamic-bonding-curve-sdk';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { DatabaseSync } from 'node:sqlite';

const { RPC_URL, POOL_CONFIG_KEY } = process.env;
const DB_PATH = process.env.INDEXER_DB || '/var/lib/neon-keys/indexer.db';
if (!RPC_URL || !POOL_CONFIG_KEY) throw new Error('RPC_URL and POOL_CONFIG_KEY are required');

const TRADE_POLL_MS = 4_000;
const HOLDER_REFRESH_MS = 60_000;
const BASE_DECIMALS = 6;
const QUOTE_DECIMALS = 9;

const conn = new Connection(RPC_URL, 'confirmed');
const client = new DynamicBondingCurveClient(conn, 'confirmed');
const config = new PublicKey(POOL_CONFIG_KEY);
const poolAuthority = deriveDbcPoolAuthority().toBase58();
const dammAuthority = deriveDammV2PoolAuthority().toBase58(); // holds LP tokens after bonding

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS trades (
    sig TEXT PRIMARY KEY, mint TEXT NOT NULL, trader TEXT NOT NULL, side TEXT NOT NULL,
    sol REAL NOT NULL, tokens REAL NOT NULL, price_sol REAL NOT NULL, ts INTEGER NOT NULL, slot INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS trades_mint_ts ON trades (mint, ts);
  CREATE TABLE IF NOT EXISTS cursors (pool TEXT PRIMARY KEY, last_sig TEXT);
  CREATE TABLE IF NOT EXISTS holders (
    mint TEXT PRIMARY KEY, count INTEGER NOT NULL, top TEXT NOT NULL, updated INTEGER NOT NULL
  );
`);
const insTrade = db.prepare(
  'INSERT OR IGNORE INTO trades (sig, mint, trader, side, sol, tokens, price_sol, ts, slot) VALUES (?,?,?,?,?,?,?,?,?)'
);
const getCursor = db.prepare('SELECT last_sig FROM cursors WHERE pool = ?');
const setCursor = db.prepare('INSERT INTO cursors (pool, last_sig) VALUES (?, ?) ON CONFLICT(pool) DO UPDATE SET last_sig = excluded.last_sig');
const setHolders = db.prepare(
  'INSERT INTO holders (mint, count, top, updated) VALUES (?,?,?,?) ON CONFLICT(mint) DO UPDATE SET count = excluded.count, top = excluded.top, updated = excluded.updated'
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = (acc) => acc.poolState ?? acc;

async function listPools() {
  const pools = await client.state.getPoolsByConfig(config);
  return pools.map((p) => {
    const s = state(p.account);
    return {
      pool: p.publicKey.toBase58(),
      mint: s.baseMint.toBase58(),
      baseVault: s.baseVault.toBase58(),
      quoteVault: s.quoteVault.toBase58(),
      creator: s.creator.toBase58(),
    };
  });
}

/** New signatures for a pool since the stored cursor, oldest first. */
async function newSignatures(pool) {
  const until = getCursor.get(pool)?.last_sig ?? undefined;
  const out = [];
  let before;
  for (let page = 0; page < 10; page++) {
    const batch = await conn.getSignaturesForAddress(new PublicKey(pool), { until, before, limit: 1000 });
    out.push(...batch);
    if (batch.length < 1000) break;
    before = batch[batch.length - 1].signature;
  }
  return out.reverse();
}

function vaultDelta(meta, keys, vault) {
  const idx = keys.indexOf(vault);
  if (idx < 0) return 0;
  const amt = (list) => Number(list?.find((b) => b.accountIndex === idx)?.uiTokenAmount?.amount ?? 0);
  return amt(meta.postTokenBalances) - amt(meta.preTokenBalances);
}

function parseTrade(tx, p) {
  if (!tx?.meta || tx.meta.err) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey.toBase58?.() ?? String(k.pubkey)));
  const dBase = vaultDelta(tx.meta, keys, p.baseVault) / 10 ** BASE_DECIMALS;
  const dQuote = vaultDelta(tx.meta, keys, p.quoteVault) / 10 ** QUOTE_DECIMALS;
  const trader = keys[0];
  // Create + dev buy in one tx: the base vault is created here (no pre balance) and is
  // minted the full supply minus the buy, so read the buy from the trader's token balance.
  const baseIdx = keys.indexOf(p.baseVault);
  const vaultIsNew = baseIdx >= 0 && !tx.meta.preTokenBalances?.some((b) => b.accountIndex === baseIdx);
  if (vaultIsNew && dQuote > 0) {
    const got = tx.meta.postTokenBalances?.find((b) => b.mint === p.mint && b.owner === trader);
    const tokens = Number(got?.uiTokenAmount?.amount ?? 0) / 10 ** BASE_DECIMALS;
    if (tokens > 0) return { side: 'buy', tokens, sol: dQuote, price: dQuote / tokens, trader };
    return null;
  }
  let side;
  if (dBase < 0 && dQuote > 0) side = 'buy';
  else if (dBase > 0 && dQuote < 0) side = 'sell';
  else return null; // create, migration, fee claims
  const tokens = Math.abs(dBase);
  const sol = Math.abs(dQuote);
  return { side, tokens, sol, price: sol / tokens, trader };
}

async function indexTrades(p) {
  const sigs = await newSignatures(p.pool);
  for (const s of sigs) {
    if (!s.err) {
      const tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
      const t = parseTrade(tx, p);
      if (t) insTrade.run(s.signature, p.mint, t.trader, t.side, t.sol, t.tokens, t.price, tx.blockTime ?? s.blockTime ?? 0, s.slot);
    }
    setCursor.run(p.pool, s.signature);
  }
  return sigs.length;
}

async function indexHolders(p) {
  // Token accounts for this mint: owner (offset 32) + amount (offset 64) only.
  const accounts = await conn.getProgramAccounts(TOKEN_PROGRAM_ID, {
    commitment: 'confirmed',
    dataSlice: { offset: 32, length: 40 },
    filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: p.mint } }],
  });
  const byOwner = new Map();
  for (const { account } of accounts) {
    const owner = new PublicKey(account.data.subarray(0, 32)).toBase58();
    const amount = Number(account.data.readBigUInt64LE(32)) / 10 ** BASE_DECIMALS;
    if (amount > 0) byOwner.set(owner, (byOwner.get(owner) ?? 0) + amount);
  }
  const rows = [...byOwner.entries()]
    .map(([owner, amount]) => ({
      owner,
      amount,
      label: owner === poolAuthority ? 'curve' : owner === dammAuthority ? 'pool' : owner === p.creator ? 'dev' : undefined,
    }))
    .sort((a, b) => b.amount - a.amount);
  const count = rows.filter((r) => r.label !== 'curve' && r.label !== 'pool').length;
  setHolders.run(p.mint, count, JSON.stringify(rows.slice(0, 20)), Date.now());
}

let pools = [];
let lastPoolRefresh = 0;
const lastHolders = new Map();

async function tick() {
  if (Date.now() - lastPoolRefresh > 30_000) {
    pools = await listPools();
    lastPoolRefresh = Date.now();
  }
  for (const p of pools) {
    try {
      const n = await indexTrades(p);
      // Holder counts change only on trades; refresh after activity or once a minute.
      if (n > 0 || Date.now() - (lastHolders.get(p.mint) ?? 0) > HOLDER_REFRESH_MS) {
        await indexHolders(p);
        lastHolders.set(p.mint, Date.now());
      }
    } catch (e) {
      console.error(`pool ${p.pool}:`, e.message);
      await sleep(2_000);
    }
  }
}

console.log(`indexer: config ${POOL_CONFIG_KEY}, db ${DB_PATH}`);
for (;;) {
  try {
    await tick();
  } catch (e) {
    console.error('tick failed:', e.message);
  }
  await sleep(TRADE_POLL_MS);
}
