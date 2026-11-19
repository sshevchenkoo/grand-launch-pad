import { useUnifiedWalletContext, useWallet } from '@jup-ag/wallet-adapter';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useMemo } from 'react';
import { Button } from './ui/button';
import { APP_NAME, short, useLaunchpad } from '@/lib/client';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Tokens' },
  { href: '/create', label: 'Create' },
  { href: '/profile', label: 'Profile' },
];

export const Header = () => {
  const { setShowModal } = useUnifiedWalletContext();
  const { disconnect, publicKey } = useWallet();
  const address = useMemo(() => publicKey?.toBase58(), [publicKey]);
  const { pathname } = useRouter();
  const lp = useLaunchpad();
  // The Fees page is only useful to the platform wallet, so only it sees the link.
  const nav = address && lp.data?.feeClaimer === address ? [...NAV, { href: '/fees', label: 'Fees' }] : NAV;

  return (
    <header className="sticky top-0 z-30 w-full border-b border-neutral-850 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-2 px-4 md:h-16">
        <Link href="/" className="flex min-w-0 items-center gap-2">
          <span className="font-display text-xl md:text-2xl">
            <span className="neon-pink">{APP_NAME.split(' ')[0]}</span>{' '}
            <span className="neon-teal">{APP_NAME.split(' ').slice(1).join(' ')}</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                'rounded-full px-4 py-2 font-display text-sm tracking-wider text-neutral-300 transition-colors hover:text-foreground',
                pathname === n.href && 'bg-neutral-900 text-foreground'
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link href="/create" className="md:hidden">
            <Button size="sm" variant="secondary">
              <span className="iconify h-4 w-4 ph--plus-bold" />
              Create
            </Button>
          </Link>
          {address ? (
            <Button variant="secondary" size="sm" onClick={() => disconnect()} title="Disconnect">
              <span className="iconify h-4 w-4 ph--wallet-bold" />
              {short(address)}
            </Button>
          ) : (
            <Button size="sm" onClick={() => setShowModal(true)}>
              <span className="iconify h-4 w-4 ph--wallet-bold" />
              Connect
            </Button>
          )}
        </div>
      </div>
      {/* Mobile nav */}
      <nav className="flex justify-around border-t border-neutral-900 md:hidden">
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className={cn(
              'flex-1 py-2 text-center font-display text-xs tracking-wider text-neutral-400',
              pathname === n.href && 'text-primary'
            )}
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
};

export default Header;
