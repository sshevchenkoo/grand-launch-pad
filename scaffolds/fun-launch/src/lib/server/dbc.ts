// Server-only helpers: read launchpad state straight from the chain through the
// Meteora DBC SDK, so the app works on devnet and mainnet without an indexer and
// the RPC key never reaches the browser.
import { Connection, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import {
  DynamicBondingCurveClient,
  deriveMintMetadata,
  getPriceFromSqrtPrice,
} from '@meteora-ag/dynamic-bonding-curve-sdk';
import BN from 'bn.js';
import { lookup } from 'dns/promises';
import { getStats } from './store';

const RPC_URL = process.env.RPC_URL as string;
const POOL_CONFIG_KEY = process.env.POOL_CONFIG_KEY as string;

if (!RPC_URL || !POOL_CONFIG_KEY) {
  throw new Error('Missing RPC_URL or POOL_CONFIG_KEY');
}

export const TOTAL_SUPPLY = 1_000_000_000;
const BASE_DECIMALS = 6;
const QUOTE_DECIMALS = 9;

let _connection: Connection | null = null;
let _client: DynamicBondingCurveClient | null = null;

export function getConnection() {
  if (!_connection) _connection = new Connection(RPC_URL, 'confirmed');
  return _connection;
}

export function getClient() {
  if (!_client) _client = new DynamicBondingCurveClient(getConnection(), 'confirmed');
  return _client;
}

export const configKey = () => new PublicKey(POOL_CONFIG_KEY);

// Tokens can't be deleted on chain; HIDDEN_MINTS (comma-separated) hides them from the site.
const HIDDEN = new Set((process.env.HIDDEN_MINTS ?? '').split(',').map((m) => m.trim()).filter(Boolean));
export const isHidden = (mint: string) => HIDDEN.has(mint);

// Anchor decodes the account as { poolState: {...} } for the standard pool layout.
type AnyPool = { poolState?: PoolState } & Partial<PoolState>;
type PoolState = {
  config: PublicKey;
  creator: PublicKey;
  baseMint: PublicKey;
  quoteReserve: BN;
  sqrtPrice: BN;
  activationPoint: BN;
  isMigrated: number;
};
export const poolState = (acc: AnyPool): PoolState => (acc.poolState ?? acc) as PoolState;

let configCache: { at: number; value: any } | null = null;
export async function getLaunchpadConfig() {
  if (configCache && Date.now() - configCache.at < 5 * 60_000) return configCache.value;
  const value = await getClient().state.getPoolConfig(configKey());
  if (!value) throw new Error('Launchpad config account not found on this network');
  configCache = { at: Date.now(), value };
  return value;
}

// Start and bond market caps come from the on-chain config, so the UI is right for
// any curve (main or test) without hardcoded numbers.
export async function getCurveInfo() {
  const cfg = await getLaunchpadConfig();
  const feeClaimer = (cfg.feeClaimer as PublicKey).toBase58();
  const mcap = (sqrt: BN) => Number(getPriceFromSqrtPrice(sqrt, BASE_DECIMALS, QUOTE_DECIMALS)) * TOTAL_SUPPLY;
  return {
    startMcapSol: mcap(cfg.sqrtStartPrice),
    bondMcapSol: mcap(cfg.migrationSqrtPrice ?? cfg.curve[0].sqrtPrice),
    feeClaimer,
  };
}

export type PartnerFee = { pool: string; mint: string; name: string; symbol: string; image?: string; unclaimedSol: number; migrated: boolean };

/** Unclaimed partner (platform) trading fees per pool on our config. Includes hidden tokens: fees are fees. */
export async function getPartnerFees(): Promise<PartnerFee[]> {
  const pools = (await getClient().state.getPoolsByConfig(configKey())) as any[];
  const meta = await getMetadata(pools.map((p) => poolState(p.account).baseMint));
  return pools
    .map((p) => {
      const s = poolState(p.account) as PoolState & { partnerQuoteFee: BN };
      const m = meta.get(s.baseMint.toBase58());
      return {
        pool: p.publicKey.toBase58(),
        mint: s.baseMint.toBase58(),
        name: m?.name ?? 'Unknown',
        symbol: m?.symbol ?? '???',
        image: m?.image,
        unclaimedSol: Number(s.partnerQuoteFee.toString()) / 10 ** QUOTE_DECIMALS,
        migrated: !!s.isMigrated,
      };
    })
    .sort((a, b) => b.unclaimedSol - a.unclaimedSol);
}

export type TokenMeta = {
  name: string;
  symbol: string;
  uri: string;
  image?: string;
  description?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
};

export type TokenSummary = TokenMeta & {
  mint: string;
  pool: string;
  creator: string;
  createdAt: number;
  mcapSol: number;
  priceSol: number;
  progress: number;
  migrated: boolean;
  volume24hSol: number;
  volumeSol: number;
  holders: number | null;
  trades: number;
};

// Metaplex metadata layout: key u8, update authority 32, mint 32, then
// name/symbol/uri as u32-length-prefixed strings padded with NULs.
function parseMetaplex(data: Buffer) {
  let o = 1 + 32 + 32;
  const read = () => {
    const len = data.readUInt32LE(o);
    o += 4;
    const s = data.subarray(o, o + len).toString('utf8').replace(/\0+$/, '').trim();
    o += len;
    return s;
  };
  const name = read();
  const symbol = read();
  const uri = read();
  return { name, symbol, uri };
}

// Metadata URIs come from whoever created the pool (anyone can use our config
// directly), so only follow/serve public http(s) URLs. This blocks SSRF to
// localhost / AWS metadata / private ranges, and stops browsers from being asked
// for local-network access by an image like http://localhost:3000/...
function isPublicUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (/^\d+$/.test(h)) return false; // decimal IP like http://2130706433
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224)
      return false;
  }
  if (h.includes(':')) {
    if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:')) return false;
  }
  return true;
}

