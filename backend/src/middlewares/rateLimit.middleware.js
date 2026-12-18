import AppError from '../utils/AppError.js';

// shortcut: in-memory fixed window per process; move to a shared store if running multiple instances.
export default function rateLimit({ windowMs = 60000, max = 60, key = (req) => req.ip } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const k = key(req);
    let entry = hits.get(k);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(k, entry);
      if (hits.size > 10000) for (const [hk, v] of hits) if (v.reset <= now) hits.delete(hk);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many requests'));
    }
    next();
  };
}
