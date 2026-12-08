import type {
  AuditRequestConfig,
  CodeAuditSummary,
  DatabaseAuditSummary,
  FeatureInventory,
  Finding,
  PerformanceMetrics,
  ResponsiveViewportResult,
  ScreenshotArtifact,
  SecurityStrength,
  TestCaseResult,
  TestSuiteSummary,
} from '../../../shared/types.js';
import { getSettingsRaw, markAuditRunFailed, saveAuditRunResult } from '../db/repository.js';
import { runAccessibilityAudit } from './accessibilityAudit.js';
import { runAgenticCodeBugHunter, runAiSynthesis } from './aiAnalyzer.js';
import { applyAuthToContext } from './authHelper.js';
import { launchAuditBrowser } from './browserManager.js';
import { prepareCodeWorkspace, runCodeAuditOnDir, type PreparedRepo } from './codeAudit.js';
import { assignStructuredFindingIds, deduplicateFindings } from './findingUtils.js';
import { runPerfSeoAudit } from './perfSeoAudit.js';
import { progressBus } from './progressBus.js';
import { runRbacAccessAudit } from './rbacTester.js';
import { runResponsiveAudit } from './responsiveAudit.js';
import {
  buildAuditLimitations,
  buildDeterministicConclusionQA,
  buildDeterministicExecutiveSummary,
  buildDeterministicMissingFeatures,
  buildDeterministicRoadmap,
  computeScores,
} from './scoring.js';
import { runProjectTestSuiteAndCveAudit } from './testSuiteRunner.js';
import { runWebCrawler } from './webCrawler.js';
import { runWebSecurityAudit } from './webSecurityAudit.js';

export function startAuditPipeline(
  runId: string,
  projectName: string,
  config: AuditRequestConfig,
): void {
  void executePipeline(runId, projectName, config);
}

