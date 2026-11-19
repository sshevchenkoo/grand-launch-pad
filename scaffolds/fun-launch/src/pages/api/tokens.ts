import type { NextApiRequest, NextApiResponse } from 'next';
import { PublicKey } from '@solana/web3.js';
import { getSolUsd, listTokens, listTokensByCreator } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (limit(req, res, 'tokens', 120, 60_000)) return;
  try {
    const creator = typeof req.query.creator === 'string' ? req.query.creator : undefined;
    let creatorKey: PublicKey | undefined;
    if (creator) {
      try {
        creatorKey = new PublicKey(creator);
      } catch {
        return res.status(400).json({ error: 'Invalid creator address' });
      }
    }
    const [tokens, solUsd] = await Promise.all([
      creatorKey ? listTokensByCreator(creatorKey) : listTokens(),
      getSolUsd(),
    ]);
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=20');
    res.status(200).json({ tokens, solUsd });
  } catch (e) {
    console.error('tokens error', e);
    res.status(500).json({ error: e instanceof Error ? e.message : 'Failed to load tokens' });
  }
}
