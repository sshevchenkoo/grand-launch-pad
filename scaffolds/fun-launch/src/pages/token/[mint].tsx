import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUnifiedWalletContext, useWallet } from '@jup-ag/wallet-adapter';
import { toast } from 'sonner';
import Page from '@/components/ui/Page/Page';
import { Button } from '@/components/ui/button';
import { BondBar, TokenImage } from '@/components/neon/TokenCard';
import { PriceChart } from '@/components/neon/PriceChart';
import { Activity, NETWORK, TOTAL_SUPPLY, Token, explorerUrl, fmtCap, fmtNum, fmtPrice, getJson, postJson, short, signAndSend, timeAgo, useLaunchpad } from '@/lib/client';
import { cn } from '@/lib/utils';

const BUY_PRESETS = ['0.1', '0.5', '1', '2'];
const SELL_PRESETS = [25, 50, 75, 100];

export default function TokenPage() {
  const { query } = useRouter();
  const mint = typeof query.mint === 'string' ? query.mint : undefined;
  const qc = useQueryClient();
  const { publicKey, signTransaction } = useWallet();
  const { setShowModal } = useUnifiedWalletContext();
  const lp = useLaunchpad();

  const { data, error, isLoading } = useQuery({
    queryKey: ['token', mint],
    queryFn: () => getJson<{ token: Token; solUsd: number | null }>(`/api/token/${mint}`),
    enabled: !!mint,
    refetchInterval: 8_000,
  });
  const holding = useQuery({
    queryKey: ['holdings', publicKey?.toBase58()],
    queryFn: () => getJson<{ tokens: Token[] }>(`/api/holdings?wallet=${publicKey!.toBase58()}`),
    enabled: !!publicKey,
    refetchInterval: 15_000,
  });
  const [tf, setTf] = useState(60);
  const [tab, setTab] = useState<'trades' | 'holders'>('trades');
  const activity = useQuery({
    queryKey: ['activity', mint, tf],
    queryFn: () => getJson<Activity>(`/api/activity?mint=${mint}&tf=${tf}`),
    enabled: !!mint,
    refetchInterval: 5_000,
  });
  const balance = holding.data?.tokens.find((t) => t.mint === mint)?.balance ?? 0;

  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<{ outAmount: number; minimumOut: number; spent: number; partial: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setQuote(null);
    if (!mint || !amount || Number(amount) <= 0) return undefined;
    const t = setTimeout(() => {
      postJson<{ quote: typeof quote }>('/api/swap', { mint, side, amount, quoteOnly: true })
        .then((r) => setQuote(r.quote))
        .catch(() => setQuote(null));
    }, 350);
    return () => clearTimeout(t);
  }, [mint, side, amount]);

  async function trade() {
    if (!publicKey || !signTransaction) {
      setShowModal(true);
      return;
    }
    setBusy(true);
    try {
      const { tx } = await postJson<{ tx: string }>('/api/swap', { mint, side, amount, wallet: publicKey.toBase58() });
      const sig = await signAndSend(tx, signTransaction);
      toast.success(side === 'buy' ? 'Bought' : 'Sold', {
        action: { label: 'View', onClick: () => window.open(explorerUrl('tx', sig), '_blank', 'noopener') },
      });
      setAmount('');
      qc.invalidateQueries({ queryKey: ['token', mint] });
      qc.invalidateQueries({ queryKey: ['holdings'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Trade failed');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Page><div className="rounded-2xl border border-rose/40 bg-rose/10 p-6 text-rose">{(error as Error).message}</div></Page>;
  if (isLoading || !data) return <Page><div className="h-64 animate-pulse rounded-2xl bg-neutral-925" /></Page>;

  const t = data.token;
  const solUsd = data.solUsd;
  const dexUrl = `https://jup.ag/swap/SOL-${t.mint}`;

  return (
    <Page>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section className="space-y-5">
          <div className="flex gap-4">
            <TokenImage token={t} size="lg" />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold md:text-3xl">{t.name}</h1>
              <div className="font-display text-lg tracking-wider text-emerald">${t.symbol}</div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-400">
                <span>created {timeAgo(t.createdAt)} ago</span>
                <a className="hover:text-foreground" href={explorerUrl('account', t.creator)} target="_blank" rel="noreferrer">by {short(t.creator)}</a>
                <button className="hover:text-foreground" onClick={() => { navigator.clipboard.writeText(t.mint); toast.success('Address copied'); }}>
                  CA {short(t.mint)} <span className="iconify h-3 w-3 ph--copy-bold" />
                </button>
              </div>
              <div className="mt-2 flex gap-3 text-sm">
                {t.twitter && <a href={t.twitter} target="_blank" rel="noreferrer nofollow" className="text-neutral-300 hover:text-primary">X</a>}
                {t.telegram && <a href={t.telegram} target="_blank" rel="noreferrer nofollow" className="text-neutral-300 hover:text-primary">Telegram</a>}
                {t.website && <a href={t.website} target="_blank" rel="noreferrer nofollow" className="text-neutral-300 hover:text-primary">Website</a>}
              </div>
            </div>
          </div>

          {t.description && <p className="text-sm text-neutral-300">{t.description}</p>}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Market cap" value={fmtCap(t.mcapSol, solUsd)} />
            <Stat label="Volume 24h" value={fmtCap(t.volume24hSol, solUsd)} />
            <Stat label="Holders" value={String(activity.data?.holders.count ?? t.holders ?? '—')} />
            <Stat label="Price" value={solUsd ? fmtPrice(t.priceSol * solUsd) : fmtPrice(t.priceSol, 'SOL')} />
            <Stat label="Bonds at" value={fmtCap(lp.data?.bondMcapSol, solUsd)} />
          </div>

          <div className="rounded-2xl border border-neutral-850 bg-neutral-950 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-2xs uppercase tracking-wider text-neutral-500">Market cap</span>
              <div className="flex gap-1">
                {[
                  [60, '1m'],
                  [300, '5m'],
                  [900, '15m'],
                  [3600, '1h'],
                ].map(([s, l]) => (
                  <button
                    key={s}
                    onClick={() => setTf(s as number)}
                    className={cn('rounded-md px-2 py-1 text-xs', tf === s ? 'bg-primary text-primary-950' : 'text-neutral-400 hover:text-foreground')}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <PriceChart key={tf} candles={activity.data?.candles ?? []} solUsd={solUsd} />
          </div>

          <div className="rounded-2xl border border-neutral-850 bg-neutral-950 p-4">
            <BondBar progress={t.progress} migrated={t.migrated} />
            <p className="mt-2 text-xs text-neutral-400">
              {t.migrated
                ? 'This token bonded. Liquidity moved to a Meteora pool and is locked forever.'
                : `When the curve fills, liquidity moves to a Meteora pool automatically and is locked forever.`}
            </p>
          </div>

          <div className="rounded-2xl border border-neutral-850 bg-neutral-950">
            <div className="flex gap-1 border-b border-neutral-850 p-2">
              {(['trades', 'holders'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={cn('rounded-full px-4 py-1.5 font-display text-sm tracking-wider', tab === k ? 'bg-neutral-850 text-foreground' : 'text-neutral-400')}
                >
                  {k === 'trades' ? `Trades${t.trades ? ` (${t.trades})` : ''}` : `Holders${activity.data?.holders.count != null ? ` (${activity.data.holders.count})` : ''}`}
                </button>
              ))}
            </div>
            {tab === 'trades' ? (
              <Trades activity={activity.data} symbol={t.symbol} creator={t.creator} solUsd={solUsd} />
            ) : (
              <Holders activity={activity.data} creator={t.creator} />
            )}
          </div>

          <div className="text-xs text-neutral-500">
            <a className="underline hover:text-foreground" href={explorerUrl('token', t.mint)} target="_blank" rel="noreferrer">
              View on Solscan
            </a>
          </div>
        </section>

        <aside className="h-fit rounded-2xl border border-neutral-850 bg-neutral-950 p-4 lg:sticky lg:top-24">
          {t.migrated ? (
            <div className="space-y-3 text-center">
              <p className="text-sm text-neutral-300">Bonded. Trade it on the open market.</p>
              {NETWORK === 'mainnet-beta' && (
                <a href={dexUrl} target="_blank" rel="noreferrer">
                  <Button className="w-full">Trade on Jupiter</Button>
                </a>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1 rounded-full bg-neutral-925 p-1">
                {(['buy', 'sell'] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => { setSide(s); setAmount(''); }}
                    className={cn(
                      'rounded-full py-2 font-display tracking-wider',
                      side === s ? (s === 'buy' ? 'bg-emerald text-neutral-950' : 'bg-rose text-neutral-950') : 'text-neutral-400'
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs text-neutral-400">
                  <span>{side === 'buy' ? 'Amount (SOL)' : `Amount (${t.symbol})`}</span>
                  {publicKey && side === 'sell' && <span>Balance {fmtNum(balance)}</span>}
                </div>
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))}
                  placeholder="0.0"
                  className="w-full rounded-xl border border-neutral-800 bg-background px-3 py-3 text-lg focus:border-primary/60 focus:outline-none"
                />
                <div className="mt-2 flex gap-1">
                  {side === 'buy'
                    ? BUY_PRESETS.map((p) => (
                        <button key={p} onClick={() => setAmount(p)} className="flex-1 rounded-lg bg-neutral-900 py-1.5 text-xs text-neutral-300 hover:bg-neutral-850">
                          {p} SOL
                        </button>
                      ))
                    : SELL_PRESETS.map((p) => (
                        <button
                          key={p}
                          disabled={!balance}
                          onClick={() => setAmount(String(Math.floor(((balance * p) / 100) * 1e6) / 1e6))}
                          className="flex-1 rounded-lg bg-neutral-900 py-1.5 text-xs text-neutral-300 hover:bg-neutral-850 disabled:opacity-40"
                        >
                          {p}%
                        </button>
                      ))}
                </div>
              </div>
              <div className="min-h-10 text-xs text-neutral-400">
                {quote && (
                  <>
                    You get ≈ <span className="font-semibold text-foreground">{fmtNum(quote.outAmount, 4)} {side === 'buy' ? t.symbol : 'SOL'}</span>
                    <br />
                    Minimum after 3% slippage: {fmtNum(quote.minimumOut, 4)}
                    {quote.partial && (
                      <>
                        <br />
                        <span className="text-amber">
                          Only {fmtNum(quote.spent, 4)} SOL fits before the curve bonds. The rest stays in your wallet.
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
              <Button
                size="lg"
                className={cn('w-full', side === 'sell' && 'bg-rose hover:bg-rose/80')}
                disabled={busy || (!!publicKey && !(Number(amount) > 0))}
                onClick={trade}
              >
                {busy ? 'Confirm in wallet…' : !publicKey ? 'Connect wallet' : side === 'buy' ? `Buy $${t.symbol}` : `Sell $${t.symbol}`}
              </Button>
            </div>
          )}
        </aside>
      </div>
    </Page>
  );
}

function Trades({ activity, symbol, creator, solUsd }: { activity?: Activity; symbol: string; creator: string; solUsd: number | null }) {
  if (!activity) return <div className="h-40 animate-pulse" />;
  if (!activity.trades.length) return <p className="p-6 text-center text-sm text-neutral-500">No trades yet</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-2xs uppercase tracking-wider text-neutral-500">
          <tr className="text-left">
            <th className="px-3 py-2 font-normal">Account</th>
            <th className="px-3 py-2 font-normal">Type</th>
            <th className="px-3 py-2 text-right font-normal">SOL</th>
            <th className="px-3 py-2 text-right font-normal">{symbol}</th>
            <th className="px-3 py-2 text-right font-normal">Time</th>
            <th className="px-3 py-2 text-right font-normal">Tx</th>
          </tr>
        </thead>
        <tbody>
          {activity.trades.map((tr) => (
            <tr key={tr.sig} className="border-t border-neutral-900">
              <td className="px-3 py-2">
                <a href={explorerUrl('account', tr.trader)} target="_blank" rel="noreferrer" className="hover:text-primary">
                  {short(tr.trader)}
                </a>
                {tr.trader === creator && <span className="ml-1 rounded bg-amber/20 px-1 text-2xs text-amber">dev</span>}
              </td>
              <td className={cn('px-3 py-2 font-semibold', tr.side === 'buy' ? 'text-emerald' : 'text-rose')}>{tr.side}</td>
              <td className="px-3 py-2 text-right" title={solUsd ? fmtCap(tr.sol, solUsd) : undefined}>{fmtNum(tr.sol, 4)}</td>
              <td className="px-3 py-2 text-right">{fmtNum(tr.tokens)}</td>
              <td className="px-3 py-2 text-right text-neutral-400">{timeAgo(tr.ts)}</td>
              <td className="px-3 py-2 text-right">
                <a href={explorerUrl('tx', tr.sig)} target="_blank" rel="noreferrer" className="text-neutral-400 hover:text-primary">
                  {tr.sig.slice(0, 6)}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Holders({ activity, creator }: { activity?: Activity; creator: string }) {
  if (!activity) return <div className="h-40 animate-pulse" />;
  // Always list the creator so buyers can see how much the dev holds (0% if they sold or never bought).
  const top = activity.holders.top.some((h) => h.owner === creator)
    ? activity.holders.top
    : [...activity.holders.top, { owner: creator, amount: 0, label: 'dev' as const }];
  return (
    <ol className="divide-y divide-neutral-900 text-xs">
      {top.map((h, i) => {
        const pct = (h.amount / TOTAL_SUPPLY) * 100;
        return (
          <li key={h.owner} className="flex items-center gap-3 px-3 py-2">
            <span className="w-5 text-neutral-500">{i + 1}.</span>
            <a href={explorerUrl('account', h.owner)} target="_blank" rel="noreferrer" className="hover:text-primary">
              {h.label === 'curve' ? 'Bonding curve' : h.label === 'pool' ? 'Liquidity pool' : short(h.owner)}
            </a>
            {(h.label === 'dev' || h.owner === creator) && !h.label?.match(/curve|pool/) && (
              <span className="rounded bg-amber/20 px-1 text-2xs text-amber">dev</span>
            )}
            <span className="ml-auto font-semibold">{h.amount === 0 ? '0' : pct < 0.01 ? '<0.01' : pct.toFixed(2)}%</span>
          </li>
        );
      })}
    </ol>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-neutral-850 bg-neutral-950 p-3">
      <div className="text-2xs uppercase tracking-wider text-neutral-500">{label}</div>
      <div className="mt-0.5 font-semibold">{value}</div>
    </div>
  );
}
