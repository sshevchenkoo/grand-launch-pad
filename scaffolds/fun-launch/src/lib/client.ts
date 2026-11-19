// Browser-side helpers shared by pages.
import { Transaction } from '@solana/web3.js';
import { useQuery } from '@tanstack/react-query';

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'Grand Launch Pad';
export const NETWORK = (process.env.NEXT_PUBLIC_SOLANA_NETWORK || 'mainnet-beta') as
  | 'devnet'
  | 'mainnet-beta';

export const TOTAL_SUPPLY = 1_000_000_000;

export type LaunchpadInfo = { startMcapSol: number; bondMcapSol: number; feeClaimer: string; solUsd: number | null };
/** Start/bond market caps of the active curve, read from chain. */
export const useLaunchpad = () =>
  useQuery({
    queryKey: ['launchpad'],
    queryFn: () => getJson<LaunchpadInfo>('/api/launchpad'),
    staleTime: 60_000,
  });

/** Market cap in USD when the SOL price is known, otherwise in SOL. */
export function fmtCap(sol: number | undefined, solUsd: number | null | undefined) {
  if (sol == null) return '—';
  return solUsd ? fmtUsd(sol * solUsd) : `${fmtNum(sol)} SOL`;
}

const SUB = '₀₁₂₃₄₅₆₇₈₉';
/** Tiny prices pump.fun-style: 0.00000000241 → $0.0₈241 (8 zeros after the point). */
export function fmtPrice(v: number | null | undefined, unit: '$' | 'SOL' = '$') {
  if (v == null || !isFinite(v) || v <= 0) return '—';
  const wrap = (s: string) => (unit === '$' ? `$${s}` : `${s} SOL`);
  if (v >= 1) return wrap(v.toFixed(2));
  const zeros = Math.floor(-Math.log10(v)); // zeros between "0." and the first digit
  if (zeros < 4) return wrap(v.toPrecision(3));
  const digits = String(Math.round(v * 10 ** (zeros + 3))).slice(0, 3).replace(/0+$/, '');
  const sub = [...String(zeros)].map((d) => SUB[Number(d)]).join('');
  return wrap(`0.0${sub}${digits}`);
}

export type Token = {
  mint: string;
  pool: string;
  creator: string;
  name: string;
  symbol: string;
  uri: string;
  image?: string;
  description?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  createdAt: number;
  mcapSol: number;
  priceSol: number;
  progress: number;
  migrated: boolean;
  volume24hSol: number;
  volumeSol: number;
  holders: number | null;
  trades: number;
  balance?: number;
  createdByMe?: boolean; // set by the profile page
};

export type Trade = { sig: string; trader: string; side: 'buy' | 'sell'; sol: number; tokens: number; priceSol: number; ts: number };
export type Holder = { owner: string; amount: number; label?: 'curve' | 'pool' | 'dev' };
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type Activity = { trades: Trade[]; candles: Candle[]; holders: { count: number | null; top: Holder[]; updated: number | null } };

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export const postJson = <T,>(url: string, data: unknown) =>
  getJson<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

/** Wallet signs a server-built tx, server relays it. Returns the signature. */
export async function signAndSend(
  txBase64: string,
  signTransaction: (tx: Transaction) => Promise<Transaction>,
  prepare?: (tx: Transaction) => void
): Promise<string> {
  const tx = Transaction.from(Buffer.from(txBase64, 'base64'));
  prepare?.(tx);
  const signed = await signTransaction(tx);
  const { signature } = await postJson<{ signature: string }>('/api/send-transaction', {
    signedTransaction: signed.serialize().toString('base64'),
  });
  return signature;
}

export const explorerUrl = (kind: 'tx' | 'account' | 'token', id: string) =>
  `https://solscan.io/${kind}/${id}${NETWORK === 'devnet' ? '?cluster=devnet' : ''}`;

export function fmtUsd(v: number | null | undefined) {
  if (v == null || !isFinite(v)) return '—';
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}

export function fmtNum(v: number, digits = 2) {
  if (!isFinite(v)) return '—';
  if (v >= 1_000_000_000) return `${(v / 1e9).toFixed(digits)}B`;
  if (v >= 1_000_000) return `${(v / 1e6).toFixed(digits)}M`;
  if (v >= 1_000) return `${(v / 1e3).toFixed(digits)}K`;
  return v.toLocaleString(undefined, { maximumFractionDigits: v < 1 ? 6 : digits });
}

export function timeAgo(unix: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unix));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
