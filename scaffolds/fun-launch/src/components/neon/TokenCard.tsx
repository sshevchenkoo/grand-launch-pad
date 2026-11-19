import Link from 'next/link';
import { Token, fmtCap, fmtNum, fmtUsd, short, timeAgo } from '@/lib/client';

export function BondBar({ progress, migrated }: { progress: number; migrated: boolean }) {
  const pct = Math.round(progress * 100);
  return (
    <div>
      <div className="mb-1 flex justify-between text-2xs uppercase tracking-wider text-neutral-400">
        <span>{migrated ? 'Bonded' : 'Bonding curve'}</span>
        <span className={migrated ? 'text-emerald' : 'text-neutral-200'}>{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-neutral-850">
        <div className="bond-bar h-full rounded-full" style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
    </div>
  );
}

export function TokenImage({ token, size = 'md' }: { token: Pick<Token, 'image' | 'symbol'>; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'h-24 w-24 md:h-32 md:w-32' : 'h-16 w-16';
  return token.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={token.image} alt="" className={`${cls} shrink-0 rounded-xl object-cover`} loading="lazy" />
  ) : (
    <div className={`${cls} flex shrink-0 items-center justify-center rounded-xl bg-neutral-850 font-display text-lg text-primary`}>
      {token.symbol.slice(0, 3)}
    </div>
  );
}

export function TokenCard({ token, solUsd }: { token: Token; solUsd: number | null }) {
  const mcapUsd = solUsd ? token.mcapSol * solUsd : null;
  return (
    <Link href={`/token/${token.mint}`} className="neon-card flex flex-col gap-3 rounded-2xl p-3">
      <div className="flex gap-3">
        <TokenImage token={token} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="truncate font-semibold">{token.name}</h3>
            <span className="shrink-0 text-2xs text-neutral-500">{timeAgo(token.createdAt)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-display text-sm tracking-wider text-emerald">${token.symbol}</span>
            {token.createdByMe && <span className="rounded bg-amber/20 px-1 text-2xs font-semibold text-amber">dev</span>}
          </div>
          <div className="mt-1 text-2xs text-neutral-500">by {short(token.creator)}</div>
          <div className="mt-1 grid grid-cols-3 gap-1 text-2xs text-neutral-400">
            <span>
              MC <b className="block text-xs text-foreground">{mcapUsd ? fmtUsd(mcapUsd) : `${fmtNum(token.mcapSol)} SOL`}</b>
            </span>
            <span>
              Vol 24h <b className="block text-xs text-foreground">{fmtCap(token.volume24hSol, solUsd)}</b>
            </span>
            <span>
              Holders <b className="block text-xs text-foreground">{token.holders ?? '—'}</b>
            </span>
          </div>
        </div>
      </div>
      {token.description && <p className="line-clamp-2 text-xs text-neutral-400">{token.description}</p>}
      <BondBar progress={token.progress} migrated={token.migrated} />
      {token.balance != null && (
        <div className="text-xs text-neutral-300">
          You hold <span className="font-semibold text-foreground">{fmtNum(token.balance)}</span> {token.symbol}
        </div>
      )}
    </Link>
  );
}

export function TokenGrid({
  tokens,
  solUsd,
  loading,
  empty,
}: {
  tokens: Token[] | undefined;
  solUsd: number | null;
  loading: boolean;
  empty: React.ReactNode;
}) {
  if (loading)
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-40 animate-pulse rounded-2xl bg-neutral-925" />
        ))}
      </div>
    );
  if (!tokens?.length) return <div className="rounded-2xl border border-dashed border-neutral-800 p-10 text-center text-neutral-400">{empty}</div>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {tokens.map((t) => (
        <TokenCard key={t.mint} token={t} solUsd={solUsd} />
      ))}
    </div>
  );
}
