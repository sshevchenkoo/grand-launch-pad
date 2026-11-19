// Platform fee dashboard: unclaimed trading fees per pool, claimed by the fee wallet in its own wallet app.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUnifiedWalletContext, useWallet } from '@jup-ag/wallet-adapter';
import { Transaction } from '@solana/web3.js';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import Page from '@/components/ui/Page/Page';
import { Button } from '@/components/ui/button';
import { TokenImage } from '@/components/neon/TokenCard';
import { explorerUrl, fmtCap, fmtNum, getJson, postJson, short } from '@/lib/client';

type Fees = {
  feeClaimer: string;
  totalSol: number;
  solUsd: number | null;
  pools: { pool: string; mint: string; name: string; symbol: string; image?: string; unclaimedSol: number; migrated: boolean }[];
};
type Claim = { txs: { pool: string; symbol: string; sol: number; tx: string }[] };

export default function FeesPage() {
  const { publicKey, signAllTransactions } = useWallet();
  const { setShowModal } = useUnifiedWalletContext();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const wallet = publicKey?.toBase58();

  const fees = useQuery({ queryKey: ['fees'], queryFn: () => getJson<Fees>('/api/fees'), refetchInterval: 20_000 });
  const isOwner = !!wallet && fees.data?.feeClaimer === wallet;
  const claimable = fees.data?.pools.filter((p) => p.unclaimedSol >= 0.0001) ?? [];

  async function claim(pools?: string[]) {
    if (!publicKey || !signAllTransactions) return setShowModal(true);
    setBusy(true);
    try {
      const { txs } = await postJson<Claim>('/api/fees/claim', { wallet, pools });
      const signed = await signAllTransactions(txs.map((t) => Transaction.from(Buffer.from(t.tx, 'base64'))));
      let got = 0;
      for (let i = 0; i < signed.length; i++) {
        try {
          const { signature } = await postJson<{ signature: string }>('/api/send-transaction', {
            signedTransaction: signed[i]!.serialize().toString('base64'),
          });
          got += txs[i]!.sol;
          toast.success(`Claimed ${fmtNum(txs[i]!.sol, 4)} SOL from $${txs[i]!.symbol}`, {
            action: { label: 'View', onClick: () => window.open(explorerUrl('tx', signature), '_blank', 'noopener') },
          });
        } catch (e) {
          toast.error(`$${txs[i]!.symbol}: ${e instanceof Error ? e.message : 'claim failed'}`);
        }
      }
      if (got) toast.success(`Total claimed: ${fmtNum(got, 4)} SOL`);
      qc.invalidateQueries({ queryKey: ['fees'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Claim failed');
    } finally {
      setBusy(false);
    }
  }

  if (!wallet)
    return (
      <Page containerClassName="items-center justify-center">
        <div className="text-center">
          <h1 className="font-display mb-3 text-4xl"><span className="sunset-text">Platform fees</span></h1>
          <p className="mb-5 text-neutral-400">Connect the platform fee wallet to see and claim fees.</p>
          <Button size="lg" onClick={() => setShowModal(true)}>Connect wallet</Button>
        </div>
      </Page>
    );
  if (fees.data && !isOwner)
    return (
      <Page containerClassName="items-center justify-center">
        <p className="text-neutral-400">This page is for the platform fee wallet only.</p>
      </Page>
    );

  const usd = fees.data?.solUsd ?? null;
  return (
    <Page>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl"><span className="sunset-text">Platform fees</span></h1>
          <p className="text-sm text-neutral-400">
            Your 1% of every trade on the curve. Fee wallet {short(fees.data?.feeClaimer ?? '')}.
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xs uppercase tracking-wider text-neutral-500">Unclaimed</div>
          <div className="font-display text-3xl text-emerald">{fmtNum(fees.data?.totalSol ?? 0, 4)} SOL</div>
          <div className="text-xs text-neutral-400">{usd ? fmtCap(fees.data?.totalSol ?? 0, usd) : ''}</div>
        </div>
      </div>

      <div className="mb-4">
        <Button size="lg" disabled={busy || !claimable.length} onClick={() => claim()}>
          {busy ? 'Confirm in wallet…' : claimable.length ? `Claim all (${Math.min(claimable.length, 10)} pools)` : 'Nothing to claim'}
        </Button>
        {claimable.length > 10 && <p className="mt-1 text-2xs text-neutral-500">Up to 10 pools per claim; press again for the rest.</p>}
      </div>

      <div className="rounded-2xl border border-neutral-850 bg-neutral-950">
        {fees.isLoading ? (
          <div className="h-40 animate-pulse" />
        ) : !fees.data?.pools.length ? (
          <p className="p-6 text-center text-sm text-neutral-500">No tokens yet.</p>
        ) : (
          <ul className="divide-y divide-neutral-900">
            {fees.data.pools.map((p) => (
              <li key={p.pool} className="flex items-center gap-3 p-3">
                <TokenImage token={p} />
                <div className="min-w-0 flex-1">
                  <Link href={`/token/${p.mint}`} className="truncate font-semibold hover:text-primary">{p.name}</Link>
                  <div className="text-xs text-neutral-400">
                    ${p.symbol} {p.migrated && <span className="ml-1 rounded bg-emerald/20 px-1 text-2xs text-emerald">bonded</span>}
                  </div>
                </div>
                <div className="text-right text-sm">
                  <div className="font-semibold">{fmtNum(p.unclaimedSol, 5)} SOL</div>
                  {usd && <div className="text-2xs text-neutral-500">{fmtCap(p.unclaimedSol, usd)}</div>}
                </div>
                <Button size="sm" variant="secondary" disabled={busy || p.unclaimedSol < 0.0001} onClick={() => claim([p.pool])}>
                  Claim
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-3 text-2xs text-neutral-500">
        After a token bonds, its curve fees stay claimable here. Your share of the Meteora pool&apos;s LP fees is held in an LP
        position NFT in your wallet and is claimed on Meteora.
      </p>
    </Page>
  );
}
