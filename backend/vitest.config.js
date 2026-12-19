import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      // Real-database tests use TEST_DATABASE_URL (a database whose name ends in _test); the other tests fake the database.
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://test:test@127.0.0.1:1/none',
      FRONTEND_ORIGIN: 'http://localhost:5173',
      GITHUB_CLIENT_ID: 'test-client',
      GITHUB_CLIENT_SECRET: 'test-secret',
      AI_SERVICE_URL: 'http://127.0.0.1:8001',
      AI_SERVICE_TOKEN: 'x'.repeat(40),
    },
  },
});
