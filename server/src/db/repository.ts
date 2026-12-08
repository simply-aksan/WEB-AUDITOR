import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  AuditRequestConfig,
  AuditRunDetail,
  AuditRunSummary,
  AuditStatus,
  Grade,
  Project,
  ReadinessStatus,
  Severity,
} from '../../../shared/types.js';
import { getDb, SCREENSHOTS_DIR } from './database.js';

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('base64url')}`;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function sanitizeConfigForStorage(config: AuditRequestConfig): AuditRequestConfig {
  return {
    ...config,
    auth: {
      mode: config.auth?.mode ?? 'none',
      loginUrl: config.auth?.loginUrl,
      username: config.auth?.username,
      password: config.auth?.password ? '••••••••' : undefined,
      usernameSelector: config.auth?.usernameSelector,
      passwordSelector: config.auth?.passwordSelector,
      submitSelector: config.auth?.submitSelector,
      cookies: config.auth?.cookies ? '[REDACTED]' : undefined,
      authHeader: config.auth?.authHeader ? '[REDACTED]' : undefined,
      protectedPaths: config.auth?.protectedPaths,
      adminPaths: config.auth?.adminPaths,
      roles: config.auth?.roles?.map((r) => ({
        ...r,
        password: r.password ? '••••••••' : undefined,
        cookies: r.cookies ? '[REDACTED]' : undefined,
        authHeader: r.authHeader ? '[REDACTED]' : undefined,
      })),
    },
  };
}

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  color: string;
  target_url: string;
  repo_path: string;
  created_at: string;
  updated_at: string;
}

interface AuditRunRow {
  id: string;
  project_id: string;
  status: string;
  target_url: string | null;
  repo_path: string | null;
  rubric_id: string;
  rubric_name: string;
  overall_score: number;
  overall_grade: string;
  readiness_status: string | null;
  confirmed_bugs_count: number | null;
  potential_bugs_count: number | null;
  raw_weighted_score: number | null;
  scored_weight_total: number | null;
  findings_count_json: string;
  config_json: string;
  category_scores_json: string;
  findings_json: string;
  screenshots_json: string;
  responsive_matrix_json: string | null;
  feature_inventory_json: string | null;
  test_cases_json: string | null;
  test_suite_summary_json: string | null;
  performance_metrics_json: string | null;
  code_summary_json: string | null;
  database_audit_json: string | null;
  security_strengths_json: string | null;
  missing_features_json: string | null;
  audit_limitations_json: string | null;
  conclusion_qa_json: string | null;
  executive_summary: string;
  roadmap_json: string;
  ai_synthesis_json: string | null;
  duration_ms: number;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

function mapRunSummary(row: AuditRunRow): AuditRunSummary {
  const score = Number(row.overall_score ?? 0);
  const defaultReadiness: ReadinessStatus =
    score >= 85 ? 'PRODUCTION-READY' : score >= 75 ? 'NEEDS POLISH' : 'NOT READY FOR PRODUCTION';

  return {
    id: row.id,
    projectId: row.project_id,
    status: row.status as AuditStatus,
    targetUrl: row.target_url ?? undefined,
    repoPath: row.repo_path ?? undefined,
    rubricId: row.rubric_id,
    rubricName: row.rubric_name,
    overallScore: score,
    overallGrade: row.overall_grade as Grade,
    readinessStatus: (row.readiness_status as ReadinessStatus) || defaultReadiness,
    confirmedBugsCount: row.confirmed_bugs_count ?? 0,
    potentialBugsCount: row.potential_bugs_count ?? 0,
    findingsCount: safeJsonParse<Record<Severity, number>>(row.findings_count_json, {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    }),
    durationMs: row.duration_ms,
    createdAt: row.created_at,
    completedAt: row.completed_at ?? undefined,
    errorMessage: row.error_message ?? undefined,
  };
}

function mapRunDetail(row: AuditRunRow): AuditRunDetail {
  const rawCategories = safeJsonParse<AuditRunDetail['categoryScores']>(row.category_scores_json, []);
  const categoryScores = rawCategories.map((c) => {
    const enabled = c.enabled ?? true;
    const score = Number(c.score ?? 0);
    const weight = Number(c.weight ?? 0);
    const status = c.status ?? (enabled ? 'SCORED' : 'N/A');
    const weightedScore =
      typeof c.weightedScore === 'number'
        ? c.weightedScore
        : status === 'SCORED'
          ? Number(((score / 100) * weight).toFixed(2))
          : 0;
    return {
      ...c,
      score,
      weight,
      enabled,
      status,
      weightedScore,
      rationale: c.rationale ?? '',
    };
  });

  const rawFindings = safeJsonParse<AuditRunDetail['findings']>(row.findings_json, []);
  const findings = rawFindings.map((f) => ({
    ...f,
    verificationStatus: f.verificationStatus ?? 'confirmed',
  }));

  const rawFeat = safeJsonParse<AuditRunDetail['featureInventory']>(row.feature_inventory_json, undefined);
  const featureInventory = rawFeat
    ? {
        ...rawFeat,
        items: Array.isArray(rawFeat.items) ? rawFeat.items : [],
      }
    : undefined;

  return {
    ...mapRunSummary(row),
    config: safeJsonParse<AuditRequestConfig>(row.config_json, {} as AuditRequestConfig),
    rawWeightedScore: row.raw_weighted_score ?? undefined,
    scoredWeightTotal: row.scored_weight_total ?? undefined,
    categoryScores,
    findings,
    screenshots: safeJsonParse(row.screenshots_json, []),
    responsiveMatrix: safeJsonParse(row.responsive_matrix_json, []),
    featureInventory,
    testCases: safeJsonParse(row.test_cases_json, []),
    testSuiteSummary: safeJsonParse(row.test_suite_summary_json, undefined),
    performanceMetrics: safeJsonParse(row.performance_metrics_json, undefined),
    codeSummary: safeJsonParse(row.code_summary_json, undefined),
    databaseAudit: safeJsonParse(row.database_audit_json, undefined),
    securityStrengths: safeJsonParse(row.security_strengths_json, []),
    missingFeatures: safeJsonParse(row.missing_features_json, []),
    auditLimitations: safeJsonParse(row.audit_limitations_json, []),
    conclusionQA: safeJsonParse(row.conclusion_qa_json, []),
    executiveSummary: row.executive_summary || '',
    roadmap: safeJsonParse(row.roadmap_json, []),
    aiSynthesis: safeJsonParse(row.ai_synthesis_json, undefined),
  };
}

export function listProjects(): Project[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM projects ORDER BY updated_at DESC')
    .all() as unknown as ProjectRow[];

  const countStmt = db.prepare('SELECT COUNT(*) as cnt FROM audit_runs WHERE project_id = ?');
  const latestStmt = db.prepare(
    'SELECT * FROM audit_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1',
  );

  return rows.map((row) => {
    const cntRow = countStmt.get(row.id) as unknown as { cnt: number };
    const latestRow = latestStmt.get(row.id) as unknown as AuditRunRow | undefined;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      color: row.color,
      targetUrl: row.target_url,
      repoPath: row.repo_path,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      runsCount: cntRow?.cnt ?? 0,
      latestRun: latestRow ? mapRunSummary(latestRow) : undefined,
    };
  });
}

export function getProject(id: string): Project | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as unknown as
    | ProjectRow
    | undefined;
  if (!row) return null;

  const cntRow = db
    .prepare('SELECT COUNT(*) as cnt FROM audit_runs WHERE project_id = ?')
    .get(row.id) as unknown as { cnt: number };
  const latestRow = db
    .prepare('SELECT * FROM audit_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(row.id) as unknown as AuditRunRow | undefined;

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    targetUrl: row.target_url,
    repoPath: row.repo_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    runsCount: cntRow?.cnt ?? 0,
    latestRun: latestRow ? mapRunSummary(latestRow) : undefined,
  };
}

export function createProject(input: {
  name: string;
  description?: string;
  color?: string;
  targetUrl?: string;
  repoPath?: string;
}): Project {
  const db = getDb();
  const now = new Date().toISOString();
  const id = genId('prj');
  db.prepare(
    `INSERT INTO projects (id, name, description, color, target_url, repo_path, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    (input.description ?? '').trim(),
    input.color || '#2563EB',
    (input.targetUrl ?? '').trim(),
    (input.repoPath ?? '').trim(),
    now,
    now,
  );
  return getProject(id)!;
}

