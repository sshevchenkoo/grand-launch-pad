// Quotes a buy/sell on the bonding curve and, unless quoteOnly is set, returns an
// unsigned transaction for the user's wallet to sign. The server never signs.
import type { NextApiRequest, NextApiResponse } from 'next';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { SwapMode } from '@meteora-ag/dynamic-bonding-curve-sdk';
import {
  BASE_DECIMALS,
  QUOTE_DECIMALS,
  configKey,
  getClient,
  getConnection,
  getLaunchpadConfig,
  isHidden,
  poolState,
} from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

type Body = {
  mint: string;
  wallet?: string;
  side: 'buy' | 'sell';
  amount: string; // UI units: SOL for buy, tokens for sell
  slippageBps?: number;
  quoteOnly?: boolean;
};

function toBaseUnits(ui: string, decimals: number): BN {
  if (typeof ui !== 'string' || ui.length > 30 || !/^\d+(\.\d+)?$/.test(ui)) throw new Error('Invalid amount');
  const [int, frac = ''] = ui.split('.');
  return new BN(int + frac.slice(0, decimals).padEnd(decimals, '0'));
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (limit(req, res, 'swap', 120, 60_000)) return;
  try {
    const { mint, wallet, side, amount, quoteOnly } = req.body as Body;
    const slippageBps = Math.min(Math.max(Number(req.body.slippageBps ?? 300), 10), 5000);
    if (side !== 'buy' && side !== 'sell') throw new Error('Invalid side');

    const client = getClient();
    const pool = await client.state.getPoolByBaseMint(new PublicKey(mint));
    if (!pool) throw new Error('Pool not found');
    const state = poolState(pool.account as any);
    if (!state.config.equals(configKey()) || isHidden(state.baseMint.toBase58())) throw new Error('Token is not from this launchpad');
    if (state.isMigrated) throw new Error('Token has bonded. Trade it on a DEX now.');

    const config = await getLaunchpadConfig();
    const swapBaseForQuote = side === 'sell';
    const amountIn = toBaseUnits(amount, swapBaseForQuote ? BASE_DECIMALS : QUOTE_DECIMALS);
    if (amountIn.isZero()) throw new Error('Amount must be greater than zero');

    const conn = getConnection();
    const slot = await conn.getSlot();
    // The newest slot's block time is often not available yet (RPC -32004), so fall back to wall clock.
    const currentPoint =
      config.activationType === 0
        ? slot
        : ((await conn.getBlockTime(slot).catch((): number | null => null)) ?? Math.floor(Date.now() / 1000));

    // Buys use PartialFill: a buy bigger than what is left on the curve fills only
    // up to the bonding threshold instead of failing, and the rest stays in the wallet.
    const swapMode = swapBaseForQuote ? SwapMode.ExactIn : SwapMode.PartialFill;
    const quote = client.pool.swapQuote2({
      virtualPool: pool.account as any,
      config,
      swapBaseForQuote,
      swapMode,
      amountIn,
      slippageBps,
      hasReferral: false,
      eligibleForFirstSwapWithMinFee: false,
      currentPoint: new BN(currentPoint),
    } as any);
    const minimumAmountOut = quote.minimumAmountOut ?? new BN(0);

    const inDecimals = swapBaseForQuote ? BASE_DECIMALS : QUOTE_DECIMALS;
    const outDecimals = swapBaseForQuote ? QUOTE_DECIMALS : BASE_DECIMALS;
    const fmt = (v: BN, d: number) => Number(v.toString()) / 10 ** d;
    const spent = quote.includedFeeInputAmount ?? amountIn;
    const result = {
      outAmount: fmt(quote.outputAmount, outDecimals),
      minimumOut: fmt(minimumAmountOut, outDecimals),
      spent: fmt(spent, inDecimals),
      partial: spent.lt(amountIn),
    };
    if (quoteOnly) return res.status(200).json({ quote: result });

    if (!wallet) throw new Error('Wallet required');
    const owner = new PublicKey(wallet);
    const tx = await client.pool.swap2({
      owner,
      pool: pool.publicKey,
      swapMode,
      amountIn,
      minimumAmountOut,
      swapBaseForQuote,
      referralTokenAccount: null,
    } as any);
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
    tx.feePayer = owner;
    tx.recentBlockhash = blockhash;
    tx.lastValidBlockHeight = lastValidBlockHeight;

    res.status(200).json({
      quote: result,
      tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64'),
    });
  } catch (e) {
    console.error('swap error', e);
    res.status(400).json({ error: e instanceof Error ? e.message : 'Swap failed' });
  }
}
