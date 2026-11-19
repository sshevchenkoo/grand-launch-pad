// Builds unsigned claim transactions for the platform's trading fees. Only the config's
// feeClaimer can sign them (the program checks it), and we refuse to build for anyone else.
import type { NextApiRequest, NextApiResponse } from 'next';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { createCloseAccountInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { getClient, getConnection, getLaunchpadConfig, getPartnerFees } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

const U64_MAX = new BN('18446744073709551615');
const MAX_POOLS = 10;
const MIN_CLAIM_SOL = 0.0001; // skip dust that costs more in fees than it pays

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (limit(req, res, 'claim', 10, 60_000)) return;
  try {
    const wallet = new PublicKey(String(req.body?.wallet));
    const cfg = await getLaunchpadConfig();
    if (!wallet.equals(cfg.feeClaimer)) return res.status(403).json({ error: 'Only the platform fee wallet can claim' });

    const wanted = new Set<string>(Array.isArray(req.body?.pools) ? req.body.pools.map(String) : []);
    const pools = (await getPartnerFees())
      .filter((p) => p.unclaimedSol >= MIN_CLAIM_SOL && (!wanted.size || wanted.has(p.pool)))
      .slice(0, MAX_POOLS);
    if (!pools.length) return res.status(400).json({ error: 'Nothing to claim' });

    const { blockhash, lastValidBlockHeight } = await getConnection().getLatestBlockhash();
    const txs = [];
    for (const p of pools) {
      const tx = await getClient().partner.claimPartnerTradingFee({
        feeClaimer: wallet,
        payer: wallet,
        pool: new PublicKey(p.pool),
        maxBaseAmount: U64_MAX,
        maxQuoteAmount: U64_MAX,
      });
      // Our fees are SOL-only, but the SDK also creates an ATA for the memecoin (~0.0015 SOL rent)
      // in case of base-token fees. If that ATA didn't exist before, it's empty after the claim,
      // so close it in the same tx and the rent comes straight back.
      const ata = getAssociatedTokenAddressSync(new PublicKey(p.mint), wallet);
      if (!(await getConnection().getAccountInfo(ata))) {
        tx.add(createCloseAccountInstruction(ata, wallet, wallet));
      }
      tx.feePayer = wallet;
      tx.recentBlockhash = blockhash;
      tx.lastValidBlockHeight = lastValidBlockHeight;
      txs.push({ pool: p.pool, symbol: p.symbol, sol: p.unclaimedSol, tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64') });
    }
    res.status(200).json({ txs });
  } catch (e) {
    console.error('claim error', e);
    res.status(400).json({ error: e instanceof Error ? e.message : 'Failed to build claim' });
  }
}
