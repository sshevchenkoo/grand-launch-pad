import type { NextApiRequest, NextApiResponse } from 'next';
import { PublicKey } from '@solana/web3.js';
import { getSolUsd, getToken } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (limit(req, res, 'token', 120, 60_000)) return;
  let mint: PublicKey;
  try {
    mint = new PublicKey(String(req.query.mint));
  } catch {
    return res.status(400).json({ error: 'Invalid mint address' });
  }
  try {
    const [token, solUsd] = await Promise.all([getToken(mint), getSolUsd()]);
    if (!token) return res.status(404).json({ error: 'Token not found on this launchpad' });
    res.status(200).json({ token, solUsd });
  } catch (e) {
    console.error('token error', e);
    res.status(500).json({ error: e instanceof Error ? e.message : 'Failed to load token' });
  }
}
