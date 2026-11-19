// Unclaimed platform fees per pool. The data is public on chain anyway; claiming is gated in ./claim.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getCurveInfo, getPartnerFees, getSolUsd } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (limit(req, res, 'fees', 30, 60_000)) return;
  try {
    const [pools, curve, solUsd] = await Promise.all([getPartnerFees(), getCurveInfo(), getSolUsd()]);
    const totalSol = pools.reduce((s, p) => s + p.unclaimedSol, 0);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ feeClaimer: curve.feeClaimer, pools, totalSol, solUsd });
  } catch (e) {
    console.error('fees error', e);
    res.status(500).json({ error: 'Failed to load fees' });
  }
}
