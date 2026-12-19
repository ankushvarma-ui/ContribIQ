// Reads and checks environment variables once at startup.
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgres://localhost:5432/contribiq"),
  FRONTEND_ORIGIN: z.string().url().default("http://localhost:5173"),
  BACKEND_PUBLIC_URL: z.string().url().default("http://localhost:4000"),
  GITHUB_TOKEN: z.string().optional(), // read-only token for public data; optional
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce
    .number()
    .int()
    .positive()
    .default(24 * 7),
  AI_SERVICE_URL: z.string().url().optional(),
  AI_SERVICE_TOKEN: z.string().min(32).optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
});

/** Parse settings. Empty values (KEY= in .env) count as "not set". Returns { config } or { errors }. */
export function parseConfig(source) {
  const filled = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== ""),
  );
  const result = schema.safeParse(filled);
  if (!result.success)
    return { errors: result.error.issues.map((i) => i.path.join(".")) };
  const config = result.data;
  config.isProd = config.NODE_ENV === "production";
  config.authEnabled = Boolean(
    config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET,
  );
  config.aiEnabled = Boolean(config.AI_SERVICE_URL && config.AI_SERVICE_TOKEN);
  return { config };
}

const { config, errors } = parseConfig(process.env);
if (errors) {
  // Names only: the values may be secrets.
  console.error("Invalid environment settings:", errors.join(", "));
  process.exit(1);
}

export default config;
