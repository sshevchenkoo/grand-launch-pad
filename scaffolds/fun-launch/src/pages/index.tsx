import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Page from '@/components/ui/Page/Page';
import { Button } from '@/components/ui/button';
import { Skyline } from '@/components/neon/Skyline';
import { TokenGrid } from '@/components/neon/TokenCard';
import { APP_NAME, Token, fmtCap, getJson, useLaunchpad } from '@/lib/client';
import { cn } from '@/lib/utils';

const SORTS = [
  { id: 'new', label: 'New' },
  { id: 'mcap', label: 'Top MC' },
  { id: 'bonding', label: 'About to bond' },
  { id: 'bonded', label: 'Bonded' },
] as const;
type Sort = (typeof SORTS)[number]['id'];

export default function Index() {
  const [sort, setSort] = useState<Sort>('new');
  const [q, setQ] = useState('');
  const lp = useLaunchpad();
  const { data, isLoading, error } = useQuery({
    queryKey: ['tokens'],
    queryFn: () => getJson<{ tokens: Token[]; solUsd: number | null }>('/api/tokens'),
    refetchInterval: 10_000,
  });

  const tokens = useMemo(() => {
    let list = data?.tokens ?? [];
    const term = q.trim().toLowerCase();
    if (term)
      list = list.filter(
        (t) => t.name.toLowerCase().includes(term) || t.symbol.toLowerCase().includes(term) || t.mint === q.trim()
      );
    if (sort === 'mcap') list = [...list].sort((a, b) => b.mcapSol - a.mcapSol);
    if (sort === 'bonding') list = list.filter((t) => !t.migrated).sort((a, b) => b.progress - a.progress);
    if (sort === 'bonded') list = list.filter((t) => t.migrated);
    return list;
  }, [data, q, sort]);

  return (
    <Page>
      <section className="sunset-sky relative mb-6 overflow-hidden rounded-3xl">
        <div className="relative z-10 flex flex-col items-start gap-4 px-6 pt-8 pb-28 md:px-10 md:pt-12 md:pb-40">
          <h1 className="font-display text-5xl leading-none md:text-7xl">
            <span className="sunset-text">{APP_NAME}</span>
          </h1>
          <p className="max-w-md text-sm text-neutral-100 md:text-base">
            Launch a memecoin in one click. It trades on a bonding curve and bonds to a Meteora pool at{' '}
            <b>{fmtCap(lp.data?.bondMcapSol, lp.data?.solUsd)}</b> market cap. LP is locked forever.
          </p>
          <Link href="/create">
            <Button size="lg">
              <span className="iconify h-5 w-5 ph--rocket-launch-bold" />
              Create token
            </Button>
          </Link>
        </div>
        <Skyline className="absolute inset-x-0 bottom-0 h-40 w-full md:h-56" />
      </section>

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-1 overflow-x-auto">
          {SORTS.map((s) => (
            <button
              key={s.id}
              onClick={() => setSort(s.id)}
              className={cn(
                'shrink-0 rounded-full px-4 py-2 font-display text-sm tracking-wider transition-colors',
                sort === s.id ? 'bg-primary text-primary-950' : 'bg-neutral-925 text-neutral-300 hover:text-foreground'
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, ticker or address"
          className="w-full rounded-full border border-neutral-800 bg-neutral-950 px-4 py-2 text-sm placeholder:text-neutral-500 focus:border-primary/60 focus:outline-none md:w-80"
        />
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose/40 bg-rose/10 p-6 text-sm text-rose">{(error as Error).message}</div>
      ) : (
        <TokenGrid
          tokens={tokens}
          solUsd={data?.solUsd ?? null}
          loading={isLoading}
          empty={
            <>
              No tokens yet.{' '}
              <Link href="/create" className="text-primary underline">
                Launch the first one
              </Link>
            </>
          }
        />
      )}
    </Page>
  );
}
