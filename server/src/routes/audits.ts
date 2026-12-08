import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { SCORING_RUBRICS, type AuditRequestConfig } from '../../../shared/types.js';
import { SCREENSHOTS_DIR } from '../db/database.js';
import {
  createAuditRun,
  deleteAuditRun,
  getAuditRun,
  getProject,
} from '../db/repository.js';
import { generateStandaloneHtmlReport } from '../engine/htmlExporter.js';
import { startAuditPipeline } from '../engine/orchestrator.js';
import { progressBus } from '../engine/progressBus.js';

export const auditsRouter = Router();

function validateHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

auditsRouter.post('/', (req, res) => {
  const body = (req.body ?? {}) as Partial<AuditRequestConfig>;
  if (!body.projectId) {
    res.status(400).json({ error: 'projectId wajib diisi.' });
    return;
  }

  const project = getProject(body.projectId);
  if (!project) {
    res.status(404).json({ error: 'Proyek tidak ditemukan.' });
    return;
  }

  const targetUrl = body.targetUrl?.trim() || undefined;
  const repoPath = body.repoPath?.trim() || undefined;

  if (!targetUrl && !repoPath) {
    res.status(400).json({
      error: 'Masukkan minimal salah satu: URL web target atau path folder / URL repo GitHub.',
    });
    return;
  }

  if (targetUrl && !validateHttpUrl(targetUrl)) {
    res.status(400).json({
      error: 'URL target tidak valid. Gunakan protokol http:// atau https://.',
    });
    return;
  }

  const rubricId = body.rubricId || 'trpl-deep';
  const preset = SCORING_RUBRICS.find((r) => r.id === rubricId);
  const rubricName =
    rubricId === 'custom'
      ? 'Custom Rubric (10 Dimensi)'
      : preset?.name || 'TRPL Finpro Deep Audit (10 Dimensi)';

  const config: AuditRequestConfig = {
    projectId: project.id,
    targetUrl,
    repoPath,
    maxPages: Math.max(1, Math.min(20, Number(body.maxPages) || 8)),
    modules: {
      functional: body.modules?.functional ?? Boolean(targetUrl),
      uiux: body.modules?.uiux ?? Boolean(targetUrl),
      accessibility: body.modules?.accessibility ?? Boolean(targetUrl),
      performance: body.modules?.performance ?? Boolean(targetUrl),
      security: body.modules?.security ?? (Boolean(targetUrl) || Boolean(repoPath)),
      codeQuality: body.modules?.codeQuality ?? Boolean(repoPath),
      runTestSuite: body.modules?.runTestSuite ?? Boolean(repoPath),
      databaseAudit: body.modules?.databaseAudit ?? Boolean(repoPath),
    },
    auth: body.auth ?? { mode: 'none' },
    rubricId,
    customWeights: body.customWeights,
    useAi: Boolean(body.useAi),
  };

  const run = createAuditRun(config, rubricName);
  startAuditPipeline(run.id, project.name, config);

  res.status(202).json({ runId: run.id, run });
});

auditsRouter.get('/:runId', (req, res) => {
  const run = getAuditRun(req.params.runId);
  if (!run) {
    res.status(404).json({ error: 'Laporan audit tidak ditemukan.' });
    return;
  }
  const project = getProject(run.projectId);
  res.json({ run, project });
});

auditsRouter.delete('/:runId', (req, res) => {
  const ok = deleteAuditRun(req.params.runId);
  if (!ok) {
    res.status(404).json({ error: 'Laporan audit tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

auditsRouter.get('/:runId/stream', (req, res) => {
  const { runId } = req.params;
  const run = getAuditRun(runId);
  if (!run) {
    res.status(404).json({ error: 'Audit run tidak ditemukan.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  for (const evt of progressBus.getHistory(runId)) {
    send(evt);
  }

  if (run.status === 'completed' || run.status === 'failed') {
    send({
      type: run.status === 'completed' ? 'complete' : 'error',
      runId,
      timestamp: new Date().toISOString(),
      status: run.status,
      percent: 100,
      message: run.errorMessage || 'Audit selesai.',
    });
    res.end();
    return;
  }

  const unsubscribe = progressBus.subscribe(runId, (event) => {
    send(event);
    if (event.type === 'complete' || event.type === 'error') {
      unsubscribe();
      res.end();
    }
  });

  req.on('close', () => {
    unsubscribe();
  });
});

auditsRouter.get('/:runId/screenshots/:filename', (req, res) => {
  const runId = path.basename(req.params.runId);
  const filename = path.basename(req.params.filename);
  const fullPath = path.resolve(SCREENSHOTS_DIR, runId, filename);
  if (!fullPath.startsWith(path.resolve(SCREENSHOTS_DIR) + path.sep) || !fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Screenshot tidak ditemukan.' });
    return;
  }
  res.sendFile(fullPath);
});

auditsRouter.get('/:runId/export/html', (req, res) => {
  const run = getAuditRun(req.params.runId);
  if (!run) {
    res.status(404).json({ error: 'Laporan audit tidak ditemukan.' });
    return;
  }
  const project = getProject(run.projectId);
  const html = generateStandaloneHtmlReport(run, project?.name ?? 'Project');

  if (req.query.download === '1') {
    const safeName = (project?.name ?? 'Project').replace(/[^a-zA-Z0-9_-]+/g, '-');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Laporan-Audit-${safeName}.html"`,
    );
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});
