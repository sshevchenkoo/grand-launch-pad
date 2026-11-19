// Trades, chart candles and holders for one token, from the indexer DB.
import type { NextApiRequest, NextApiResponse } from 'next';
import { PublicKey } from '@solana/web3.js';
import { getCandles, getTopHolders, getTrades } from '@/lib/server/store';
import { isHidden } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

const TIMEFRAMES = new Set([60, 300, 900, 3600]);

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (limit(req, res, 'activity', 240, 60_000)) return;
  let mint: string;
  try {
    mint = new PublicKey(String(req.query.mint)).toBase58();
  } catch {
    return res.status(400).json({ error: 'Invalid mint address' });
  }
  if (isHidden(mint)) return res.status(404).json({ error: 'Token not found on this launchpad' });
  const tf = TIMEFRAMES.has(Number(req.query.tf)) ? Number(req.query.tf) : 60;
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      trades: getTrades(mint, 100),
      candles: getCandles(mint, tf),
      holders: getTopHolders(mint),
    });
  } catch (e) {
    console.error('activity error', e);
    res.status(500).json({ error: 'Failed to load activity' });
  }
}
