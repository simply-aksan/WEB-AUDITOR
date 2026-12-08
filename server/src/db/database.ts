import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findServerRoot(startDir: string): string {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return path.resolve(startDir, '../..');
}

export const SERVER_ROOT = findServerRoot(__dirname);
export const DATA_DIR = path.join(SERVER_ROOT, 'data');
export const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
const DB_PATH = path.join(DATA_DIR, 'auditor.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    initSchema(dbInstance);
  }
  return dbInstance;
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#2563EB',
      target_url TEXT NOT NULL DEFAULT '',
      repo_path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      target_url TEXT,
      repo_path TEXT,
      rubric_id TEXT NOT NULL DEFAULT 'trpl-deep',
      rubric_name TEXT NOT NULL DEFAULT 'TRPL Finpro Deep Audit (10 Dimensi)',
      overall_score REAL NOT NULL DEFAULT 0,
      overall_grade TEXT NOT NULL DEFAULT 'F',
      readiness_status TEXT NOT NULL DEFAULT 'NOT READY FOR PRODUCTION',
      confirmed_bugs_count INTEGER NOT NULL DEFAULT 0,
      potential_bugs_count INTEGER NOT NULL DEFAULT 0,
      raw_weighted_score REAL,
      scored_weight_total REAL,
      findings_count_json TEXT NOT NULL DEFAULT '{"critical":0,"high":0,"medium":0,"low":0,"info":0}',
      config_json TEXT NOT NULL DEFAULT '{}',
      category_scores_json TEXT NOT NULL DEFAULT '[]',
      findings_json TEXT NOT NULL DEFAULT '[]',
      screenshots_json TEXT NOT NULL DEFAULT '[]',
      responsive_matrix_json TEXT NOT NULL DEFAULT '[]',
      feature_inventory_json TEXT,
      test_cases_json TEXT NOT NULL DEFAULT '[]',
      test_suite_summary_json TEXT,
      performance_metrics_json TEXT,
      code_summary_json TEXT,
      database_audit_json TEXT,
      security_strengths_json TEXT NOT NULL DEFAULT '[]',
      missing_features_json TEXT NOT NULL DEFAULT '[]',
      audit_limitations_json TEXT NOT NULL DEFAULT '[]',
      conclusion_qa_json TEXT NOT NULL DEFAULT '[]',
      executive_summary TEXT NOT NULL DEFAULT '',
      roadmap_json TEXT NOT NULL DEFAULT '[]',
      ai_synthesis_json TEXT,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_audit_runs_project_created
      ON audit_runs(project_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe migrations for existing v1 databases
  ensureColumn(db, 'audit_runs', 'readiness_status', `TEXT NOT NULL DEFAULT 'NOT READY FOR PRODUCTION'`);
  ensureColumn(db, 'audit_runs', 'confirmed_bugs_count', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn(db, 'audit_runs', 'potential_bugs_count', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn(db, 'audit_runs', 'raw_weighted_score', `REAL`);
  ensureColumn(db, 'audit_runs', 'scored_weight_total', `REAL`);
  ensureColumn(db, 'audit_runs', 'responsive_matrix_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'audit_runs', 'test_cases_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'audit_runs', 'test_suite_summary_json', `TEXT`);
  ensureColumn(db, 'audit_runs', 'database_audit_json', `TEXT`);
  ensureColumn(db, 'audit_runs', 'security_strengths_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'audit_runs', 'missing_features_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'audit_runs', 'audit_limitations_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'audit_runs', 'conclusion_qa_json', `TEXT NOT NULL DEFAULT '[]'`);
}
