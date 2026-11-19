// Devnet smoke test: create a token, buy, then sell, through the app's own API.
// Usage: node scripts/e2e-devnet.mjs [path/to/keypair.json]   (dev server must run on :3000)
import fs from 'node:fs';
import { Keypair, Transaction } from '@solana/web3.js';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const kpPath = process.argv[2] || '../../studio/keypair.json';
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(kpPath, 'utf8'))));
const W = wallet.publicKey.toBase58();

// 1x1 pink PNG
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFgAJ/l2k3WQAAAABJRU5ErkJggg==';

async function post(path, body) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path}: ${j.error || r.status}`);
  return j;
}
async function send(b64, ...extra) {
  const tx = Transaction.from(Buffer.from(b64, 'base64'));
  tx.partialSign(wallet, ...extra);
  const { signature } = await post('/api/send-transaction', { signedTransaction: tx.serialize().toString('base64') });
  return signature;
}

const mint = Keypair.generate();
const M = mint.publicKey.toBase58();
console.log('wallet', W, '\nmint  ', M);

const { poolTx } = await post('/api/upload', {
  tokenLogo: PNG, tokenName: 'Smoke Test', tokenSymbol: 'SMOKE', description: 'devnet e2e',
  website: '', twitter: '', telegram: '', mint: M, userWallet: W,
});
console.log('create ', await send(poolTx, mint));

const show = async (label) => {
  const { token } = await (await fetch(`${BASE}/api/token/${M}`)).json();
  console.log(label, { mcapSol: token.mcapSol.toFixed(2), progress: (token.progress * 100).toFixed(2) + '%', migrated: token.migrated });
};
await show('after create');

const buy = await post('/api/swap', { mint: M, wallet: W, side: 'buy', amount: '0.5' });
console.log('buy 0.5 SOL → ≈', buy.quote.outAmount, 'tokens;', await send(buy.tx));
await show('after buy   ');

const { tokens } = await (await fetch(`${BASE}/api/holdings?wallet=${W}`)).json();
const bal = tokens.find((t) => t.mint === M)?.balance ?? 0;
console.log('holding', bal);

const sell = await post('/api/swap', { mint: M, wallet: W, side: 'sell', amount: String(Math.floor(bal / 2)) });
console.log('sell half → ≈', sell.quote.outAmount, 'SOL;', await send(sell.tx));
await show('after sell  ');

const created = await (await fetch(`${BASE}/api/tokens?creator=${W}`)).json();
console.log('profile/created count:', created.tokens.length);
