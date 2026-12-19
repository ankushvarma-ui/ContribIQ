// Bounded GitHub sync: node scripts/sync.js [owner/repo ...]  (no arguments = the starting list below)
import { pool } from '../src/config/database.js';
import { GitHubRateLimitError, rateState } from '../src/integrations/github/client.js';
import { syncRepository, pruneExposures } from '../src/modules/repositories/sync.service.js';
import { config as ranking } from '../src/modules/recommendations/ranking.js';

// Public JavaScript / Node.js projects, large and small. Each is checked (public, not archived) before use.
const SEED = [
  'expressjs/express', 'fastify/fastify', 'koajs/koa', 'hapijs/hapi', 'nodejs/undici',
  'axios/axios', 'sindresorhus/got', 'node-fetch/node-fetch', 'chalk/chalk', 'tj/commander.js',
  'yargs/yargs', 'mochajs/mocha', 'vitest-dev/vitest', 'jestjs/jest', 'avajs/ava',
  'eslint/eslint', 'prettier/prettier', 'webpack/webpack', 'vitejs/vite', 'rollup/rollup',
  'babel/babel', 'brianc/node-postgres', 'knex/knex', 'sequelize/sequelize', 'Automattic/mongoose',
  'redis/node-redis', 'socketio/socket.io', 'websockets/ws', 'pinojs/pino', 'winstonjs/winston',
  'date-fns/date-fns', 'moment/luxon', 'lodash/lodash', 'colinhacks/zod', 'hapijs/joi',
  'nodemailer/nodemailer', 'jsdom/jsdom', 'cheeriojs/cheerio', 'markedjs/marked', 'markdown-it/markdown-it',
  'helmetjs/helmet', 'expressjs/multer', 'node-cron/node-cron', 'debug-js/debug', 'motdotla/dotenv',
];

const targets = process.argv.length > 2 ? process.argv.slice(2) : SEED;
try {
  for (const name of targets) {
    try {
      const r = await syncRepository(name);
      console.log(name, r.skipped ? 'skipped' : r.status, JSON.stringify(r.stats), `rate remaining=${rateState.remaining}`);
    } catch (err) {
      if (err instanceof GitHubRateLimitError) {
        console.error(`Rate limit reached; stopping. Resets at ${rateState.resetAt}. Run again later to continue.`);
        break;
      }
      console.error(name, 'failed:', err.code || err.status || '', err.message);
    }
  }
  console.log('removed old recommendation views:', await pruneExposures(ranking.congestion.windowDays));
} finally {
  await pool.end();
}
