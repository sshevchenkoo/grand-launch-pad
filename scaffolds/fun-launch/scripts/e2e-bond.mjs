// Devnet bonding test: create a token on the current POOL_CONFIG_KEY and buy until the curve fills.
// Meant for the low-threshold test curve. Usage: node scripts/e2e-bond.mjs [keypair.json] [solPerBuy]
import fs from 'node:fs';
import { Keypair, Transaction } from '@solana/web3.js';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const wallet = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(fs.readFileSync(process.argv[2] || '../../studio/keypair.json', 'utf8')))
);
const STEP = process.argv[3] || '1.5';
const W = wallet.publicKey.toBase58();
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
  return (await post('/api/send-transaction', { signedTransaction: tx.serialize().toString('base64') })).signature;
}
const state = async (M) => (await (await fetch(`${BASE}/api/token/${M}`)).json()).token;

// MINT=<address> continues an existing token instead of creating a new one.
let M = process.env.MINT;
if (!M) {
const mint = Keypair.generate();
M = mint.publicKey.toBase58();
const { poolTx } = await post('/api/upload', {
  tokenLogo: PNG, tokenName: 'Bond Test', tokenSymbol: 'BOND', description: 'devnet bonding test',
  website: '', twitter: '', telegram: '', mint: M, userWallet: W,
});
console.log('mint', M, '\ncreate', await send(poolTx, mint));
}

for (let i = 1; i <= 8; i++) {
  const t = await state(M);
  console.log(`#${i}`, { mcapSol: t.mcapSol.toFixed(2), progress: (t.progress * 100).toFixed(1) + '%', migrated: t.migrated });
  if (t.progress >= 1 || t.migrated) break;
  try {
    const buy = await post('/api/swap', { mint: M, wallet: W, side: 'buy', amount: STEP });
    console.log(`  buy ${STEP} SOL (filled ${buy.quote.spent}${buy.quote.partial ? ', partial' : ''})`, await send(buy.tx));
  } catch (e) {
    console.log('  buy failed:', e.message);
    break;
  }
}
console.log('final', await state(M));
