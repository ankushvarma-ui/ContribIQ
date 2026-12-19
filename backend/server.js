import config from './src/config/env.js';
import app from './src/app.js';
import { pool } from './src/config/database.js';

const server = app.listen(config.PORT, () => console.log(`ContribIQ API listening on :${config.PORT} (${config.NODE_ENV})`));

const shutdown = () => server.close(() => pool.end().finally(() => process.exit(0)));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
