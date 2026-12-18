import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1).default('postgres://localhost:5432/contribiq'),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),
  BACKEND_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  // Server-side token for public-data reads only (no scopes needed). Optional: unauthenticated = 60 req/h.
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24 * 7),
  AI_SERVICE_URL: z.string().url().optional(),
  AI_SERVICE_TOKEN: z.string().min(32).optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Print field names only; values may be secrets.
  console.error('Invalid environment configuration:', parsed.error.issues.map((i) => i.path.join('.')).join(', '));
  process.exit(1);
}

const env = parsed.data;
env.isProd = env.NODE_ENV === 'production';
env.authEnabled = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
env.aiEnabled = Boolean(env.AI_SERVICE_URL && env.AI_SERVICE_TOKEN);

export default env;
