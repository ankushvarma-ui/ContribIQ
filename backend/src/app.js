import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import env from './config/env.js';
import db from './config/database.js';
import { loadSession, requireSameOrigin } from './middlewares/auth.middleware.js';
import rateLimit from './middlewares/rateLimit.middleware.js';
import errorHandler, { notFound } from './middlewares/error.middleware.js';
import authRoutes from './modules/auth/auth.routes.js';
import userRoutes from './modules/users/users.routes.js';
import skillRoutes from './modules/skills/skills.routes.js';
import repositoryRoutes from './modules/repositories/repositories.routes.js';
import issueRoutes from './modules/issues/issues.routes.js';
import recommendationRoutes from './modules/recommendations/recommendations.routes.js';
import bookmarkRoutes from './modules/bookmarks/bookmarks.routes.js';
import feedbackRoutes from './modules/feedback/feedback.routes.js';
import analysisRoutes from './modules/analysis/analysis.routes.js';
import { rateState } from './integrations/github/client.js';

const app = express();
app.disable('x-powered-by');
if (env.isProd) app.set('trust proxy', 1);

app.use(helmet());
// CORS: only the configured frontend origin, with credentials. No wildcard.
app.use((req, res, next) => {
  if (req.get('origin') === env.FRONTEND_ORIGIN) {
    res.set({ 'Access-Control-Allow-Origin': env.FRONTEND_ORIGIN, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' });
    if (req.method === 'OPTIONS') {
      res.set({ 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
      return res.status(204).end();
    }
  }
  next();
});
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());
app.use('/api', rateLimit({ max: 300 }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api/health/ready', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ready', database: 'ok', ai: env.aiEnabled ? 'configured' : 'disabled', githubRateRemaining: rateState.remaining });
  } catch {
    res.status(503).json({ status: 'not_ready', database: 'unavailable' });
  }
});

app.use('/api', requireSameOrigin, loadSession);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/skills', skillRoutes);
app.use('/api/repositories', repositoryRoutes);
app.use('/api/issues', issueRoutes);
app.use('/api/recommendations', recommendationRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/analysis', analysisRoutes);
app.get('/api/status', (req, res) => res.json({ aiEnabled: env.aiEnabled, authEnabled: env.authEnabled }));

app.use(notFound);
app.use(errorHandler);

export default app;
