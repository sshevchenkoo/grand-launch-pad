// Deletes uploaded image + metadata for launches that were never signed (no pool on chain).
// Only touches files older than 1 hour, so in-flight launches are safe.
// Usage: UPLOAD_DIR=/var/lib/neon-keys/uploads BASE_URL=http://127.0.0.1:3000 node scripts/cleanup-uploads.mjs
import { promises as fs } from 'node:fs';
import path from 'node:path';

const DIR = process.env.UPLOAD_DIR;
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
if (!DIR) throw new Error('UPLOAD_DIR is required');

const metaDir = path.join(DIR, 'metadata');
const imgDir = path.join(DIR, 'images');
const files = await fs.readdir(metaDir).catch(() => []);
let removed = 0;

for (const f of files) {
  if (!f.endsWith('.json')) continue;
  const mint = f.slice(0, -5);
  const st = await fs.stat(path.join(metaDir, f));
  if (Date.now() - st.mtimeMs < 3_600_000) continue;

  const r = await fetch(`${BASE}/api/token/${mint}`);
  if (r.status !== 404) continue; // exists, or API error: keep it

  await fs.rm(path.join(metaDir, f), { force: true });
  for (const img of (await fs.readdir(imgDir).catch(() => [])).filter((n) => n.startsWith(mint + '.'))) {
    await fs.rm(path.join(imgDir, img), { force: true });
  }
  removed++;
}
console.log(`cleanup: checked ${files.length}, removed ${removed}`);
