// Read-only access to the indexer's SQLite DB (scripts/indexer.mjs writes it).
// If the DB is missing (indexer not running, e.g. local dev) everything returns empty.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'fs';

const DB_PATH = process.env.INDEXER_DB || '/var/lib/neon-keys/indexer.db';

let _db: DatabaseSync | null = null;
function db(): DatabaseSync | null {
  if (_db) return _db;
  if (!existsSync(DB_PATH)) return null;
  _db = new DatabaseSync(DB_PATH, { readOnly: true });
  return _db;
}

export type Trade = {
  sig: string;
  trader: string;
  side: 'buy' | 'sell';
  sol: number;
  tokens: number;
  priceSol: number;
  ts: number;
};

export type Holder = { owner: string; amount: number; label?: 'curve' | 'pool' | 'dev' };

export function getTrades(mint: string, limit = 50): Trade[] {
  const d = db();
  if (!d) return [];
  return d
    .prepare(
      'SELECT sig, trader, side, sol, tokens, price_sol AS priceSol, ts FROM trades WHERE mint = ? ORDER BY ts DESC, slot DESC LIMIT ?'
    )
    .all(mint, limit) as unknown as Trade[];
}

/** OHLC of price in SOL per bucket of `tf` seconds, oldest first. */
export function getCandles(mint: string, tf: number) {
  const d = db();
  if (!d) return [];
  const rows = d
    .prepare('SELECT price_sol AS p, sol, ts FROM trades WHERE mint = ? ORDER BY ts ASC, slot ASC')
    .all(mint) as { p: number; sol: number; ts: number }[];
  const out: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
  for (const r of rows) {
    const time = Math.floor(r.ts / tf) * tf;
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, r.p);
      last.low = Math.min(last.low, r.p);
      last.close = r.p;
      last.volume += r.sol;
    } else {
      // Open at the previous close so candles connect like on pump.fun.
      const open = last ? last.close : r.p;
      out.push({ time, open, high: Math.max(open, r.p), low: Math.min(open, r.p), close: r.p, volume: r.sol });
    }
  }
  return out;
}

export type Stats = { volume24hSol: number; volumeSol: number; holders: number | null; trades: number };

export function getStats(mints: string[]): Map<string, Stats> {
  const out = new Map<string, Stats>();
  const d = db();
  for (const m of mints) out.set(m, { volume24hSol: 0, volumeSol: 0, holders: null, trades: 0 });
  if (!d || !mints.length) return out;
  const since = Math.floor(Date.now() / 1000) - 86_400;
  const vol = d
    .prepare(
      'SELECT mint, SUM(sol) AS total, SUM(CASE WHEN ts >= ? THEN sol ELSE 0 END) AS day, COUNT(*) AS n FROM trades GROUP BY mint'
    )
    .all(since) as { mint: string; total: number; day: number; n: number }[];
  for (const v of vol) {
    const s = out.get(v.mint);
    if (s) Object.assign(s, { volumeSol: v.total, volume24hSol: v.day, trades: v.n });
  }
  const hold = d.prepare('SELECT mint, count FROM holders').all() as { mint: string; count: number }[];
  for (const h of hold) {
    const s = out.get(h.mint);
    if (s) s.holders = h.count;
  }
  return out;
}

export function getTopHolders(mint: string): { count: number | null; top: Holder[]; updated: number | null } {
  const d = db();
  const row = d?.prepare('SELECT count, top, updated FROM holders WHERE mint = ?').get(mint) as
    | { count: number; top: string; updated: number }
    | undefined;
  if (!row) return { count: null, top: [], updated: null };
  return { count: row.count, top: JSON.parse(row.top), updated: row.updated };
}
