import { useState } from 'react';
import { useRouter } from 'next/router';
import { Keypair } from '@solana/web3.js';
import { useUnifiedWalletContext, useWallet } from '@jup-ag/wallet-adapter';
import { toast } from 'sonner';
import Page from '@/components/ui/Page/Page';
import { Button } from '@/components/ui/button';
import { fmtCap, postJson, signAndSend, useLaunchpad } from '@/lib/client';

const input =
  'w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5 text-sm placeholder:text-neutral-500 focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary/40';
const label = 'mb-1.5 block text-xs font-semibold uppercase tracking-wider text-neutral-400';

export default function Create() {
  const router = useRouter();
  const { publicKey, signTransaction } = useWallet();
  const { setShowModal } = useUnifiedWalletContext();
  const [busy, setBusy] = useState(false);
  const lp = useLaunchpad();
  const [logo, setLogo] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', symbol: '', description: '', website: '', twitter: '', telegram: '', devBuy: '' });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const onLogo = (f: File | undefined) => {
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(f.type)) {
      toast.error('PNG, JPG, GIF or WEBP only');
      return;
    }
    if (f.size > 2 * 1024 * 1024) {
      toast.error('Max 2MB');
      return;
    }
    setLogo(f);
    setPreview(URL.createObjectURL(f));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey || !signTransaction) {
      setShowModal(true);
      return;
    }
    if (!logo) {
      toast.error('Add a token image');
      return;
    }
    setBusy(true);
    try {
      const tokenLogo = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(logo);
      });
      const mint = Keypair.generate();
      const { poolTx } = await postJson<{ poolTx: string }>('/api/upload', {
        tokenLogo,
        tokenName: form.name,
        tokenSymbol: form.symbol,
        description: form.description,
        website: form.website,
        twitter: form.twitter,
        telegram: form.telegram,
        devBuySol: form.devBuy || undefined,
        mint: mint.publicKey.toBase58(),
        userWallet: publicKey.toBase58(),
      });
      await signAndSend(poolTx, signTransaction, (tx) => tx.partialSign(mint));
      toast.success(`$${form.symbol.toUpperCase()} is live`);
      router.push(`/token/${mint.publicKey.toBase58()}`);
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : 'Failed to create token');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page containerClassName="max-w-2xl">
      <h1 className="font-display mb-1 text-4xl md:text-5xl">
        <span className="sunset-text">Create token</span>
      </h1>
      <p className="mb-6 text-sm text-neutral-400">
        Starts at {fmtCap(lp.data?.startMcapSol, lp.data?.solUsd)} market cap, bonds to Meteora at{' '}
        {fmtCap(lp.data?.bondMcapSol, lp.data?.solUsd)}. Fixed supply of 1B, metadata can't be
        changed, LP locked forever after bonding.
      </p>

      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-neutral-850 bg-neutral-950 p-5 md:p-6">
        <div className="flex flex-col gap-5 sm:flex-row">
          <label className="flex h-32 w-32 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-neutral-750 hover:border-primary/60">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-1 text-xs text-neutral-500">
                <span className="iconify h-7 w-7 ph--image-bold" />
                Image
              </span>
            )}
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => onLogo(e.target.files?.[0])} />
          </label>
          <div className="flex-1 space-y-4">
            <div>
              <label className={label} htmlFor="name">Name</label>
              <input id="name" className={input} value={form.name} onChange={set('name')} placeholder="Neon Flamingo" required minLength={2} maxLength={32} />
            </div>
            <div>
              <label className={label} htmlFor="symbol">Ticker</label>
              <input id="symbol" className={input} value={form.symbol} onChange={set('symbol')} placeholder="FLMNGO" required maxLength={10} pattern="[A-Za-z0-9$]{1,10}" />
            </div>
          </div>
        </div>

        <div>
          <label className={label} htmlFor="description">Description</label>
          <textarea id="description" rows={3} className={input} value={form.description} onChange={set('description')} maxLength={280} placeholder="What is this coin about?" />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={label} htmlFor="twitter">X / Twitter</label>
            <input id="twitter" type="url" className={input} value={form.twitter} onChange={set('twitter')} placeholder="https://x.com/…" />
          </div>
          <div>
            <label className={label} htmlFor="telegram">Telegram</label>
            <input id="telegram" type="url" className={input} value={form.telegram} onChange={set('telegram')} placeholder="https://t.me/…" />
          </div>
          <div>
            <label className={label} htmlFor="website">Website</label>
            <input id="website" type="url" className={input} value={form.website} onChange={set('website')} placeholder="https://…" />
          </div>
        </div>

        <div>
          <label className={label} htmlFor="devBuy">
            Dev buy <span className="normal-case tracking-normal text-neutral-500">(optional)</span>
          </label>
          <div className="relative">
            <input
              id="devBuy"
              inputMode="decimal"
              className={input + ' pr-14'}
              value={form.devBuy}
              onChange={(e) => setForm((f) => ({ ...f, devBuy: e.target.value.replace(',', '.').replace(/[^0-9.]/g, '') }))}
              placeholder="0"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-neutral-500">SOL</span>
          </div>
          <p className="mt-1.5 text-2xs text-neutral-500">
            Buy your own token at launch, in the same transaction, so nobody gets in before you. You show up as{' '}
            <b className="text-amber">dev</b> in holders.
          </p>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? (
            <>
              <span className="iconify h-5 w-5 animate-spin ph--spinner-bold" /> Launching…
            </>
          ) : publicKey ? (
            <>
              <span className="iconify h-5 w-5 ph--rocket-launch-bold" /> Launch token
            </>
          ) : (
            'Connect wallet to launch'
          )}
        </Button>
        <p className="text-center text-2xs text-neutral-500">
          You sign the transaction in your own wallet. You pay only the Solana network and account rent fees.
        </p>
      </form>
    </Page>
  );
}
