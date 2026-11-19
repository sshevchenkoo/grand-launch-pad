import '@/styles/globals.css';
import { Adapter, UnifiedWalletProvider } from '@jup-ag/wallet-adapter';
import type { AppProps } from 'next/app';
import Head from 'next/head';
import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';
import { PhantomWalletAdapter, SolflareWalletAdapter } from '@solana/wallet-adapter-wallets';
import { useMemo } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useWindowWidthListener } from '@/lib/device';
import { APP_NAME, NETWORK } from '@/lib/client';

function AppProviders({ Component, pageProps }: AppProps) {
  const wallets: Adapter[] = useMemo(
    () =>
      [new PhantomWalletAdapter(), new SolflareWalletAdapter()].filter(
        (item) => item && item.name && item.icon
      ) as Adapter[],
    []
  );
  const queryClient = useMemo(() => new QueryClient(), []);
  useWindowWidthListener();

  return (
    <QueryClientProvider client={queryClient}>
      <UnifiedWalletProvider
        wallets={wallets}
        config={{
          env: NETWORK,
          autoConnect: true,
          metadata: {
            name: APP_NAME,
            description: `${APP_NAME} memecoin launchpad`,
            url: typeof window !== 'undefined' ? window.location.origin : '',
            iconUrls: ['/favicon.ico'],
          },
          theme: 'dark',
          lang: 'en',
        }}
      >
        <Head>
          <title>{APP_NAME}</title>
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </Head>
        <Toaster theme="dark" richColors closeButton />
        <Component {...pageProps} />
      </UnifiedWalletProvider>
    </QueryClientProvider>
  );
}

export default function App(props: AppProps) {
  return (
    <ThemeProvider attribute="class" forcedTheme="dark" defaultTheme="dark" disableTransitionOnChange>
      <AppProviders {...props} />
    </ThemeProvider>
  );
}
