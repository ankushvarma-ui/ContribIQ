// Security headers and CORS for the JSON API.
import config from '../config/env.js';

/** The API only returns JSON, so the strictest headers apply. */
export function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  if (config.isProd) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/** Only our own frontend may call the API from a browser, with cookies. */
export function cors(req, res, next) {
  if (req.get('origin') === config.FRONTEND_ORIGIN) {
    res.set({ 'Access-Control-Allow-Origin': config.FRONTEND_ORIGIN, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' });
    if (req.method === 'OPTIONS') {
      res.set({ 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
      return res.status(204).end();
    }
  }
  next();
}
