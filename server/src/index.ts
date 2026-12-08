import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { getDb, SERVER_ROOT } from './db/database.js';
import { markStaleRunningAuditsFailed } from './db/repository.js';
import { auditsRouter } from './routes/audits.js';
import { projectsRouter } from './routes/projects.js';
import { settingsRouter } from './routes/settings.js';
import { uploadsRouter } from './routes/uploads.js';

// Guard against Node 24 undici socket assertions or malformed target server responses crashing Express
process.on('uncaughtException', (err) => {
  console.error('[Web Auditor] Uncaught exception intercepted (server kept alive):', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Web Auditor] Unhandled rejection intercepted:', reason);
});

const app = express();
const PORT = Number(process.env.PORT || 4100);

// Initialize SQLite schema and recover any runs interrupted by a previous crash
getDb();
const recovered = markStaleRunningAuditsFailed();
if (recovered > 0) {
  console.log(`[Web Auditor API] Marked ${recovered} interrupted audit run(s) as failed.`);
}

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self';",
  );
  next();
});
app.use(cors());
app.use(express.json({ limit: '35mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'web-auditor', timestamp: new Date().toISOString() });
});

app.use('/api/projects', projectsRouter);
app.use('/api/audits', auditsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/uploads', uploadsRouter);

// Serve built client in production mode
const clientDist = path.resolve(SERVER_ROOT, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[Web Auditor API] Running on http://127.0.0.1:${PORT}`);
});
