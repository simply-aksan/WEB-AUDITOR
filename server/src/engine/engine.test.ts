import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AuditRunDetail } from '../../../shared/types.js';
import { prepareCodeWorkspace, runCodeAuditOnDir } from './codeAudit.js';
import { assignStructuredFindingIds, createFinding } from './findingUtils.js';
import { generateStandaloneHtmlReport } from './htmlExporter.js';
import {
  buildAuditLimitations,
  buildDeterministicConclusionQA,
  buildDeterministicExecutiveSummary,
  buildDeterministicMissingFeatures,
  buildDeterministicRoadmap,
  computeScores,
} from './scoring.js';
import { parseTestOutput } from './testSuiteRunner.js';
import { analyzeSecurityHeaders } from './webSecurityAudit.js';

test('computeScores normalizes N/A weights and enforces strict readiness verdicts', () => {
  const findings = assignStructuredFindingIds([
    createFinding({
      category: 'security',
      severity: 'critical',
      verificationStatus: 'confirmed',
      title: 'RBAC Bypass on /admin',
      description: 'Guest accessed /admin',
      recommendation: 'Add auth middleware',
    }),
    createFinding({
      category: 'uiDesign',
      severity: 'low',
      verificationStatus: 'confirmed',
      title: 'Tiny caption text',
      description: 'Font < 11px',
      recommendation: 'Use >= 12px',
    }),
  ]);

  const result = computeScores({
    findings,
    modules: {
      functional: true,
      uiux: true,
      accessibility: true,
      performance: true,
      security: true,
      codeQuality: false,
      runTestSuite: false,
      databaseAudit: false,
    },
    hasUrl: true,
    hasRepo: false,
    rubricId: 'trpl-deep',
  });

  // codeQuality (10%) + database (5%) are N/A => active weight should be 85%
  assert.equal(result.scoredWeightTotal, 85);
  assert.equal(result.categoryScores.find((c) => c.category === 'codeQuality')?.status, 'N/A');
  assert.equal(result.categoryScores.find((c) => c.category === 'database')?.status, 'N/A');
  // Confirmed critical security finding must cap security score <= 52 and prevent PRODUCTION-READY
  assert.ok((result.categoryScores.find((c) => c.category === 'security')?.score ?? 100) <= 52);
  assert.equal(result.readinessStatus, 'NOT READY FOR PRODUCTION');
  assert.equal(result.confirmedBugsCount, 2);
});