/** fetch() that re-checks every hop and the resolved IPs (a public name can point at 127.0.0.1). */
async function safeFetch(uri: string, signal: AbortSignal): Promise<Response | null> {
  let url = uri;
  for (let hop = 0; hop < 3; hop++) {
    if (!isPublicUrl(url)) return null;
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    const addrs = await lookup(host, { all: true }).catch((): { address: string; family: number }[] => []);
    if (!addrs.length || addrs.some((a) => !isPublicUrl(`http://${a.family === 6 ? `[${a.address}]` : a.address}/`))) return null;
    const res = await fetch(url, { signal, redirect: 'manual' });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, url).toString();
      continue;
    }
    return res;
  }
  return null;
}

const jsonCache = new Map<string, Partial<TokenMeta>>();
async function fetchOffchain(uri: string): Promise<Partial<TokenMeta>> {
  if (!isPublicUrl(uri)) return {};
  const hit = jsonCache.get(uri);
  if (hit) return hit;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const res = await safeFetch(uri, ctrl.signal);
    clearTimeout(t);
    if (!res?.ok) return {};
    const j = await res.json();
    const pick = (v: unknown) => (typeof v === 'string' && v.length < 500 ? v : undefined);
    const link = (v: unknown) => {
      const x = pick(v);
      return isPublicUrl(x) ? x : undefined;
    };
    const meta = {
      image: link(j.image),
      description: pick(j.description),
      website: link(j.website),
      twitter: link(j.twitter),
      telegram: link(j.telegram),
    };
    jsonCache.set(uri, meta);
    return meta;
  } catch {
    return {};
  }
}

export async function getMetadata(mints: PublicKey[]): Promise<Map<string, TokenMeta>> {
  const out = new Map<string, TokenMeta>();
  const conn = getConnection();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const infos = await conn.getMultipleAccountsInfo(chunk.map((m) => deriveMintMetadata(m)));
    await Promise.all(
      infos.map(async (info, j) => {
        const mint = chunk[j]!.toBase58();
        if (!info) {
          out.set(mint, { name: 'Unknown', symbol: '???', uri: '' });
          return;
        }
        const base = parseMetaplex(info.data as Buffer);
        out.set(mint, { ...base, ...(await fetchOffchain(base.uri)) });
      })
    );
  }
  return out;
}

