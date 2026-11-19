import type { NextApiRequest, NextApiResponse } from 'next';
import { getCurveInfo, getSolUsd } from '@/lib/server/dbc';

export default async function handler(_req: NextApiRequest, res: NextApiResponse) {
  try {
    const [curve, solUsd] = await Promise.all([getCurveInfo(), getSolUsd()]);
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    res.status(200).json({ ...curve, solUsd });
  } catch (e) {
    console.error('launchpad error', e);
    res.status(500).json({ error: e instanceof Error ? e.message : 'Failed to load launchpad info' });
  }
}
