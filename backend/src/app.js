// Builds the Express app: middleware, routes, error handling. server.js starts it.
import express from 'express';
import config from './config/env.js';
import { query } from './config/database.js';
import { rateState } from './integrations/github/client.js';
import { securityHeaders, cors } from './middlewares/security.middleware.js';
import { parseCookies, loadSession, requireSameOrigin } from './middlewares/auth.middleware.js';
import { rateLimit } from './middlewares/rateLimit.middleware.js';
import { notFound, errorHandler } from './middlewares/error.middleware.js';
import authRoutes from './modules/auth/auth.routes.js';
import userRoutes from './modules/users/users.routes.js';
import skillRoutes from './modules/skills/skills.routes.js';
import repositoryRoutes from './modules/repositories/repositories.routes.js';
import issueRoutes from './modules/issues/issues.routes.js';
import recommendationRoutes from './modules/recommendations/recommendations.routes.js';
import bookmarkRoutes from './modules/bookmarks/bookmarks.routes.js';
import feedbackRoutes from './modules/feedback/feedback.routes.js';
import analysisRoutes from './modules/analysis/analysis.routes.js';

const app = express();
app.disable('x-powered-by');
if (config.isProd) app.set('trust proxy', 1); // behind one reverse proxy: use its client IP for rate limits

app.use(securityHeaders, cors);
app.use(express.json({ limit: '20kb' }));
app.use(parseCookies);
app.use('/api', rateLimit({ max: 300 }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api/health/ready', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ready', database: 'ok', ai: config.aiEnabled ? 'configured' : 'disabled', githubRateRemaining: rateState.remaining });
  } catch {
    res.status(503).json({ status: 'not_ready', database: 'unavailable' });
  }
});
app.get('/api/status', (req, res) => res.json({ aiEnabled: config.aiEnabled, authEnabled: config.authEnabled }));

app.use('/api', requireSameOrigin, loadSession);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api', skillRoutes, repositoryRoutes);
app.use('/api/issues', issueRoutes);
app.use('/api/recommendations', recommendationRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/analysis', analysisRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
