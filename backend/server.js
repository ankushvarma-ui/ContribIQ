import env from './src/config/env.js';
import app from './src/app.js';
import db from './src/config/database.js';

const server = app.listen(env.PORT, () => console.log(`ContribIQ API listening on :${env.PORT} (${env.NODE_ENV})`));

const shutdown = () => server.close(() => db.pool.end().finally(() => process.exit(0)));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
