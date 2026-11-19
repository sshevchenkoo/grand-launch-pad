// Per-IP sliding-window rate limits, in memory. Enough for one server behind Caddy;
// move to Redis or edge limits if the app ever runs on more than one instance.
import type { NextApiRequest, NextApiResponse } from 'next';

const buckets = new Map<string, number[]>();

export function clientIp(req: NextApiRequest): string {
  // Caddy replaces X-Forwarded-For for untrusted clients, so the last entry is the real client.
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  return xff || req.socket.remoteAddress || 'unknown';
}

/** Returns true (and sends 429) when `ip` made more than `max` calls to `name` within `windowMs`. */
export function limit(req: NextApiRequest, res: NextApiResponse, name: string, max: number, windowMs: number): boolean {
  const key = `${name}:${clientIp(req)}`;
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
    res.status(429).json({ error: 'Too many requests, slow down a bit' });
    return true;
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 50_000) buckets.clear();
  return false;
}
