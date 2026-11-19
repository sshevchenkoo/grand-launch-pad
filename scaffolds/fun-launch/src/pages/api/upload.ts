// Stores the token image + metadata JSON, then builds the unsigned createPool
// transaction for the creator's wallet to sign.
// Storage, in order: Cloudflare R2 when R2_* env vars are set; UPLOAD_DIR on disk
// (served at PUBLIC_BASE_URL/uploads by the reverse proxy); in dev, public/uploads.
import { NextApiRequest, NextApiResponse } from 'next';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PublicKey } from '@solana/web3.js';
import { promises as fs } from 'fs';
import path from 'path';
import BN from 'bn.js';
import { configKey, getClient, getConnection, getLaunchpadConfig } from '@/lib/server/dbc';
import { limit } from '@/lib/server/ratelimit';

export const config = { api: { bodyParser: { sizeLimit: '3mb' } } };

const {
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_ACCOUNT_ID,
  R2_BUCKET,
  R2_PUBLIC_URL, // e.g. https://pub-xxxx.r2.dev or your custom domain
  PUBLIC_BASE_URL, // used for disk uploads, e.g. http://localhost:3000
  UPLOAD_DIR, // absolute dir the reverse proxy serves at /uploads
} = process.env;

const useR2 = !!(R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_ACCOUNT_ID && R2_BUCKET && R2_PUBLIC_URL);
if (!useR2 && !UPLOAD_DIR && process.env.NODE_ENV === 'production') {
  // next start does not serve files added to public/ after the build.
  throw new Error('Set R2_* or UPLOAD_DIR + PUBLIC_BASE_URL in production');
}
const uploadRoot = UPLOAD_DIR || path.join(process.cwd(), 'public', 'uploads');


const r2 = useR2
  ? new S3Client({
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID!, secretAccessKey: R2_SECRET_ACCESS_KEY! },
      region: 'auto',
    })
  : null;

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

// The file must really be the type it claims (checked by magic bytes, not the data: URL).
function matchesType(buf: Buffer, ext: string) {
  const hex = buf.subarray(0, 12).toString('hex');
  if (ext === 'png') return hex.startsWith('89504e470d0a1a0a');
  if (ext === 'jpg') return hex.startsWith('ffd8ff');
  if (ext === 'gif') return hex.startsWith('474946383761') || hex.startsWith('474946383961');
  if (ext === 'webp') return hex.startsWith('52494646') && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

type UploadRequest = {
  tokenLogo: string;
  tokenName: string;
  tokenSymbol: string;
  description?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  mint: string;
  userWallet: string;
  devBuySol?: string; // optional first buy by the creator, in SOL
};

// Files are keyed by mint and never overwritten: otherwise anyone could post an
// existing token's mint and replace its image, name and links.
async function store(key: string, body: Buffer, contentType: string): Promise<string> {
  if (r2) {
    await r2.send(
      new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: body, ContentType: contentType, IfNoneMatch: '*' })
    );
    return `${R2_PUBLIC_URL!.replace(/\/$/, '')}/${key}`;
  }
  const file = path.join(uploadRoot, key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body, { flag: 'wx' }).catch((e) => {
    throw new Error(e?.code === 'EEXIST' ? 'This mint address is already used' : 'Failed to store file');
  });
  return `${(PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/uploads/${key}`;
}

const optionalUrl = (v?: string) => {
  if (!v) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (limit(req, res, 'upload', 10, 3_600_000)) return;

  try {
    const b = req.body as UploadRequest;
    const tokenName = String(b.tokenName ?? '').trim();
    const tokenSymbol = String(b.tokenSymbol ?? '').trim().toUpperCase();
    if (tokenName.length < 2 || tokenName.length > 32) throw new Error('Name must be 2-32 characters');
    if (!/^[A-Z0-9$]{1,10}$/.test(tokenSymbol)) throw new Error('Ticker must be 1-10 letters or digits');
    const mint = new PublicKey(b.mint);
    const userWallet = new PublicKey(b.userWallet);
    // A fresh mint only: refuse if the account already exists on chain (a live token or any other account).
    if (await getConnection().getAccountInfo(mint)) throw new Error('This mint address is already used');

    // Dev buy runs in the same tx as pool creation, so nobody can buy before the creator.
    let devBuy = new BN(0);
    if (b.devBuySol && Number(b.devBuySol) > 0) {
      if (!/^\d+(\.\d{1,9})?$/.test(b.devBuySol)) throw new Error('Invalid dev buy amount');
      const [i, f = ''] = b.devBuySol.split('.');
      devBuy = new BN(i + f.padEnd(9, '0'));
      // Cap at half the bonding threshold so a single buy can't bond the token at launch.
      const cap = (await getLaunchpadConfig()).migrationQuoteThreshold.divn(2);
      if (devBuy.gt(cap)) throw new Error(`Dev buy can be at most ${(Number(cap.toString()) / 1e9).toFixed(2)} SOL`);
    }

    const m = /^data:([a-z/+-]+);base64,(.+)$/i.exec(b.tokenLogo ?? '');
    const ext = m && ALLOWED_IMAGE_TYPES[m[1]!.toLowerCase()];
    if (!m || !ext) throw new Error('Logo must be PNG, JPG, GIF or WEBP');
    const image = Buffer.from(m[2]!, 'base64');
    if (image.length > MAX_IMAGE_BYTES) throw new Error('Logo must be 2MB or smaller');
    if (!matchesType(image, ext)) throw new Error('Logo file is not a valid image');

    const imageUrl = await store(`images/${mint.toBase58()}.${ext}`, image, m[1]!);
    const metadata = {
      name: tokenName,
      symbol: tokenSymbol,
      image: imageUrl,
      description: String(b.description ?? '').slice(0, 280),
      website: optionalUrl(b.website),
      twitter: optionalUrl(b.twitter),
      telegram: optionalUrl(b.telegram),
    };
    const metadataUrl = await store(
      `metadata/${mint.toBase58()}.json`,
      Buffer.from(JSON.stringify(metadata, null, 2)),
      'application/json'
    );

    const createPoolParam = {
      config: configKey(),
      baseMint: mint,
      name: tokenName,
      symbol: tokenSymbol,
      uri: metadataUrl,
      payer: userWallet,
      poolCreator: userWallet,
    };
    const poolTx = devBuy.isZero()
      ? await getClient().creator.createPool(createPoolParam)
      : await getClient().creator.createPoolWithFirstBuy({
          createPoolParam,
          // minimumAmountOut 1: the pool is created in this same tx, so the price can't move first.
          firstBuyParam: { buyer: userWallet, buyAmount: devBuy, minimumAmountOut: new BN(1), referralTokenAccount: null },
        });
    const { blockhash, lastValidBlockHeight } = await getConnection().getLatestBlockhash();
    poolTx.feePayer = userWallet;
    poolTx.recentBlockhash = blockhash;
    poolTx.lastValidBlockHeight = lastValidBlockHeight;

    res.status(200).json({
      success: true,
      poolTx: poolTx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64'),
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(400).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
}
