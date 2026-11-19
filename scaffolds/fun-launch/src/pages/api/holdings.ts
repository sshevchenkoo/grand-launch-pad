import type { NextApiRequest, NextApiResponse } from 'next';
import { PublicKey } from '@solana/web3.js';
import { getHoldings, getSolUsd } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (limit(req, res, 'holdings', 60, 60_000)) return;
  let owner: PublicKey;
  try {
    owner = new PublicKey(String(req.query.wallet));
  } catch {
    return res.status(400).json({ error: 'Invalid wallet address' });
  }
  try {
    const [tokens, solUsd] = await Promise.all([getHoldings(owner), getSolUsd()]);
    res.status(200).json({ tokens, solUsd });
  } catch (e) {
    console.error('holdings error', e);
    res.status(500).json({ error: e instanceof Error ? e.message : 'Failed to load holdings' });
  }
}
