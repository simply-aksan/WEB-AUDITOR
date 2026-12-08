import fs from 'node:fs';
import path from 'node:path';
import type { AuditRunDetail, Finding, Severity } from '../../../shared/types.js';
import { SCREENSHOTS_DIR } from '../db/database.js';

function esc(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSummaryHtml(text: string): string {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function gradeColor(score: number): string {
  if (score >= 85) return '#059669';
  if (score >= 70) return '#D97706';
  return '#DC2626';
}

function readinessStyle(status: string): string {
  if (status === 'PRODUCTION-READY') return 'background:#059669;color:#fff';
  if (status === 'NEEDS POLISH') return 'background:#D97706;color:#fff';
  return 'background:#DC2626;color:#fff';
}

function severityBadge(sev: Severity): string {
  const styles: Record<Severity, string> = {
    critical: 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA',
    high: 'background:#FFF7ED;color:#C2410C;border:1px solid #FED7AA',
    medium: 'background:#FEFCE8;color:#A16207;border:1px solid #FEF08A',
    low: 'background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE',
    info: 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1',
  };
  return `<span class="badge" style="${styles[sev]}">${esc(sev.toUpperCase())}</span>`;
}

function statusPill(status: string): string {
  const map: Record<string, string> = {
    PASS: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0',
    WORKING: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0',
    SEMPURNA: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0',
    KUAT: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0',
    BAIK: 'background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE',
    PARTIAL: 'background:#FEFCE8;color:#A16207;border:1px solid #FEF08A',
    PLACEHOLDER: 'background:#FFF7ED;color:#C2410C;border:1px solid #FED7AA',
    CATATAN: 'background:#FEFCE8;color:#A16207;border:1px solid #FEF08A',
    BLOCKED: 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1',
    NOT_TESTED: 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1',
    FAIL: 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA',
    BROKEN: 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA',
    BERMASALAH: 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA',
  };
  return `<span class="badge" style="${map[status] || 'background:#F1F5F9;color:#334155'}">${esc(status)}</span>`;
}

function loadScreenshotBase64(runId: string, filename: string): string | null {
  try {
    const filePath = path.join(SCREENSHOTS_DIR, path.basename(runId), path.basename(filename));
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function renderBugCard(f: Finding): string {
  const repro = f.reproductionSteps?.length
    ? `<div class="bug-row"><strong>Reproduksi:</strong><ol>${f.reproductionSteps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>`
    : '';
  return `
    <article class="finding-item" data-severity="${esc(f.severity)}" data-verification="${esc(f.verificationStatus)}">
      <div class="finding-badges">
        <span class="badge badge-dark">${esc(f.id)}</span>
        ${severityBadge(f.severity)}
        <span class="badge" style="${f.verificationStatus === 'confirmed' ? 'background:#0F172A;color:#fff' : 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1'}">${esc(f.verificationStatus.toUpperCase())}</span>
        <span class="badge badge-neutral">${esc(f.priority)}</span>
        <span class="badge badge-neutral">${esc(f.category)}</span>
        ${f.affectedRole ? `<span class="badge badge-neutral">Role: ${esc(f.affectedRole)}</span>` : ''}
      </div>
      <h3>${esc(f.title)}</h3>
      <p class="finding-desc"><strong>Masalah:</strong> ${esc(f.description)}</p>
      ${f.location ? `<div class="bug-row"><strong>Lokasi:</strong> <code>${esc(f.location)}</code></div>` : ''}
      ${repro}
      ${f.rootCause ? `<div class="bug-row"><strong>Penyebab:</strong> ${esc(f.rootCause)}</div>` : ''}
      ${
        f.expected || f.actual
          ? `<div class="ea-grid">
              ${f.expected ? `<div class="ea-box ea-ok"><strong>Seharusnya:</strong> ${esc(f.expected)}</div>` : ''}
              ${f.actual ? `<div class="ea-box ea-bad"><strong>Terjadi:</strong> ${esc(f.actual)}</div>` : ''}
            </div>`
          : ''
      }
      ${f.impact ? `<div class="bug-row"><strong>Dampak:</strong> ${esc(f.impact)}</div>` : ''}
      ${f.evidence ? `<pre class="evidence">${esc(f.evidence)}</pre>` : ''}
      <div class="finding-rec"><strong>Rekomendasi Perbaikan:</strong> ${esc(f.recommendation)}</div>
    </article>`;
}

export function generateStandaloneHtmlReport(run: AuditRunDetail, projectName: string): string {
  const auditDate = new Date(run.completedAt || run.createdAt).toLocaleString('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
  });

  const passedTests = run.testCases.filter((t) => t.status === 'PASS').length;
  const totalTests = run.testCases.length;
  const testPassPct = totalTests > 0 ? Math.round((passedTests / totalTests) * 100) : 0;

  const featItems = run.featureInventory?.items ?? [];
  const workingFeats = featItems.filter((i) => i.status === 'WORKING').length;
  const featPct = featItems.length > 0 ? Math.round((workingFeats / featItems.length) * 100) : 0;

  const confirmedBugs = run.findings.filter((f) => f.verificationStatus === 'confirmed' && f.severity !== 'info');
  const potentialBugs = run.findings.filter((f) => f.verificationStatus === 'potential' || f.severity === 'info');

  const scoringRows = run.categoryScores
    .map(
      (c) => `<tr>
        <td><strong>${esc(c.label)}</strong></td>
        <td class="mono">${c.weight}%</td>
        <td class="mono">${c.status === 'SCORED' ? `<strong style="color:${gradeColor(c.score)}">${c.score}/100</strong> (${esc(c.grade)})` : '<span class="muted">N/A</span>'}</td>
        <td class="mono">${c.status === 'SCORED' ? c.weightedScore.toFixed(2) : '—'}</td>
        <td class="muted">${esc(c.rationale)}</td>
      </tr>`,
    )
    .join('');

  const featureRows = featItems
    .map(
      (item, idx) => `<tr>
        <td class="mono">${idx + 1}</td>
        <td><code>${esc(item.module)}</code></td>
        <td><strong>${esc(item.name)}</strong><div class="muted">${esc(item.description)}</div></td>
        <td>${esc(item.role)}</td>
        <td>${statusPill(item.status)}</td>
        <td class="muted">${esc(item.notes || '—')}</td>
      </tr>`,
    )
    .join('');

  const testCaseRows = run.testCases
    .map(
      (tc) => `<tr>
        <td class="mono"><strong>${esc(tc.id)}</strong></td>
        <td>${esc(tc.name)}</td>
        <td class="muted">${esc(tc.steps)}</td>
        <td class="muted">${esc(tc.expected)}</td>
        <td>${esc(tc.actual)}</td>
        <td>${statusPill(tc.status)}</td>
      </tr>`,
    )
    .join('');

  const responsiveRows = run.responsiveMatrix
    .map(
      (r) => `<tr>
        <td><strong>${esc(r.label)}</strong></td>
        <td>${esc(r.deviceTarget)}</td>
        <td class="mono">${r.overflowPx > 0 ? `+${r.overflowPx}px` : '0px'}</td>
        <td>${esc(r.notes)}</td>
        <td>${statusPill(r.status)}</td>
      </tr>`,
    )
    .join('');

  const screenshotsHtml = run.screenshots
    .map((s) => {
      const dataUri = loadScreenshotBase64(run.id, s.filename);
      if (!dataUri) return '';
      return `<div class="shot-card">
        <div class="shot-meta">
          <strong>${esc(s.label || s.viewport.toUpperCase())}</strong> (${s.width}×${s.height})
          ${statusPill(s.overflowPx > 4 ? 'BERMASALAH' : 'SEMPURNA')}
        </div>
        <img src="${dataUri}" alt="Screenshot ${esc(s.viewport)}" loading="lazy" />
      </div>`;
    })
    .filter(Boolean)
    .join('\n');

  const dbRows = run.databaseAudit?.tables
    .map(
      (t) => `<tr>
        <td><code>${esc(t.name)}</code></td>
        <td class="mono">${t.columnsCount}</td>
        <td class="mono">${t.foreignKeysCount}</td>
        <td class="mono">${t.indexesCount}</td>
        <td>${t.hasSoftDeletes ? 'Ya' : 'Tidak'}</td>
        <td class="muted"><code>${esc(t.sourceFile)}</code></td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Laporan Audit &amp; QA — ${esc(projectName)}</title>
  <style>
    :root { --bg:#F8FAFC; --card:#FFFFFF; --ink:#0F172A; --muted:#64748B; --line:#E2E8F0; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:Inter,system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); line-height:1.58; }
    .wrap { max-width:1120px; margin:0 auto; padding:28px 20px 64px; }
    .hero { background:#0F172A; color:#F8FAFC; border-radius:16px; padding:28px 32px; display:flex; flex-wrap:wrap; justify-content:space-between; gap:24px; align-items:center; }
    .hero h1 { margin:6px 0 8px; font-size:28px; letter-spacing:-0.02em; }
    .hero-meta { font-size:12.5px; color:#94A3B8; display:flex; flex-wrap:wrap; gap:12px; align-items:center; }
    .verdict-pill { display:inline-block; padding:4px 12px; border-radius:999px; font-size:11px; font-weight:700; letter-spacing:0.05em; }
    .hero-score { text-align:center; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:16px 26px; min-width:165px; }
    .hero-score .big { font-size:40px; font-weight:800; line-height:1; }
    .hero-score .sub { font-size:11.5px; color:#CBD5E1; margin-top:6px; letter-spacing:0.05em; text-transform:uppercase; }
    .toc { display:flex; flex-wrap:wrap; gap:8px; margin-top:16px; background:#fff; border:1px solid var(--line); border-radius:12px; padding:12px 16px; font-size:12px; }
    .toc a { color:#334155; text-decoration:none; padding:4px 10px; border-radius:6px; background:#F8FAFC; border:1px solid #E2E8F0; font-weight:600; }
    .toc a:hover { background:#0F172A; color:#fff; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:14px; margin-top:18px; }
    .kpi { background:#fff; border:1px solid var(--line); border-radius:14px; padding:16px 18px; }
    .kpi .k-lbl { font-size:12px; color:var(--muted); font-weight:600; }
    .kpi .k-val { font-size:26px; font-weight:800; margin-top:4px; }
    .kpi .k-sub { font-size:12px; color:var(--muted); margin-top:2px; }
    .section { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:24px; margin-top:18px; }
    .section h2 { margin:0 0 14px; font-size:18px; letter-spacing:-0.01em; border-bottom:1px solid var(--line); padding-bottom:10px; }
    .section h3 { margin:12px 0 6px; font-size:15px; }
    .kv-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:12px; }
    .kv { border:1px solid var(--line); border-radius:10px; padding:12px 14px; background:#FAFAFA; }
    .kv span { display:block; font-size:12px; color:var(--muted); }
    .kv strong { font-size:16px; }
    .shots-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:16px; margin-top:16px; }
    .shot-card { border:1px solid var(--line); border-radius:12px; overflow:hidden; background:#FAFAFA; }
    .shot-meta { padding:10px 14px; display:flex; justify-content:space-between; align-items:center; font-size:13px; border-bottom:1px solid var(--line); }
    .shot-card img { display:block; width:100%; height:auto; }
    .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; }
    .badge-neutral { background:#F1F5F9; color:#334155; border:1px solid #E2E8F0; }
    .badge-dark { background:#0F172A; color:#fff; }
    .filters { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px; }
    .filter-btn { border:1px solid var(--line); background:#fff; padding:6px 12px; border-radius:8px; font-size:12px; font-weight:600; cursor:pointer; }
    .filter-btn.active { background:#0F172A; color:#fff; border-color:#0F172A; }
    .finding-item { border:1px solid var(--line); border-radius:12px; padding:16px; margin-bottom:12px; background:#fff; }
    .finding-badges { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
    .finding-desc { margin:6px 0 8px; font-size:13.5px; color:#334155; }
    .bug-row { font-size:13px; color:#334155; margin:6px 0; }
    .bug-row ol { margin:4px 0 0; padding-left:20px; }
    .ea-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:10px; margin:8px 0; }
    .ea-box { padding:8px 12px; border-radius:8px; font-size:12.5px; }
    .ea-ok { background:#ECFDF5; border:1px solid #A7F3D0; color:#065F46; }
    .ea-bad { background:#FEF2F2; border:1px solid #FECACA; color:#991B1B; }
    .finding-rec { font-size:13px; background:#F8FAFC; border-left:3px solid #0F172A; padding:8px 12px; border-radius:4px; margin-top:8px; }
    pre.evidence { background:#0F172A; color:#E2E8F0; padding:10px 12px; border-radius:8px; font-size:12px; overflow:auto; margin:8px 0; }
    .table { width:100%; border-collapse:collapse; font-size:13px; }
    .table th, .table td { text-align:left; padding:9px 11px; border-bottom:1px solid var(--line); vertical-align:top; }
    .table th { background:#F8FAFC; font-weight:600; color:#475569; }
    .mono { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12.5px; }
    code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; background:#F1F5F9; padding:1px 5px; border-radius:4px; word-break:break-all; }
    .muted { color:var(--muted); font-size:12.5px; }
    .empty-box { padding:20px; text-align:center; color:#047857; background:#ECFDF5; border-radius:10px; border:1px solid #A7F3D0; font-size:13.5px; }
    .footer { text-align:center; margin-top:32px; font-size:12px; color:var(--muted); }
    @media print { .filters, .toc { display:none; } body { background:#fff; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <div>
        <div class="hero-meta">
          <span>LAPORAN AUDIT &amp; QA KOMPREHENSIF</span>
          <span class="verdict-pill" style="${readinessStyle(run.readinessStatus)}">${esc(run.readinessStatus)}</span>
        </div>
        <h1>${esc(projectName)}</h1>
        <div class="hero-meta">
          <span>Rubrik: ${esc(run.rubricName)}</span>
          ${run.targetUrl ? `<span>• URL: ${esc(run.targetUrl)}</span>` : ''}
          ${run.repoPath ? `<span>• Source: ${esc(run.repoPath)}</span>` : ''}
          <span>• Tanggal: ${esc(auditDate)}</span>
          <span>• Durasi: ${(run.durationMs / 1000).toFixed(1)}s</span>
        </div>
      </div>
      <div class="hero-score">
        <div class="big" style="color:${gradeColor(run.overallScore)}">${run.overallScore}</div>
        <div class="sub">GRADE ${esc(run.overallGrade)} · / 100</div>
      </div>
    </header>

    <nav class="toc">
      <a href="#sec-a">A. Summary &amp; Scoring</a>
      <a href="#sec-b">B. Feature Inventory</a>
      <a href="#sec-c">C. Test Results</a>
      <a href="#sec-d">D. Bug Report</a>
      <a href="#sec-e">E. Responsive</a>
      <a href="#sec-f">F. Performance</a>
      <a href="#sec-g">G. Security</a>
      <a href="#sec-h">H. Database</a>
      <a href="#sec-i">I. Code Quality</a>
      <a href="#sec-j">J. Missing Features</a>
      <a href="#sec-k">K. Roadmap</a>
      <a href="#sec-m">M. Kesimpulan Q&amp;A</a>
    </nav>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="k-lbl">Skor Akhir Ternormalisasi</div>
        <div class="k-val" style="color:${gradeColor(run.overallScore)}">${run.overallScore} / 100</div>
        <div class="k-sub">${esc(run.readinessStatus)} (Grade ${esc(run.overallGrade)})</div>
      </div>
      <div class="kpi">
        <div class="k-lbl">Automated &amp; Functional Tests</div>
        <div class="k-val">${passedTests} / ${totalTests}</div>
        <div class="k-sub">${testPassPct}% Pass${run.testSuiteSummary?.executed ? ` · Suite ${run.testSuiteSummary.passed}/${run.testSuiteSummary.total}` : ''}</div>
      </div>
      <div class="kpi">
        <div class="k-lbl">Fitur Berfungsi Penuh</div>
        <div class="k-val">${workingFeats} / ${featItems.length}</div>
        <div class="k-sub">${featPct}% Working</div>
      </div>
      <div class="kpi">
        <div class="k-lbl">Bug Terkonfirmasi / Potensial</div>
        <div class="k-val">${run.confirmedBugsCount} <span class="muted" style="font-size:15px">/ ${run.potentialBugsCount} pot.</span></div>
        <div class="k-sub">C:${run.findingsCount.critical} · H:${run.findingsCount.high} · M:${run.findingsCount.medium} · L:${run.findingsCount.low}</div>
      </div>
    </div>

    <section class="section" id="sec-a">
      <h2>A. Executive Summary &amp; Tabel Skoring 10 Dimensi</h2>
      <p>${formatSummaryHtml(run.executiveSummary)}</p>
      <table class="table">
        <thead><tr><th>Dimensi Penilaian</th><th>Bobot</th><th>Skor</th><th>Poin</th><th>Dasar Evaluasi</th></tr></thead>
        <tbody>
          ${scoringRows}
          <tr style="background:#F8FAFC;font-weight:700">
            <td>TOTAL TERNORMALISASI</td>
            <td class="mono">${run.scoredWeightTotal ?? 100}% aktif</td>
            <td class="mono" style="color:${gradeColor(run.overallScore)}">${run.overallScore}/100 (${esc(run.overallGrade)})</td>
            <td class="mono">${run.rawWeightedScore !== undefined ? `${run.rawWeightedScore} / ${run.scoredWeightTotal}` : '—'}</td>
            <td>Status: ${esc(run.readinessStatus)}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="section" id="sec-b">
      <h2>B. Feature Inventory (${featItems.length} Modul/Fitur)</h2>
      ${
        featItems.length > 0
          ? `<table class="table">
              <thead><tr><th>No</th><th>Modul / Rute</th><th>Fitur</th><th>Role</th><th>Status</th><th>Catatan</th></tr></thead>
              <tbody>${featureRows}</tbody>
            </table>`
          : `<p class="muted">Tidak ada data inventaris halaman (audit tanpa URL target).</p>`
      }
    </section>

    <section class="section" id="sec-c">
      <h2>C. Hasil Pengujian Otomatis &amp; Fungsional (${run.testCases.length} Test Cases)</h2>
      ${
        run.testSuiteSummary?.detected
          ? `<p class="muted">Test Suite Proyek: <strong>${esc(run.testSuiteSummary.runner)}</strong> — ${run.testSuiteSummary.executed ? `${run.testSuiteSummary.passed}/${run.testSuiteSummary.total} PASS, ${run.testSuiteSummary.failed} FAIL` : esc(run.testSuiteSummary.blockedReason || 'Belum dijalankan')}</p>`
          : ''
      }
      ${
        run.testCases.length > 0
          ? `<table class="table">
              <thead><tr><th>ID</th><th>Test Case</th><th>Langkah</th><th>Expected</th><th>Actual</th><th>Status</th></tr></thead>
              <tbody>${testCaseRows}</tbody>
            </table>`
          : `<p class="muted">Belum ada test case runtime yang dijalankan.</p>`
      }
    </section>

    <section class="section" id="sec-d">
      <h2>D. Bug Report &amp; Temuan Teknis (${run.findings.length})</h2>
      <div class="filters">
        <button class="filter-btn active" onclick="filterFindings('all', this)">Semua (${run.findings.length})</button>
        <button class="filter-btn" onclick="filterFindings('confirmed', this)">Confirmed (${confirmedBugs.length})</button>
        <button class="filter-btn" onclick="filterFindings('critical', this)">Critical (${run.findingsCount.critical})</button>
        <button class="filter-btn" onclick="filterFindings('high', this)">High (${run.findingsCount.high})</button>
        <button class="filter-btn" onclick="filterFindings('medium', this)">Medium (${run.findingsCount.medium})</button>
        <button class="filter-btn" onclick="filterFindings('low', this)">Low (${run.findingsCount.low})</button>
      </div>
      <h3>1. Confirmed Bugs (${confirmedBugs.length})</h3>
      ${confirmedBugs.length === 0 ? `<div class="empty-box">Tidak ada Confirmed Bug yang terdeteksi.</div>` : confirmedBugs.map(renderBugCard).join('\n')}
      ${potentialBugs.length > 0 ? `<h3>2. Potential Risks &amp; Catatan Informasi (${potentialBugs.length})</h3>${potentialBugs.map(renderBugCard).join('\n')}` : ''}
    </section>

    <section class="section" id="sec-e">
      <h2>E. Responsive Testing (5 Breakpoint: 1920px – 320px)</h2>
      ${
        run.responsiveMatrix.length > 0
          ? `<table class="table">
              <thead><tr><th>Ukuran Layar</th><th>Target Perangkat</th><th>Overflow</th><th>Evaluasi Layout</th><th>Status</th></tr></thead>
              <tbody>${responsiveRows}</tbody>
            </table>`
          : `<p class="muted">Responsive testing tidak dijalankan (tidak ada URL target).</p>`
      }
      ${screenshotsHtml ? `<div class="shots-grid">${screenshotsHtml}</div>` : ''}
    </section>

    <section class="section" id="sec-f">
      <h2>F. Performance &amp; Core Web Vitals</h2>
      ${
        run.performanceMetrics
          ? `<div class="kv-grid">
              <div class="kv"><span>TTFB</span><strong>${run.performanceMetrics.ttfbMs ?? '—'} ms</strong></div>
              <div class="kv"><span>FCP</span><strong>${run.performanceMetrics.fcpMs ?? '—'} ms</strong></div>
              <div class="kv"><span>LCP</span><strong>${run.performanceMetrics.lcpMs ?? '—'} ms</strong></div>
              <div class="kv"><span>CLS</span><strong>${run.performanceMetrics.cls ?? '—'}</strong></div>
              <div class="kv"><span>Total Requests</span><strong>${run.performanceMetrics.totalRequests}</strong></div>
              <div class="kv"><span>Transfer Size</span><strong>${run.performanceMetrics.totalTransferKb} KB</strong></div>
            </div>`
          : `<p class="muted">Data performa runtime tidak tersedia.</p>`
      }
    </section>

    <section class="section" id="sec-g">
      <h2>G. Security &amp; Access Control Audit</h2>
      ${
        run.securityStrengths.length > 0
          ? `<h3>Temuan Positif (Security Strengths)</h3>
            <table class="table">
              <thead><tr><th>Area</th><th>Penjelasan</th><th>Status</th></tr></thead>
              <tbody>${run.securityStrengths.map((s) => `<tr><td><strong>${esc(s.area)}</strong></td><td>${esc(s.detail)}</td><td>${statusPill(s.status)}</td></tr>`).join('')}</tbody>
            </table>`
          : `<p class="muted">Belum ada kontrol keamanan kuat yang terverifikasi secara otomatis.</p>`
      }
    </section>

    <section class="section" id="sec-h">
      <h2>H. Database &amp; Integrity Audit</h2>
      ${
        run.databaseAudit
          ? `<p class="muted">Engine Skema: <strong>${esc(run.databaseAudit.engine)}</strong> · ${run.databaseAudit.tables.length} tabel · ${run.databaseAudit.softDeleteRisks.length} risiko SoftDeletes</p>
            <table class="table">
              <thead><tr><th>Tabel</th><th>Kolom</th><th>FK</th><th>Index</th><th>SoftDeletes</th><th>File</th></tr></thead>
              <tbody>${dbRows}</tbody>
            </table>`
          : `<p class="muted">Tidak ditemukan skema migrasi / Prisma / SQL DDL pada target.</p>`
      }
    </section>

    <section class="section" id="sec-i">
      <h2>I. Code Quality &amp; Architecture Summary</h2>
      ${
        run.codeSummary
          ? `<div class="kv-grid">
              <div class="kv"><span>Sumber</span><strong>${esc(run.codeSummary.sourceType.toUpperCase())}</strong></div>
              <div class="kv"><span>Total File</span><strong>${run.codeSummary.totalFiles}</strong></div>
              <div class="kv"><span>Total Baris</span><strong>${run.codeSummary.totalLines.toLocaleString('id-ID')}</strong></div>
              <div class="kv"><span>Rute Terdeteksi</span><strong>${run.codeSummary.routesCount ?? 0}</strong></div>
              <div class="kv"><span>Tech Stack</span><strong>${esc(run.codeSummary.detectedStack.join(', ') || '—')}</strong></div>
            </div>`
          : `<p class="muted">Audit source code tidak dijalankan.</p>`
      }
    </section>

    <section class="section" id="sec-j">
      <h2>J. Missing Features &amp; Deep AI Analysis</h2>
      ${
        run.missingFeatures.length > 0
          ? `<table class="table">
              <thead><tr><th>Tingkat</th><th>Fitur / Aspek</th><th>Alasan</th></tr></thead>
              <tbody>${run.missingFeatures.map((m) => `<tr><td><span class="badge badge-dark">${esc(m.tier)}</span></td><td><strong>${esc(m.title)}</strong></td><td>${esc(m.reason)}</td></tr>`).join('')}</tbody>
            </table>`
          : `<p class="muted">Tidak ada kekurangan fitur wajib yang tercatat.</p>`
      }
      ${
        run.aiSynthesis
          ? `<h3>AI Deep Analysis (${esc(run.aiSynthesis.provider)} · ${esc(run.aiSynthesis.model)})</h3>
             ${run.aiSynthesis.inspectedFiles?.length ? `<p class="muted">File kode yang dibaca AI: <code>${esc(run.aiSynthesis.inspectedFiles.join(', '))}</code></p>` : ''}
             <ul>${run.aiSynthesis.uxCritique.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
          : ''
      }
    </section>

    <section class="section" id="sec-k">
      <h2>K. Priority Improvement Roadmap</h2>
      ${
        run.roadmap.length > 0
          ? `<table class="table">
              <thead><tr><th>Prioritas</th><th>Masalah</th><th>Kategori</th><th>Tindakan Perbaikan</th></tr></thead>
              <tbody>${run.roadmap.map((r) => `<tr><td><span class="badge badge-dark">${esc(r.priority)}</span></td><td><strong>${esc(r.title)}</strong></td><td>${esc(r.category)}</td><td>${esc(r.action)}</td></tr>`).join('')}</tbody>
            </table>`
          : `<p class="muted">Tidak ada item perbaikan prioritas tinggi.</p>`
      }
    </section>

    <section class="section" id="sec-l">
      <h2>L. Audit Limitations (Batasan Pengujian)</h2>
      <ul>${run.auditLimitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    </section>

    <section class="section" id="sec-m">
      <h2>M. Kesimpulan &amp; Penilaian Akhir (Q&amp;A)</h2>
      <table class="table">
        <thead><tr><th>Pertanyaan Evaluasi</th><th>Verdict</th><th>Penjelasan</th></tr></thead>
        <tbody>${run.conclusionQA.map((q) => `<tr><td><strong>${esc(q.question)}</strong></td><td><span class="badge badge-dark">${esc(q.verdict)}</span></td><td>${esc(q.detail)}</td></tr>`).join('')}</tbody>
      </table>
    </section>

    <footer class="footer">
      Generated by <strong>Web Auditor</strong> · Made by <strong>Aksan Zulkarnain</strong> · Run ID: ${esc(run.id)}
    </footer>
  </div>
  <script>
    function filterFindings(mode, btn) {
      document.querySelectorAll('.filter-btn').forEach(function(b){ b.classList.remove('active'); });
      btn.classList.add('active');
      document.querySelectorAll('.finding-item').forEach(function(el){
        if (mode === 'all') { el.style.display = ''; return; }
        if (mode === 'confirmed') { el.style.display = el.getAttribute('data-verification') === 'confirmed' ? '' : 'none'; return; }
        el.style.display = el.getAttribute('data-severity') === mode ? '' : 'none';
      });
    }
  </script>
</body>
</html>`;
}
