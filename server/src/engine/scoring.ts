import {
  ALL_AUDIT_CATEGORIES,
  CATEGORY_LABELS,
  SCORING_RUBRICS,
  type AuditCategory,
  type AuditModulesConfig,
  type CategoryScore,
  type CodeAuditSummary,
  type ConclusionQA,
  type DatabaseAuditSummary,
  type FeatureInventory,
  type Finding,
  type Grade,
  type MissingFeatureItem,
  type Priority,
  type ReadinessStatus,
  type RoadmapItem,
  type SecurityStrength,
  type Severity,
  type TestCaseResult,
  type TestSuiteSummary,
} from '../../../shared/types.js';

const SEVERITY_DEDUCTION: Record<Severity, number> = {
  critical: 28,
  high: 14,
  medium: 6,
  low: 2,
  info: 0,
};

export function scoreToGrade(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 55) return 'D';
  return 'F';
}

export function resolveRubricWeights(
  rubricId: string,
  customWeights?: Record<AuditCategory, number>,
): { rubricName: string; weights: Record<AuditCategory, number> } {
  if (rubricId === 'custom' && customWeights) {
    return { rubricName: 'Custom Rubric (10 Dimensi)', weights: customWeights };
  }
  const preset = SCORING_RUBRICS.find((r) => r.id === rubricId) ?? SCORING_RUBRICS[0];
  return { rubricName: preset.name, weights: preset.weights };
}

export interface ScoringContext {
  findings: Finding[];
  modules: AuditModulesConfig;
  hasUrl: boolean;
  hasRepo: boolean;
  rubricId: string;
  customWeights?: Record<AuditCategory, number>;
  featureInventory?: FeatureInventory;
  testCases?: TestCaseResult[];
  testSuiteSummary?: TestSuiteSummary;
  databaseAudit?: DatabaseAuditSummary;
  securityStrengths?: SecurityStrength[];
  codeSummary?: CodeAuditSummary;
  aiDeepCodeRan?: boolean;
}