function summarize(
  pubkey: PublicKey,
  acc: AnyPool,
  meta: TokenMeta | undefined,
  threshold: BN
): TokenSummary {
  const s = poolState(acc);
  const priceSol = Number(getPriceFromSqrtPrice(s.sqrtPrice, BASE_DECIMALS, QUOTE_DECIMALS));
  const progress = threshold.isZero()
    ? 0
    : Math.min(1, Number(s.quoteReserve.muln(10_000).div(threshold)) / 10_000);
  return {
    ...(meta ?? { name: 'Unknown', symbol: '???', uri: '' }),
    mint: s.baseMint.toBase58(),
    pool: pubkey.toBase58(),
    creator: s.creator.toBase58(),
    createdAt: Number(s.activationPoint),
    priceSol,
    mcapSol: priceSol * TOTAL_SUPPLY,
    progress: s.isMigrated ? 1 : progress,
    migrated: !!s.isMigrated,
    volume24hSol: 0,
    volumeSol: 0,
    holders: null,
    trades: 0,
  };
}

async function summarizeAll(pools: { publicKey: PublicKey; account: any }[]) {
  const cfg = await getLaunchpadConfig();
  const ours = pools.filter(
    (p) => poolState(p.account).config.equals(configKey()) && !isHidden(poolState(p.account).baseMint.toBase58())
  );
  const meta = await getMetadata(ours.map((p) => poolState(p.account).baseMint));
  const list = ours
    .map((p) =>
      summarize(
        p.publicKey,
        p.account,
        meta.get(poolState(p.account).baseMint.toBase58()),
        cfg.migrationQuoteThreshold
      )
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const stats = getStats(list.map((t) => t.mint));
  return list.map((t) => ({ ...t, ...stats.get(t.mint) }));
}

let listCache: { at: number; value: TokenSummary[] } | null = null;
export async function listTokens(): Promise<TokenSummary[]> {
  if (listCache && Date.now() - listCache.at < 10_000) return listCache.value;
  const pools = await getClient().state.getPoolsByConfig(configKey());
  const value = await summarizeAll(pools as any);
  listCache = { at: Date.now(), value };
  return value;
}

// Short per-key caches: these hit getProgramAccounts / token-account scans on the RPC.
function cached<T>(ttlMs: number, fn: (key: string) => Promise<T>) {
  const m = new Map<string, { at: number; value: T }>();
  return async (key: string): Promise<T> => {
    const hit = m.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await fn(key);
    if (m.size > 5_000) m.clear();
    m.set(key, { at: Date.now(), value });
    return value;
  };
}

const byCreator = cached(10_000, async (c) => summarizeAll((await getClient().state.getPoolsByCreator(new PublicKey(c))) as any));
export const listTokensByCreator = (creator: PublicKey) => byCreator(creator.toBase58());

export async function getToken(mint: PublicKey): Promise<TokenSummary | null> {
  const pool = await getClient().state.getPoolByBaseMint(mint);
  if (!pool) return null;
  const [summary] = await summarizeAll([pool as any]);
  return summary ?? null;
}

const holdingsCache = cached(8_000, (o) => getHoldingsUncached(new PublicKey(o)));
export const getHoldings = (owner: PublicKey) => holdingsCache(owner.toBase58());

async function getHoldingsUncached(owner: PublicKey) {
  const [tokens, accounts] = await Promise.all([
    listTokens(),
    getConnection().getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
  ]);
  const balances = new Map<string, number>();
  for (const { account } of accounts.value) {
    const info = account.data.parsed?.info;
    const amount = Number(info?.tokenAmount?.uiAmount ?? 0);
    if (info?.mint && amount > 0) balances.set(info.mint, amount);
  }
  return tokens
    .filter((t) => balances.has(t.mint))
    .map((t) => ({ ...t, balance: balances.get(t.mint)! }));
}

let solCache: { at: number; value: number | null } | null = null;
export async function getSolUsd(): Promise<number | null> {
  if (solCache && Date.now() - solCache.at < 60_000) return solCache.value;
  try {
    const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
    const value = (await r.json())?.solana?.usd ?? null;
    solCache = { at: Date.now(), value };
    return value;
  } catch {
    return solCache?.value ?? null;
  }
}

export { BASE_DECIMALS, QUOTE_DECIMALS };