export function updateProject(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    color: string;
    targetUrl: string;
    repoPath: string;
  }>,
): Project | null {
  const existing = getProject(id);
  if (!existing) return null;
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE projects
     SET name = ?, description = ?, color = ?, target_url = ?, repo_path = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    input.name !== undefined ? input.name.trim() : existing.name,
    input.description !== undefined ? input.description.trim() : existing.description,
    input.color !== undefined ? input.color : existing.color,
    input.targetUrl !== undefined ? input.targetUrl.trim() : existing.targetUrl,
    input.repoPath !== undefined ? input.repoPath.trim() : existing.repoPath,
    now,
    id,
  );
  return getProject(id);
}

export function deleteProject(id: string): boolean {
  const db = getDb();
  const runs = listRunsByProject(id);
  const res = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  if (res.changes > 0) {
    for (const run of runs) {
      const dir = path.join(SCREENSHOTS_DIR, run.id);
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return true;
  }
  return false;
}

export function listRunsByProject(projectId: string): AuditRunSummary[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM audit_runs WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId) as unknown as AuditRunRow[];
  return rows.map(mapRunSummary);
}

export function createAuditRun(config: AuditRequestConfig, rubricName: string): AuditRunDetail {
  const db = getDb();
  const id = genId('run');
  const now = new Date().toISOString();
  const sanitized = sanitizeConfigForStorage(config);

  db.prepare(
    `INSERT INTO audit_runs (
      id, project_id, status, target_url, repo_path, rubric_id, rubric_name, config_json, created_at
    ) VALUES (?, ?, 'running', ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    config.projectId,
    config.targetUrl || null,
    config.repoPath || null,
    config.rubricId,
    rubricName,
    JSON.stringify(sanitized),
    now,
  );

  db.prepare(
    `UPDATE projects
     SET updated_at = ?,
         target_url = COALESCE(NULLIF(?, ''), target_url),
         repo_path = COALESCE(NULLIF(?, ''), repo_path)
     WHERE id = ?`,
  ).run(now, config.targetUrl ?? '', config.repoPath ?? '', config.projectId);

  return getAuditRun(id)!;
}

export function getAuditRun(runId: string): AuditRunDetail | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM audit_runs WHERE id = ?').get(runId) as unknown as
    | AuditRunRow
    | undefined;
  return row ? mapRunDetail(row) : null;
}

export function saveAuditRunResult(
  runId: string,
  result: Omit<AuditRunDetail, 'id' | 'projectId' | 'config' | 'createdAt'>,
): void {
  const db = getDb();
  db.prepare(
    `UPDATE audit_runs SET
      status = ?,
      overall_score = ?,
      overall_grade = ?,
      readiness_status = ?,
      confirmed_bugs_count = ?,
      potential_bugs_count = ?,
      raw_weighted_score = ?,
      scored_weight_total = ?,
      rubric_id = ?,
      rubric_name = ?,
      findings_count_json = ?,
      category_scores_json = ?,
      findings_json = ?,
      screenshots_json = ?,
      responsive_matrix_json = ?,
      feature_inventory_json = ?,
      test_cases_json = ?,
      test_suite_summary_json = ?,
      performance_metrics_json = ?,
      code_summary_json = ?,
      database_audit_json = ?,
      security_strengths_json = ?,
      missing_features_json = ?,
      audit_limitations_json = ?,
      conclusion_qa_json = ?,
      executive_summary = ?,
      roadmap_json = ?,
      ai_synthesis_json = ?,
      duration_ms = ?,
      error_message = ?,
      completed_at = ?
     WHERE id = ?`,
  ).run(
    result.status,
    result.overallScore,
    result.overallGrade,
    result.readinessStatus,
    result.confirmedBugsCount,
    result.potentialBugsCount,
    result.rawWeightedScore ?? null,
    result.scoredWeightTotal ?? null,
    result.rubricId,
    result.rubricName,
    JSON.stringify(result.findingsCount),
    JSON.stringify(result.categoryScores),
    JSON.stringify(result.findings),
    JSON.stringify(result.screenshots),
    JSON.stringify(result.responsiveMatrix),
    result.featureInventory ? JSON.stringify(result.featureInventory) : null,
    JSON.stringify(result.testCases),
    result.testSuiteSummary ? JSON.stringify(result.testSuiteSummary) : null,
    result.performanceMetrics ? JSON.stringify(result.performanceMetrics) : null,
    result.codeSummary ? JSON.stringify(result.codeSummary) : null,
    result.databaseAudit ? JSON.stringify(result.databaseAudit) : null,
    JSON.stringify(result.securityStrengths),
    JSON.stringify(result.missingFeatures),
    JSON.stringify(result.auditLimitations),
    JSON.stringify(result.conclusionQA),
    result.executiveSummary,
    JSON.stringify(result.roadmap),
    result.aiSynthesis ? JSON.stringify(result.aiSynthesis) : null,
    result.durationMs,
    result.errorMessage ?? null,
    result.completedAt ?? new Date().toISOString(),
    runId,
  );
}

export function markAuditRunFailed(runId: string, errorMessage: string, durationMs: number): void {
  const db = getDb();
  db.prepare(
    `UPDATE audit_runs SET status = 'failed', error_message = ?, duration_ms = ?, completed_at = ? WHERE id = ?`,
  ).run(errorMessage, durationMs, new Date().toISOString(), runId);
}

export function markStaleRunningAuditsFailed(): number {
  const db = getDb();
  const res = db
    .prepare(
      `UPDATE audit_runs
       SET status = 'failed',
           error_message = 'Proses audit terhenti karena server restart. Silakan jalankan Audit Ulang.',
           completed_at = ?
       WHERE status IN ('queued', 'running')`,
    )
    .run(new Date().toISOString());
  return Number(res.changes ?? 0);
}

export function deleteAuditRun(runId: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM audit_runs WHERE id = ?').run(runId);
  if (res.changes > 0) {
    fs.rmSync(path.join(SCREENSHOTS_DIR, runId), { recursive: true, force: true });
    return true;
  }
  return false;
}

const DEFAULT_SETTINGS: AppSettings = {
  aiProvider: 'none',
  aiApiKey: '',
  aiModel: 'gemini-3.5-flash',
  aiBaseUrl: 'https://api.openai.com/v1',
  defaultRubricId: 'trpl-deep',
  defaultMaxPages: 8,
};

export function getSettingsRaw(): AppSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all() as unknown as {
    key: string;
    value: string;
  }[];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    aiProvider: (map.get('aiProvider') as AppSettings['aiProvider']) || DEFAULT_SETTINGS.aiProvider,
    aiApiKey: map.get('aiApiKey') || '',
    aiModel: map.get('aiModel') || DEFAULT_SETTINGS.aiModel,
    aiBaseUrl: map.get('aiBaseUrl') || DEFAULT_SETTINGS.aiBaseUrl,
    defaultRubricId: map.get('defaultRubricId') || DEFAULT_SETTINGS.defaultRubricId,
    defaultMaxPages: Number(map.get('defaultMaxPages') || DEFAULT_SETTINGS.defaultMaxPages),
  };
}

export function getSettingsPublic(): AppSettings {
  const raw = getSettingsRaw();
  return {
    ...raw,
    aiApiKey: '',
    aiApiKeyConfigured: Boolean(raw.aiApiKey && raw.aiApiKey.trim().length > 0),
  };
}

export function updateSettings(
  patch: Partial<AppSettings> & { clearApiKey?: boolean },
): AppSettings {
  const db = getDb();
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );

  if (patch.aiProvider !== undefined) upsert.run('aiProvider', patch.aiProvider);
  if (patch.clearApiKey) {
    upsert.run('aiApiKey', '');
  } else if (patch.aiApiKey !== undefined && patch.aiApiKey.trim().length > 0) {
    upsert.run('aiApiKey', patch.aiApiKey.trim());
  }
  if (patch.aiModel !== undefined) upsert.run('aiModel', patch.aiModel.trim());
  if (patch.aiBaseUrl !== undefined) upsert.run('aiBaseUrl', patch.aiBaseUrl.trim());
  if (patch.defaultRubricId !== undefined) upsert.run('defaultRubricId', patch.defaultRubricId);
  if (patch.defaultMaxPages !== undefined) {
    upsert.run('defaultMaxPages', String(Math.max(1, Math.min(20, Number(patch.defaultMaxPages)))));
  }

  return getSettingsPublic();
}