export function computeScores(ctx: ScoringContext): {
  rubricName: string;
  overallScore: number;
  rawWeightedScore: number;
  scoredWeightTotal: number;
  overallGrade: Grade;
  readinessStatus: ReadinessStatus;
  categoryScores: CategoryScore[];
  findingsCount: Record<Severity, number>;
  confirmedBugsCount: number;
  potentialBugsCount: number;
} {
  const { rubricName, weights } = resolveRubricWeights(ctx.rubricId, ctx.customWeights);

  const findingsCount: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  let confirmedBugsCount = 0;
  let potentialBugsCount = 0;

  for (const f of ctx.findings) {
    findingsCount[f.severity]++;
    if (f.severity !== 'info') {
      if (f.verificationStatus === 'confirmed') confirmedBugsCount++;
      else potentialBugsCount++;
    }
  }

  const isDimensionApplicable = (cat: AuditCategory): boolean => {
    switch (cat) {
      case 'functional':
        return (ctx.modules.functional && ctx.hasUrl) || (ctx.modules.runTestSuite && ctx.hasRepo);
      case 'features':
        return (ctx.modules.functional && ctx.hasUrl) || (ctx.modules.codeQuality && ctx.hasRepo);
      case 'uiDesign':
        return ctx.modules.uiux && ctx.hasUrl;
      case 'ux':
        return (ctx.modules.uiux || ctx.modules.accessibility) && ctx.hasUrl;
      case 'responsive':
        return ctx.modules.uiux && ctx.hasUrl;
      case 'performance':
        return ctx.modules.performance && ctx.hasUrl;
      case 'security':
        return ctx.modules.security && (ctx.hasUrl || ctx.hasRepo);
      case 'codeQuality':
        return ctx.modules.codeQuality && ctx.hasRepo;
      case 'database':
        return ctx.modules.databaseAudit && ctx.hasRepo && Boolean(ctx.databaseAudit);
      case 'businessLogic':
        return (
          (ctx.modules.functional && ctx.hasUrl) ||
          (ctx.modules.codeQuality && ctx.hasRepo)
        );
      default:
        return false;
    }
  };

  const testCases = ctx.testCases ?? [];
  const passedTc = testCases.filter((t) => t.status === 'PASS').length;
  const failedTc = testCases.filter((t) => t.status === 'FAIL').length;

  const featureItems = ctx.featureInventory?.items ?? [];
  const workingFeatures = featureItems.filter((i) => i.status === 'WORKING').length;
  const brokenFeatures = featureItems.filter((i) => i.status === 'BROKEN').length;
  const partialFeatures = featureItems.filter(
    (i) => i.status === 'PARTIAL' || i.status === 'PLACEHOLDER',
  ).length;

  const categoryScores: CategoryScore[] = ALL_AUDIT_CATEGORIES.map((category) => {
    const weight = weights[category] ?? 0;
    const enabled = isDimensionApplicable(category) && weight > 0;
    const catFindings = ctx.findings.filter((f) => f.category === category);
    const counts: Record<Severity, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    };

    let penalty = 0;
    let confirmedCritical = 0;
    for (const f of catFindings) {
      counts[f.severity]++;
      const mult = f.verificationStatus === 'confirmed' ? 1 : 0.7;
      penalty += SEVERITY_DEDUCTION[f.severity] * mult;
      if (f.severity === 'critical' && f.verificationStatus === 'confirmed') confirmedCritical++;
    }

    if (!enabled) {
      return {
        category,
        label: CATEGORY_LABELS[category],
        score: 0,
        weightedScore: 0,
        grade: 'F',
        weight,
        enabled: false,
        status: 'N/A',
        rationale: 'Dimensi tidak aktif atau sumber data belum tersedia (N/A — bobot dinormalisasi).',
        counts,
      };
    }

    let score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
    let rationale = '';

    // Strict domain-specific scoring adjustments (prevents fake 95-100 scores!)
    if (category === 'functional') {
      if (ctx.testSuiteSummary?.executed && ctx.testSuiteSummary.total > 0) {
        const suitePassRatio = ctx.testSuiteSummary.passed / ctx.testSuiteSummary.total;
        const suiteScore = Math.round(suitePassRatio * 100);
        score = Math.min(score, Math.round(score * 0.55 + suiteScore * 0.45));
        rationale = `Test suite ${ctx.testSuiteSummary.passed}/${ctx.testSuiteSummary.total} PASS; ${passedTc} runtime TC PASS, ${failedTc} FAIL.`;
      } else {
        if (ctx.hasRepo && !ctx.testSuiteSummary?.detected) {
          score = Math.min(score, 82); // Cannot get A+ functional score with zero automated tests!
        }
        if (passedTc + failedTc > 0) {
          const tcRatio = Math.round((passedTc / (passedTc + failedTc)) * 100);
          score = Math.min(score, Math.round(score * 0.65 + tcRatio * 0.35));
        }
        rationale = `${passedTc} test case PASS, ${failedTc} FAIL${ctx.hasRepo && !ctx.testSuiteSummary?.detected ? ' (tanpa automated test suite proyek)' : ''}.`;
      }
      if (confirmedCritical > 0) score = Math.min(score, 58);
    } else if (category === 'features') {
      if (featureItems.length > 0) {
        const effectiveWorking = workingFeatures + partialFeatures * 0.5;
        const featRatio = Math.round((effectiveWorking / featureItems.length) * 100);
        score = Math.min(score, Math.round(score * 0.5 + featRatio * 0.5));
        rationale = `${workingFeatures}/${featureItems.length} fitur WORKING, ${partialFeatures} PARTIAL/PLACEHOLDER, ${brokenFeatures} BROKEN.`;
      } else {
        rationale = `${counts.critical + counts.high + counts.medium} catatan kelengkapan fitur.`;
      }
    } else if (category === 'security') {
      if (confirmedCritical > 0) score = Math.min(score, 52);
      const strengthCount = ctx.securityStrengths?.length ?? 0;
      rationale = `${counts.critical} Critical, ${counts.high} High, ${counts.medium} Medium · ${strengthCount} kontrol keamanan terverifikasi kuat.`;
    } else if (category === 'database') {
      const tblCount = ctx.databaseAudit?.tables.length ?? 0;
      const sdRisks = ctx.databaseAudit?.softDeleteRisks.length ?? 0;
      if (sdRisks > 0) score = Math.min(score, 55);
      rationale = `${tblCount} tabel teraudit (${ctx.databaseAudit?.engine})${sdRisks > 0 ? `, ${sdRisks} risiko SoftDeletes null-pointer!` : ''}.`;
    } else if (category === 'businessLogic') {
      if (!ctx.aiDeepCodeRan && counts.critical + counts.high + counts.medium === 0) {
        // Without deep AI reading code, we can't certify 100% business logic perfection
        score = Math.min(score, 85);
        rationale = 'Dicek secara deterministik (aktifkan Hybrid AI untuk audit logika bisnis mendalam lintas file).';
      } else {
        rationale = `${counts.critical + counts.high + counts.medium} anomali alur bisnis/logika terdeteksi.`;
      }
    } else if (category === 'codeQuality') {
      const files = ctx.codeSummary?.totalFiles ?? 0;
      rationale = `${files} file kode dianalisis (${counts.high} High, ${counts.medium} Medium, ${counts.low} Low).`;
    } else if (category === 'responsive') {
      rationale =
        counts.high + counts.medium === 0
          ? '5 breakpoint (1920px–320px) bebas horizontal overflow.'
          : `${counts.high + counts.medium} masalah overflow/viewport terdeteksi.`;
    } else if (category === 'uiDesign') {
      rationale =
        counts.high + counts.medium + counts.low === 0
          ? 'Kontras, visual media, dan keterbacaan tipografi baik.'
          : `${counts.high + counts.medium + counts.low} catatan kontras/gambar/tipografi.`;
    } else if (category === 'ux') {
      rationale =
        counts.critical + counts.high + counts.medium === 0
          ? 'Standar usability & aksesibilitas WCAG 2.1 baik.'
          : `${counts.critical + counts.high + counts.medium} temuan WCAG & usability.`;
    } else if (category === 'performance') {
      rationale =
        counts.high + counts.medium === 0
          ? 'Web Vitals, bobot aset, dan SEO dasar sehat.'
          : `${counts.high + counts.medium} bottleneck performa/SEO ditemukan.`;
    }

    score = Math.max(0, Math.min(100, score));
    const weightedScore = Number(((score / 100) * weight).toFixed(2));

    return {
      category,
      label: CATEGORY_LABELS[category],
      score,
      weightedScore,
      grade: scoreToGrade(score),
      weight,
      enabled: true,
      status: 'SCORED',
      rationale,
      counts,
    };
  });

  const scoredCats = categoryScores.filter((c) => c.status === 'SCORED');
  const scoredWeightTotal = scoredCats.reduce((sum, c) => sum + c.weight, 0);
  const rawWeightedScore = Number(
    scoredCats.reduce((sum, c) => sum + c.weightedScore, 0).toFixed(2),
  );

  const overallScore =
    scoredWeightTotal > 0
      ? Number(((rawWeightedScore / scoredWeightTotal) * 100).toFixed(1))
      : 0;

  const confirmedCriticalTotal = ctx.findings.filter(
    (f) => f.severity === 'critical' && f.verificationStatus === 'confirmed',
  ).length;

  let readinessStatus: ReadinessStatus = 'NOT READY FOR PRODUCTION';
  if (overallScore >= 85 && confirmedCriticalTotal === 0 && failedTc === 0 && brokenFeatures === 0) {
    readinessStatus = 'PRODUCTION-READY';
  } else if (overallScore >= 75 && confirmedCriticalTotal === 0) {
    readinessStatus = 'NEEDS POLISH';
  }

  return {
    rubricName,
    overallScore,
    rawWeightedScore,
    scoredWeightTotal,
    overallGrade: scoreToGrade(overallScore),
    readinessStatus,
    categoryScores,
    findingsCount,
    confirmedBugsCount,
    potentialBugsCount,
  };
}

