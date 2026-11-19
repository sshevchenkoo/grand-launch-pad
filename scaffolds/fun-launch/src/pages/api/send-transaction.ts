// Relays an already-signed transaction to the RPC so the RPC key stays server-side.
// Only launchpad transactions are relayed: otherwise this would be an open relay that
// anyone could use to burn the RPC quota.
import { NextApiRequest, NextApiResponse } from 'next';
import { ComputeBudgetProgram, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { DYNAMIC_BONDING_CURVE_PROGRAM_ID } from '@meteora-ag/dynamic-bonding-curve-sdk';
import { getConnection } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

// Top-level programs our create/swap transactions use (SOL wrap/unwrap, ATAs, the curve).
const ALLOWED = new Set(
  [DYNAMIC_BONDING_CURVE_PROGRAM_ID, ComputeBudgetProgram.programId, SystemProgram.programId, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID].map(
    (p) => new PublicKey(p).toBase58()
  )
);
const DBC = new PublicKey(DYNAMIC_BONDING_CURVE_PROGRAM_ID).toBase58();

function isLaunchpadTx(tx: Transaction) {
  if (!tx.instructions.length || tx.instructions.length > 12) return false;
  if (!tx.instructions.every((ix) => ALLOWED.has(ix.programId.toBase58()))) return false;
  // Must call the curve program. Which config/pool it uses is enforced when we build the tx
  // (/api/upload, /api/swap); a tx built elsewhere only spends its signer's own funds.
  const dbcIxs = tx.instructions.filter((ix) => ix.programId.toBase58() === DBC);
  return dbcIxs.length > 0;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (limit(req, res, 'send', 30, 60_000)) return;

  try {
    const { signedTransaction } = req.body as { signedTransaction?: string };
    if (typeof signedTransaction !== 'string' || signedTransaction.length > 2000)
      return res.status(400).json({ error: 'Missing or invalid signed transaction' });

    const tx = Transaction.from(Buffer.from(signedTransaction, 'base64'));
    if (!tx.verifySignatures()) return res.status(400).json({ error: 'Transaction is not fully signed' });
    if (!isLaunchpadTx(tx)) return res.status(400).json({ error: 'Only launchpad transactions can be sent here' });

    const conn = getConnection();
    const signature = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3 });
    const result = await conn.confirmTransaction(
      {
        signature,
        blockhash: tx.recentBlockhash!,
        lastValidBlockHeight: tx.lastValidBlockHeight ?? (await conn.getBlockHeight()) + 150,
      },
      'confirmed'
    );
    if (result.value.err) throw new Error(`Transaction failed: ${JSON.stringify(result.value.err)}`);

    res.status(200).json({ success: true, signature });
  } catch (error) {
    console.error('Transaction error:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
}