test('runCodeAuditOnDir catches real Laravel bugs (SoftDeletes, storage:link, CSRF meta, @exec python3, .env, ASC latest, placeholder)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webauditor-laravel-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'app/Models'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'app/Services'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'database/migrations'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'resources/views/layouts'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'routes'), { recursive: true });

    fs.writeFileSync(path.join(tmpDir, 'artisan'), '#!/usr/bin/env php\n');
    fs.writeFileSync(
      path.join(tmpDir, 'composer.json'),
      JSON.stringify({ require: { 'laravel/framework': '^12.0', 'livewire/livewire': '^4.0' } }),
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      'APP_DEBUG=true\nSESSION_ENCRYPT=false\nGEMINI_API_KEY=\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'database/migrations/2026_01_01_create_materis.php'),
      `<?php
Schema::create('materis', function (Blueprint $table) {
  $table->id();
  $table->string('judul');
  $table->softDeletes();
  $table->timestamps();
});
Schema::create('latihans', function (Blueprint $table) {
  $table->id();
  $table->foreignId('materi_id');
  $table->timestamps();
});`,
    );
    fs.writeFileSync(
      path.join(tmpDir, 'app/Models/Materi.php'),
      `<?php class Materi extends Model { use SoftDeletes; protected $guarded = []; }`,
    );
    fs.writeFileSync(
      path.join(tmpDir, 'app/Models/Latihan.php'),
      `<?php class Latihan extends Model {
        public function materi() { return $this->belongsTo(Materi::class); }
      }`,
    );
    fs.writeFileSync(
      path.join(tmpDir, 'app/Services/QrService.php'),
      `<?php
      class QrService {
        public function run() {
          Storage::disk('public')->put('a.png', 'x');
          @exec("python3 -c 'print(1)'");
          // 15 Sesi Terakhir
          $recent = Latihan::orderBy('created_at', 'asc')->take(15)->get();
          $zoom = "https://zoom.us/j/speakup-live";
        }
      }`,
    );
    fs.writeFileSync(
      path.join(tmpDir, 'resources/views/layouts/app.blade.php'),
      `<html><head><title>App</title></head><body><script>const t = document.querySelector('meta[name="csrf-token"]');</script></body></html>`,
    );
    fs.writeFileSync(
      path.join(tmpDir, 'routes/web.php'),
      `<?php Route::get('/admin/users', [AdminController::class, 'index']);`,
    );

    const prepared = prepareCodeWorkspace(tmpDir, () => undefined);
    const res = await runCodeAuditOnDir(prepared, () => undefined);
    const titles = res.findings.map((f) => f.title).join(' || ');

    assert.ok(res.summary.detectedStack.includes('Laravel'));
    assert.equal(res.databaseAudit?.tables.length, 2);
    assert.equal(res.databaseAudit?.softDeleteRisks.length, 1);
    assert.match(titles, /SoftDelete Null-Pointer Crash Risk/i);
    assert.match(titles, /storage:link/i);
    assert.match(titles, /csrf-token/i);
    assert.match(titles, /python3/i);
    assert.match(titles, /APP_DEBUG=true/i);
    assert.match(titles, /GEMINI_API_KEY/i);
    assert.match(titles, /orderBy.*asc/i);
    assert.match(titles, /Placeholder/i);
    assert.match(titles, /\/admin\/users/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runCodeAuditOnDir v3 detects N+1 queries, unvalidated $request->all(), hardcoded localhost, and .env.example drift', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webauditor-v3-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'app/Http/Controllers'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'client/src/lib'), { recursive: true });

    fs.writeFileSync(path.join(tmpDir, '.env.example'), 'APP_NAME=Demo\n');
    fs.writeFileSync(
      path.join(tmpDir, 'app/Http/Controllers/OrderController.php'),
      `<?php
      class OrderController {
        public function index($orders) {
          $key = env('MIDTRANS_SECRET_TOKEN');
          foreach ($orders as $o) {
            $user = User::where('id', $o->user_id)->first();
          }
          Order::create($request->all());
        }
      }`,
    );
    fs.writeFileSync(
      path.join(tmpDir, 'client/src/lib/api.ts'),
      `export const API = 'http://localhost:8000/api';\n`,
    );

    const prepared = prepareCodeWorkspace(tmpDir, () => undefined);
    const res = await runCodeAuditOnDir(prepared, () => undefined);
    const titles = res.findings.map((f) => f.title).join(' || ');

    assert.match(titles, /N\+1/i);
    assert.match(titles, /\$request->all\(\)/i);
    assert.match(titles, /Hardcoded URL localhost/i);
    assert.match(titles, /\.env\.example/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseTestOutput parses Laravel PHPUnit and Node test outputs accurately', () => {
  const laravel = parseTestOutput(
    'Laravel Artisan / PHPUnit',
    `  PASS  Tests\\Feature\\AuthTest\n  FAIL  Tests\\Feature\\AdminTableTest > sticker download\n  Tests:    1 failed, 115 passed (438 assertions)\n`,
    false,
  );
  assert.equal(laravel.passed, 115);
  assert.equal(laravel.failed, 1);
  assert.equal(laravel.total, 116);
  assert.equal(laravel.assertions, 438);
  assert.equal(laravel.failedTests.length, 1);

  const nodeOut = parseTestOutput(
    'NPM Test Suite',
    `ℹ tests 5\nℹ pass 5\nℹ fail 0\nℹ skipped 0\n`,
    true,
  );
  assert.equal(nodeOut.passed, 5);
  assert.equal(nodeOut.failed, 0);
});

test('analyzeSecurityHeaders detects missing headers and records HTTPS strengths', () => {
  const res = analyzeSecurityHeaders('https://example.com/', {
    'x-powered-by': 'Express',
    'strict-transport-security': 'max-age=31536000',
  });
  const titles = res.findings.map((f) => f.title).join(' | ');
  assert.match(titles, /Content-Security-Policy/);
  assert.match(titles, /X-Frame-Options/);
  assert.match(titles, /X-Powered-By/);
  assert.ok(res.strengths.some((s) => /HSTS/i.test(s.area)));
});

test('generateStandaloneHtmlReport outputs mentor-grade escaped HTML v2', () => {
  const findings = assignStructuredFindingIds([
    createFinding({
      category: 'functional',
      severity: 'high',
      verificationStatus: 'confirmed',
      title: 'Broken <script>alert(1)</script> button',
      description: 'Button fails to submit',
      location: 'app/Http/Controllers/TestController.php:42',
      reproductionSteps: ['Buka halaman', 'Klik tombol'],
      rootCause: 'Handler undefined',
      expected: 'Submit sukses',
      actual: 'HTTP 500',
      recommendation: 'Fix handler',
    }),
  ]);

  const ctx = {
    findings,
    modules: {
      functional: true,
      uiux: false,
      accessibility: false,
      performance: false,
      security: false,
      codeQuality: false,
      runTestSuite: false,
      databaseAudit: false,
    },
    hasUrl: true,
    hasRepo: false,
    rubricId: 'trpl-deep',
  };
  const scores = computeScores(ctx);

  const run: AuditRunDetail = {
    id: 'run_v2test',
    projectId: 'prj_test',
    status: 'completed',
    targetUrl: 'http://localhost:3000',
    rubricId: 'trpl-deep',
    rubricName: scores.rubricName,
    overallScore: scores.overallScore,
    rawWeightedScore: scores.rawWeightedScore,
    scoredWeightTotal: scores.scoredWeightTotal,
    overallGrade: scores.overallGrade,
    readinessStatus: scores.readinessStatus,
    confirmedBugsCount: scores.confirmedBugsCount,
    potentialBugsCount: scores.potentialBugsCount,
    findingsCount: scores.findingsCount,
    durationMs: 2500,
    createdAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    config: {
      projectId: 'prj_test',
      targetUrl: 'http://localhost:3000',
      maxPages: 5,
      modules: ctx.modules,
      auth: { mode: 'none' },
      rubricId: 'trpl-deep',
      useAi: false,
    },
    categoryScores: scores.categoryScores,
    findings,
    screenshots: [],
    responsiveMatrix: [],
    testCases: [],
    securityStrengths: [],
    missingFeatures: buildDeterministicMissingFeatures(ctx),
    auditLimitations: buildAuditLimitations(ctx),
    conclusionQA: buildDeterministicConclusionQA('DemoApp', scores, ctx),
    executiveSummary: buildDeterministicExecutiveSummary('DemoApp', scores),
    roadmap: buildDeterministicRoadmap(findings),
  };

  const html = generateStandaloneHtmlReport(run, 'DemoApp');
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /Laporan Audit &amp; QA — DemoApp/);
  assert.match(html, /BUG-01/);
  assert.match(html, /Tabel Skoring 10 Dimensi/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