export function buildDeterministicRoadmap(findings: Finding[]): RoadmapItem[] {
  const priorityOrder: Priority[] = ['P0', 'P1', 'P2', 'P3'];
  const grouped = new Map<string, { finding: Finding; count: number }>();

  for (const f of findings) {
    if (f.severity === 'info') continue;
    const key = `${f.priority}|${f.category}|${f.title.replace(/\d+/g, '#')}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.count++;
    } else {
      grouped.set(key, { finding: f, count: 1 });
    }
  }

  const impactMap: Record<Priority, string> = {
    P0: 'Kritis — Blocker produksi/demo, wajib diperbaiki segera.',
    P1: 'Tinggi — Berdampak langsung ke fungsionalitas inti, keamanan, atau integritas data.',
    P2: 'Menengah — Meningkatkan kualitas UX, performa, dan kepatuhan standar web.',
    P3: 'Rendah — Pemolesan akhir & maintainability jangka panjang.',
  };

  return Array.from(grouped.values())
    .sort((a, b) => priorityOrder.indexOf(a.finding.priority) - priorityOrder.indexOf(b.finding.priority))
    .slice(0, 15)
    .map(({ finding, count }) => ({
      priority: finding.priority,
      title: finding.title,
      category: finding.category,
      impact: impactMap[finding.priority],
      action: finding.recommendation,
      relatedCount: count,
    }));
}

export function buildDeterministicMissingFeatures(
  ctx: ScoringContext,
): MissingFeatureItem[] {
  const items: MissingFeatureItem[] = [];

  if (ctx.hasRepo && !ctx.testSuiteSummary?.detected) {
    items.push({
      tier: 'WAJIB',
      title: 'Automated Feature & Unit Test Suite',
      reason: 'Belum ada automated test suite (PHPUnit / Vitest / Jest) untuk memverifikasi alur auth, RBAC, dan transaksi inti secara konsisten.',
    });
  }
  if (ctx.findings.some((f) => /storage:link/i.test(f.title))) {
    items.push({
      tier: 'WAJIB',
      title: 'Konfigurasi Public Storage Symlink',
      reason: 'Symlink `public/storage` belum tersedia sehingga media upload tidak dapat diakses.',
    });
  }
  if (ctx.findings.some((f) => /csrf-token/i.test(f.title))) {
    items.push({
      tier: 'WAJIB',
      title: 'Meta CSRF Token pada Master Layout',
      reason: 'Request AJAX/fetch akan terus gagal HTTP 419 tanpa tag `<meta name="csrf-token">`.',
    });
  }
  if (ctx.findings.some((f) => /Content-Security-Policy/i.test(f.title))) {
    items.push({
      tier: 'REKOMENDASI',
      title: 'HTTP Security Headers Hardening (CSP, HSTS, X-Frame-Options)',
      reason: 'Menambahkan lapisan pertahanan standar industri terhadap XSS & clickjacking.',
    });
  }
  if (ctx.findings.some((f) => /OpenGraph/i.test(f.title))) {
    items.push({
      tier: 'OPSIONAL',
      title: 'Metadata OpenGraph & Social Preview',
      reason: 'Meningkatkan tampilan saat tautan website dibagikan di WhatsApp/LinkedIn/sosial media.',
    });
  }
  if (ctx.findings.some((f) => /Placeholder|Dummy/i.test(f.title))) {
    items.push({
      tier: 'WAJIB',
      title: 'Penggantian Data Dummy / Placeholder dengan Integrasi Dinamis',
      reason: 'Masih terdapat elemen placeholder/link hardcoded yang perlu diganti sebelum presentasi/rilis.',
    });
  }

  return items;
}

export function buildAuditLimitations(ctx: ScoringContext): string[] {
  const notes: string[] = [];
  if (!ctx.hasRepo) {
    notes.push('Audit dilakukan secara Black-Box (URL saja) tanpa akses source code, sehingga dimensi Code Quality & Database bernilai N/A.');
  }
  if (!ctx.hasUrl) {
    notes.push('Audit dilakukan secara White-Box (Source Code saja) tanpa URL live, sehingga dimensi UI, UX, Responsive, dan Performance bernilai N/A.');
  }
  if (!ctx.aiDeepCodeRan) {
    notes.push('Mode Hybrid AI Deep Code Review tidak aktif; analisis logika bisnis lintas file hanya mencakup aturan deterministik. Aktifkan API Key Gemini/OpenAI di Pengaturan untuk inspeksi logika kode setara auditor manusia.');
  }
  if (ctx.hasUrl && (!ctx.testCases || !ctx.testCases.some((t) => t.group === 'rbac'))) {
    notes.push('Pengujian akses multi-role (RBAC bypass) tidak dijalankan penuh karena tidak ada rute admin/terproteksi atau akun role tambahan yang dikonfigurasi.');
  }
  if (ctx.testSuiteSummary?.blockedReason) {
    notes.push(`Test suite proyek tidak tereksekusi: ${ctx.testSuiteSummary.blockedReason}`);
  }
  notes.push('Audit bersifat Read-Only & non-destruktif terhadap data produksi/database; pengujian transaksi finansial riil atau penghapusan data permanen tidak dilakukan otomatis.');
  return notes;
}

export function buildDeterministicConclusionQA(
  projectName: string,
  scoreResult: ReturnType<typeof computeScores>,
  ctx: ScoringContext,
): ConclusionQA[] {
  const getCat = (c: AuditCategory) => scoreResult.categoryScores.find((x) => x.category === c);
  const func = getCat('functional');
  const sec = getCat('security');
  const resp = getCat('responsive');
  const db = getCat('database');
  const ui = getCat('uiDesign');
  const ux = getCat('ux');

  const topConfirmed = ctx.findings.filter(
    (f) => f.verificationStatus === 'confirmed' && (f.severity === 'critical' || f.severity === 'high'),
  );

  return [
    {
      question: `Apakah ${projectName} sudah layak dirilis ke produksi?`,
      verdict: scoreResult.readinessStatus,
      detail: `Skor ternormalisasi ${scoreResult.overallScore}/100 (Grade ${scoreResult.overallGrade}) dengan ${scoreResult.confirmedBugsCount} confirmed bugs (${scoreResult.findingsCount.critical} Critical, ${scoreResult.findingsCount.high} High).`,
    },
    {
      question: 'Bagaimana stabilitas fungsional & hasil pengujian otomatis?',
      verdict: func?.status === 'SCORED' ? `${func.score}/100 (${func.grade})` : 'N/A',
      detail: func?.rationale || 'Tidak diuji.',
    },
    {
      question: 'Apakah ada bug Critical atau High yang terkonfirmasi?',
      verdict: topConfirmed.length > 0 ? `ADA ${topConfirmed.length} BUG` : 'TIDAK ADA',
      detail:
        topConfirmed.length > 0
          ? topConfirmed
              .slice(0, 3)
              .map((b) => `${b.id}: ${b.title}`)
              .join(' | ')
          : 'Tidak ditemukan bug Critical atau High yang terkonfirmasi.',
    },
    {
      question: 'Bagaimana postur keamanan & kontrol akses (RBAC/CVE)?',
      verdict:
        sec?.status !== 'SCORED'
          ? 'N/A'
          : sec.counts.critical > 0
            ? 'KRITIS'
            : sec.score >= 85
              ? 'KUAT'
              : 'PERLU HARDENING',
      detail: sec?.rationale || 'Tidak diuji.',
    },
    {
      question: 'Apakah UI/UX & aksesibilitas sudah nyaman digunakan?',
      verdict:
        ui?.status === 'SCORED' && ux?.status === 'SCORED'
          ? `UI ${ui.score} / UX ${ux.score}`
          : 'N/A',
      detail: `${ui?.rationale || ''} ${ux?.rationale || ''}`.trim(),
    },
    {
      question: 'Apakah layout responsif di 5 ukuran layar (1920px s/d 320px)?',
      verdict:
        resp?.status !== 'SCORED'
          ? 'N/A'
          : resp.score >= 90
            ? 'YA, RAPI'
            : 'PERLU PERBAIKAN',
      detail: resp?.rationale || 'Tidak diuji.',
    },
    {
      question: 'Bagaimana integritas skema database & relasi?',
      verdict: db?.status === 'SCORED' ? `${db.score}/100 (${db.grade})` : 'N/A',
      detail: db?.rationale || 'Tidak ditemukan skema migrasi/Prisma di target.',
    },
    {
      question: 'Apa prioritas perbaikan (P0/P1) paling mendesak berikutnya?',
      verdict: topConfirmed.length > 0 ? 'SEGERA EKSEKUSI P0/P1' : 'POLISHING P2/P3',
      detail:
        topConfirmed.length > 0
          ? topConfirmed[0].recommendation
          : 'Lengkapi automated testing dan tingkatkan hardening header/performa.',
    },
  ];
}

export function buildDeterministicExecutiveSummary(
  projectName: string,
  scoreResult: ReturnType<typeof computeScores>,
): string {
  const scored = scoreResult.categoryScores.filter((c) => c.status === 'SCORED');
  const strongest = [...scored].sort((a, b) => b.score - a.score)[0];
  const weakest = [...scored].sort((a, b) => a.score - b.score)[0];

  const normNote =
    scoreResult.scoredWeightTotal < 100
      ? ` (ternormalisasi dari bobot aktif ${scoreResult.scoredWeightTotal}%: ${scoreResult.rawWeightedScore}/${scoreResult.scoredWeightTotal})`
      : '';

  const parts = [
    `Deep Audit pada proyek **${projectName}** menggunakan rubrik **${scoreResult.rubricName}** menghasilkan skor akhir **${scoreResult.overallScore}/100 (Grade ${scoreResult.overallGrade})**${normNote} dengan status **${scoreResult.readinessStatus}**.`,
    `Tercatat **${scoreResult.confirmedBugsCount} Confirmed Bugs** dan **${scoreResult.potentialBugsCount} Potential Risks** (${scoreResult.findingsCount.critical} Critical, ${scoreResult.findingsCount.high} High, ${scoreResult.findingsCount.medium} Medium, ${scoreResult.findingsCount.low} Low).`,
  ];

  if (strongest && weakest && strongest.category !== weakest.category) {
    parts.push(
      `Dimensi terkuat adalah **${strongest.label}** (${strongest.score}/100), sedangkan dimensi yang paling membutuhkan perbaikan adalah **${weakest.label}** (${weakest.score}/100).`,
    );
  }

  return parts.join(' ');
}