async function executePipeline(
  runId: string,
  projectName: string,
  config: AuditRequestConfig,
): Promise<void> {
  const startedAt = Date.now();

  const emitStep = (step: string, label: string, percent: number) => {
    progressBus.emit({
      type: 'step',
      runId,
      timestamp: new Date().toISOString(),
      step,
      label,
      percent,
    });
  };

  const emitLog = (message: string) => {
    progressBus.emit({
      type: 'log',
      runId,
      timestamp: new Date().toISOString(),
      message,
    });
  };

  let findings: Finding[] = [];
  let screenshots: ScreenshotArtifact[] = [];
  let responsiveMatrix: ResponsiveViewportResult[] = [];
  let featureInventory: FeatureInventory | undefined;
  let testCases: TestCaseResult[] = [];
  let testSuiteSummary: TestSuiteSummary | undefined;
  let performanceMetrics: PerformanceMetrics | undefined;
  let codeSummary: CodeAuditSummary | undefined;
  let databaseAudit: DatabaseAuditSummary | undefined;
  let securityStrengths: SecurityStrength[] = [];
  let allRelativeFiles: string[] = [];
  let inspectedFiles: string[] = [];

  const hasWebModules =
    Boolean(config.targetUrl) &&
    (config.modules.functional ||
      config.modules.uiux ||
      config.modules.accessibility ||
      config.modules.performance ||
      config.modules.security);

  const hasRepo = Boolean(config.repoPath);
  const hasUrl = Boolean(config.targetUrl);
  let preparedRepo: PreparedRepo | null = null;

  try {
    emitStep('init', 'Mempersiapkan Deep Audit Engine...', 5);

    // 1. Source Code, Routes & Database Audit FIRST (so discovered routes feed into RBAC tester!)
    if (hasRepo && config.repoPath) {
      preparedRepo = prepareCodeWorkspace(config.repoPath, emitLog);

      if (config.modules.codeQuality || config.modules.databaseAudit || config.modules.security) {
        emitStep('code', 'Audit mendalam source code, routes & skema database...', 15);
        const codeRes = await runCodeAuditOnDir(preparedRepo, emitLog);
        findings.push(...codeRes.findings);
        codeSummary = codeRes.summary;
        databaseAudit = config.modules.databaseAudit ? codeRes.databaseAudit : undefined;
        securityStrengths.push(...codeRes.securityStrengths);
        allRelativeFiles = codeRes.allRelativeFiles;

        if (!hasUrl && codeRes.codeFeatures.length > 0) {
          featureInventory = {
            pages: [],
            detectedFeatures: codeRes.summary.detectedStack,
            items: codeRes.codeFeatures,
            authStatus: 'not_configured',
          };
        }
      }

      emitStep('testsuite', 'Menjalankan test suite proyek & CVE scanner (Composer/NPM)...', 26);
      const suiteRes = runProjectTestSuiteAndCveAudit(
        preparedRepo.workingDir,
        config.modules.runTestSuite,
        emitLog,
      );
      testSuiteSummary = suiteRes.testSuiteSummary;
      testCases.push(...suiteRes.testCases);
      findings.push(...suiteRes.findings);
      if (codeSummary) {
        codeSummary.cveAudits = suiteRes.cveAudits;
        const npmCve = suiteRes.cveAudits.find((c) => c.tool === 'npm');
        if (npmCve) {
          codeSummary.npmAuditSummary = {
            critical: npmCve.critical,
            high: npmCve.high,
            moderate: npmCve.moderate,
            low: npmCve.low,
          };
        }
      }
    }

    // 2. Playwright Web Runtime, Auth, RBAC, 5-Viewport Responsive, WCAG, Perf/SEO & Security
    if (hasWebModules && config.targetUrl) {
      const browser = await launchAuditBrowser();
      try {
        const context = await browser.newContext({
          ignoreHTTPSErrors: true,
          userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 WebAuditor/2.0',
        });

        emitStep('auth', 'Menyiapkan sesi autentikasi & cookies...', 34);
        const authResult = await applyAuthToContext(context, config.targetUrl, config.auth, emitLog);

        let primaryHtml = '';
        let primaryHeaders: Record<string, string> = {};
        let crawledUrls: string[] = [config.targetUrl];

        if (config.modules.functional || config.modules.security) {
          emitStep('crawl', 'Crawling halaman, broken links & validasi form...', 44);
          const crawl = await runWebCrawler(
            context,
            config.targetUrl,
            config.maxPages,
            config.auth.protectedPaths,
            authResult,
            emitLog,
          );
          if (config.modules.functional) {
            findings.push(...crawl.findings);
            testCases.push(...crawl.testCases);
          }
          featureInventory = crawl.featureInventory;
          primaryHtml = crawl.primaryHtml;
          primaryHeaders = crawl.primaryHeaders;
          if (crawl.visitedUrls.length > 0) crawledUrls = crawl.visitedUrls;
        }

        if (config.modules.security) {
          emitStep('rbac', 'Menguji kontrol akses Multi-Role & proteksi RBAC...', 54);
          const rbacRes = await runRbacAccessAudit(
            browser,
            config.targetUrl,
            config.auth,
            codeSummary?.routes,
            emitLog,
          );
          findings.push(...rbacRes.findings);
          testCases.push(...rbacRes.testCases);
          securityStrengths.push(...rbacRes.securityStrengths);
        }

        if (config.modules.uiux) {
          emitStep('responsive', 'Audit responsif 5 breakpoint (1920px–320px) & screenshots...', 64);
          const resp = await runResponsiveAudit(context, config.targetUrl, runId, emitLog);
          findings.push(...resp.findings);
          screenshots = resp.screenshots;
          responsiveMatrix = resp.responsiveMatrix;
          testCases.push(...resp.testCases);
        }

        if (config.modules.accessibility) {
          emitStep('a11y', 'Audit aksesibilitas WCAG 2.1 multi-halaman (axe-core)...', 72);
          const a11yFindings = await runAccessibilityAudit(context, crawledUrls, emitLog);
          findings.push(...a11yFindings);
        }

        if (config.modules.performance) {
          emitStep('perf', 'Pengukuran Core Web Vitals, kompresi, caching & SEO...', 78);
          const perf = await runPerfSeoAudit(context, config.targetUrl, emitLog);
          findings.push(...perf.findings);
          performanceMetrics = perf.metrics;
        }

        if (config.modules.security) {
          emitStep('security', 'Audit Web Security (headers, CORS, redirect, debug panels)...', 83);
          const secRes = await runWebSecurityAudit(
            context,
            config.targetUrl,
            primaryHtml,
            primaryHeaders,
            emitLog,
          );
          findings.push(...secRes.findings);
          securityStrengths.push(...secRes.strengths);
          testCases.push(...secRes.testCases);
        }

        await context.close();
      } finally {
        await browser.close();
      }
    }

    // 3. Pass 1 Agentic Deep Code Bug Hunter (reads actual line-numbered source code!)
    const settings = getSettingsRaw();
    let aiDeepCodeRan = false;
    if (config.useAi && settings.aiProvider !== 'none' && settings.aiApiKey.trim() && preparedRepo) {
      emitStep('ai-code', 'AI Deep Code Review: membaca source code & logika bisnis...', 88);
      const aiCodeRes = await runAgenticCodeBugHunter(
        settings,
        {
          projectName,
          targetUrl: config.targetUrl,
          repoWorkingDir: preparedRepo.workingDir,
          allRelativeFiles,
          findings,
          featureInventory,
          performanceMetrics,
          codeSummary,
          databaseAudit,
          testSuiteSummary,
        },
        emitLog,
      );
      findings.push(...aiCodeRes.findings);
      inspectedFiles = aiCodeRes.inspectedFiles;
      aiDeepCodeRan = inspectedFiles.length > 0;
    }

    // 4. Scoring 10-Dimension Normalized Engine + Roadmap + Missing Features + Q&A
    emitStep('scoring', 'Menghitung skor 10 dimensi, normalisasi N/A & verdict kesiapan...', 92);
    findings = deduplicateFindings(findings);
    const sevOrder = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    findings.sort((a, b) => {
      if (a.verificationStatus !== b.verificationStatus) {
        return a.verificationStatus === 'confirmed' ? -1 : 1;
      }
      return sevOrder[a.severity] - sevOrder[b.severity];
    });
    findings = assignStructuredFindingIds(findings);

    const scoringCtx = {
      findings,
      modules: config.modules,
      hasUrl,
      hasRepo,
      rubricId: config.rubricId,
      customWeights: config.customWeights,
      featureInventory,
      testCases,
      testSuiteSummary,
      databaseAudit,
      securityStrengths,
      codeSummary,
      aiDeepCodeRan,
    };

    const scoreResult = computeScores(scoringCtx);
    const roadmap = buildDeterministicRoadmap(findings);
    let missingFeatures = buildDeterministicMissingFeatures(scoringCtx);
    const auditLimitations = buildAuditLimitations(scoringCtx);
    let conclusionQA = buildDeterministicConclusionQA(projectName, scoreResult, scoringCtx);
    let executiveSummary = buildDeterministicExecutiveSummary(projectName, scoreResult);

    // 5. Pass 2 AI Holistic Synthesis (optional BYOK)
    let aiSynthesis;
    if (config.useAi && settings.aiProvider !== 'none' && settings.aiApiKey.trim()) {
      emitStep('ai', 'Menyusun sintesis laporan & kesimpulan mendalam (AI)...', 96);
      aiSynthesis = await runAiSynthesis(
        settings,
        {
          projectName,
          targetUrl: config.targetUrl,
          overallScore: scoreResult.overallScore,
          overallGrade: scoreResult.overallGrade,
          readinessStatus: scoreResult.readinessStatus,
          rubricName: scoreResult.rubricName,
          categoryScores: scoreResult.categoryScores,
          findings,
          featureInventory,
          performanceMetrics,
          codeSummary,
          databaseAudit,
          testSuiteSummary,
        },
        inspectedFiles,
        emitLog,
      );
      if (aiSynthesis?.executiveSummary) {
        executiveSummary = aiSynthesis.executiveSummary;
      }
      if (aiSynthesis?.missingFeaturesTiered && aiSynthesis.missingFeaturesTiered.length > 0) {
        const seenTitles = new Set(missingFeatures.map((m) => m.title.toLowerCase()));
        for (const item of aiSynthesis.missingFeaturesTiered) {
          if (!seenTitles.has(item.title.toLowerCase())) {
            missingFeatures.push(item);
          }
        }
      }
      if (aiSynthesis?.conclusionQA && aiSynthesis.conclusionQA.length >= 4) {
        conclusionQA = aiSynthesis.conclusionQA;
      }
    }

    const durationMs = Date.now() - startedAt;
    saveAuditRunResult(runId, {
      status: 'completed',
      targetUrl: config.targetUrl,
      repoPath: config.repoPath,
      rubricId: config.rubricId,
      rubricName: scoreResult.rubricName,
      overallScore: scoreResult.overallScore,
      rawWeightedScore: scoreResult.rawWeightedScore,
      scoredWeightTotal: scoreResult.scoredWeightTotal,
      overallGrade: scoreResult.overallGrade,
      readinessStatus: scoreResult.readinessStatus,
      confirmedBugsCount: scoreResult.confirmedBugsCount,
      potentialBugsCount: scoreResult.potentialBugsCount,
      findingsCount: scoreResult.findingsCount,
      categoryScores: scoreResult.categoryScores,
      findings,
      screenshots,
      responsiveMatrix,
      featureInventory,
      testCases,
      testSuiteSummary,
      performanceMetrics,
      codeSummary,
      databaseAudit,
      securityStrengths,
      missingFeatures,
      auditLimitations,
      conclusionQA,
      executiveSummary,
      roadmap,
      aiSynthesis,
      durationMs,
      completedAt: new Date().toISOString(),
    });

    progressBus.emit({
      type: 'complete',
      runId,
      timestamp: new Date().toISOString(),
      percent: 100,
      status: 'completed',
      message: `Deep Audit selesai (${(durationMs / 1000).toFixed(1)}s). Skor: ${scoreResult.overallScore}/100 (${scoreResult.overallGrade}) — ${scoreResult.readinessStatus}.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const durationMs = Date.now() - startedAt;
    markAuditRunFailed(runId, msg, durationMs);
    progressBus.emit({
      type: 'error',
      runId,
      timestamp: new Date().toISOString(),
      status: 'failed',
      message: `Audit gagal: ${msg}`,
    });
  } finally {
    preparedRepo?.cleanup();
  }
}
