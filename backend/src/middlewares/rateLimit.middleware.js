// Per-key request limits.
import { AppError } from '../utils/AppError.js';

// shortcut: counts live in this process's memory; use a shared store (e.g. Redis) before running several instances.
export function rateLimit({ windowMs = 60000, max = 60, key = (req) => req.ip } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const k = key(req);
    let entry = hits.get(k);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(k, entry);
      if (hits.size > 10000) for (const [old, v] of hits) if (v.reset <= now) hits.delete(old);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests');
    }
    next();
  };
}
