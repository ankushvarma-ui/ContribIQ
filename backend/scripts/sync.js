// One-off bounded sync: node scripts/sync.js [owner/repo ...]  (defaults to the seed list)
import db from '../src/config/database.js';
import seed from '../src/config/seedRepositories.js';
import { syncRepository } from '../src/modules/repositories/sync.service.js';
import { GitHubRateLimitError, rateState } from '../src/integrations/github/client.js';

const targets = process.argv.slice(2).length ? process.argv.slice(2) : seed;
for (const name of targets) {
  try {
    const r = await syncRepository(name);
    console.log(name, r.skipped ? 'skipped' : r.status, JSON.stringify(r.stats), `rate remaining=${rateState.remaining}`);
  } catch (err) {
    if (err instanceof GitHubRateLimitError) {
      console.error(`Rate limit reached; stopping. Resets at ${rateState.resetAt}. Re-run later to continue.`);
      break;
    }
    console.error(name, 'failed:', err.code || err.status || '', err.message);
  }
}
await db.pool.end();
