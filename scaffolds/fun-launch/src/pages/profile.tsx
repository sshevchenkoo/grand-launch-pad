import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUnifiedWalletContext, useWallet } from '@jup-ag/wallet-adapter';
import Page from '@/components/ui/Page/Page';
import { Button } from '@/components/ui/button';
import { TokenGrid } from '@/components/neon/TokenCard';
import { Token, explorerUrl, getJson, short } from '@/lib/client';

type List = { tokens: Token[]; solUsd: number | null };

export default function Profile() {
  const { publicKey } = useWallet();
  const { setShowModal } = useUnifiedWalletContext();
  const wallet = publicKey?.toBase58();

  const created = useQuery({
    queryKey: ['created', wallet],
    queryFn: () => getJson<List>(`/api/tokens?creator=${wallet}`),
    enabled: !!wallet,
  });
  const holding = useQuery({
    queryKey: ['holdings', wallet],
    queryFn: () => getJson<List>(`/api/holdings?wallet=${wallet}`),
    enabled: !!wallet,
  });

  // One list: everything you created or hold. Created tokens get a dev badge,
  // held ones show your balance; a token you created and hold shows both.
  const tokens = useMemo(() => {
    const byMint = new Map<string, Token>();
    for (const t of holding.data?.tokens ?? []) byMint.set(t.mint, { ...t });
    for (const t of created.data?.tokens ?? []) byMint.set(t.mint, { ...t, ...byMint.get(t.mint), createdByMe: true });
    return [...byMint.values()].sort((a, b) => b.createdAt - a.createdAt);
  }, [created.data, holding.data]);

  if (!wallet)
    return (
      <Page containerClassName="items-center justify-center">
        <div className="text-center">
          <h1 className="font-display mb-3 text-4xl"><span className="sunset-text">Profile</span></h1>
          <p className="mb-5 text-neutral-400">Connect your wallet to see tokens you created and hold.</p>
          <Button size="lg" onClick={() => setShowModal(true)}>Connect wallet</Button>
        </div>
      </Page>
    );

  const error = (created.error ?? holding.error) as Error | null;
  const createdCount = created.data?.tokens.length;
  const heldCount = holding.data?.tokens.length;

  return (
    <Page>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl"><span className="sunset-text">Profile</span></h1>
          <a href={explorerUrl('account', wallet)} target="_blank" rel="noreferrer" className="text-sm text-neutral-400 hover:text-foreground">
            {short(wallet)}
          </a>
        </div>
        <div className="flex gap-4 text-sm text-neutral-400">
          <span>Created <b className="text-foreground">{createdCount ?? '…'}</b></span>
          <span>Holding <b className="text-foreground">{heldCount ?? '…'}</b></span>
        </div>
      </div>
      {error ? (
        <div className="rounded-2xl border border-rose/40 bg-rose/10 p-6 text-sm text-rose">{error.message}</div>
      ) : (
        <TokenGrid
          tokens={tokens}
          solUsd={created.data?.solUsd ?? holding.data?.solUsd ?? null}
          loading={created.isLoading || holding.isLoading}
          empty="You haven't created or bought any tokens yet."
        />
      )}
    </Page>
  );
}
