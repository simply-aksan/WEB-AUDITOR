import {
  ArrowLeft,
  ArrowUpRight,
  Bug,
  Checks,
  Code,
  Database,
  Desktop,
  DeviceMobile,
  DeviceTablet,
  DownloadSimple,
  Eye,
  Gauge,
  ListChecks,
  Play,
  ShieldCheck,
  Sparkle,
  SquaresFour,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CATEGORY_LABELS,
  type AuditCategory,
  type AuditRunDetail,
  type Project,
  type Severity,
  type VerificationStatus,
} from '../../../shared/types';
import {
  ReadinessBadge,
  SeverityBadge,
  StatusPill,
  formatDateTime,
  scoreColorClasses,
} from '../components/ScoreBadge';
import { api } from '../lib/api';

type ReportTab = 'overview' | 'tests' | 'bugs' | 'visual' | 'tech' | 'roadmap';

export function ReportPage() {
  const { runId } = useParams<{ runId: string }>();
  const navigate = useNavigate();

  const [run, setRun] = useState<AuditRunDetail | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<ReportTab>('overview');
  const [verifFilter, setVerifFilter] = useState<VerificationStatus | 'all'>('all');
  const [sevFilter, setSevFilter] = useState<Severity | 'all'>('all');
  const [catFilter, setCatFilter] = useState<AuditCategory | 'all'>('all');
  const [searchFinding, setSearchFinding] = useState('');

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewOpen) setPreviewOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  useEffect(() => {
    if (!runId) return;
    setLoading(true);
    api
      .getAudit(runId)
      .then((res) => {
        setRun(res.run);
        setProject(res.project);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat laporan'))
      .finally(() => setLoading(false));
  }, [runId]);

  const filteredFindings = useMemo(() => {
    if (!run) return [];
    const q = searchFinding.trim().toLowerCase();
    return run.findings.filter((f) => {
      if (verifFilter !== 'all' && f.verificationStatus !== verifFilter) return false;
      if (sevFilter !== 'all' && f.severity !== sevFilter) return false;
      if (catFilter !== 'all' && f.category !== catFilter) return false;
      if (
        q &&
        !f.title.toLowerCase().includes(q) &&
        !f.description.toLowerCase().includes(q) &&
        !(f.location || '').toLowerCase().includes(q) &&
        !f.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [run, verifFilter, sevFilter, catFilter, searchFinding]);

  if (loading) {
    return <div className="h-96 animate-pulse rounded-xl border border-[#E8E6E1] bg-white" />;
  }

  if (error || !run) {
    return (
      <div className="rounded-xl border border-[#F3CECE] bg-[#FCECEC] p-6 text-[13px] text-[#9B2C2C]">
        {error || 'Laporan tidak ditemukan.'}
      </div>
    );
  }

  const passedTc = run.testCases.filter((t) => t.status === 'PASS').length;
  const featItems = run.featureInventory?.items ?? [];
  const workingFeats = featItems.filter((f) => f.status === 'WORKING').length;

  const previewWidths = { desktop: '100%', tablet: '768px', mobile: '390px' };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb + Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#6B6A66]">
        <div className="flex items-center gap-2">
          <Link to="/" className="inline-flex items-center gap-1 hover:text-[#141413]">
            <ArrowLeft size={14} />
            Workspace
          </Link>
          {project && (
            <>
              <span>/</span>
              <Link to={`/projects/${project.id}`} className="hover:text-[#141413]">
                {project.name}
              </Link>
            </>
          )}
          <span>/</span>
          <span className="font-mono text-[12px] font-medium text-[#141413]">{run.id}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setPreviewOpen(true)}
            className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#E8E6E1] bg-white px-3 py-1.5 text-[12px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
          >
            <Eye size={14} weight="duotone" />
            Live HTML Preview
          </button>
          <a
            href={api.exportHtmlUrl(run.id, true)}
            className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#E8E6E1] bg-white px-3 py-1.5 text-[12px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
          >
            <DownloadSimple size={14} weight="duotone" />
            Download HTML
          </a>
          {project && (
            <button
              onClick={() => navigate(`/audit/new?projectId=${project.id}`)}
              className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-3 py-1.5 text-[12px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
            >
              <Play size={12} weight="fill" />
              Audit Ulang
            </button>
          )}
        </div>
      </div>

      {/* Editorial Charcoal Scorecard Banner */}
      <section className="rounded-xl border border-[#2C2B29] bg-[#141413] p-6 text-[#F7F6F3] sm:p-7">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9A9893]">
              <ReadinessBadge status={run.readinessStatus} darkSurface />
              <span>·</span>
              <span>{run.rubricName}</span>
              <span>·</span>
              <span>{formatDateTime(run.completedAt || run.createdAt)}</span>
              <span>·</span>
              <span>{(run.durationMs / 1000).toFixed(1)}s</span>
            </div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] leading-tight sm:text-[30px]">
              {project?.name || 'Laporan Deep Audit'}
            </h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#B8B6B0]">
              {run.targetUrl && <span>URL: {run.targetUrl}</span>}
              {run.repoPath && <span className="truncate max-w-lg">Source: {run.repoPath}</span>}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-5 rounded-lg border border-white/10 bg-white/[0.04] px-6 py-4">
            <div className="text-center">
              <div className="font-mono text-[38px] font-bold leading-none tabular-nums text-[#F7F6F3]">
                {run.overallScore}
              </div>
              <div className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#9A9893]">
                Skor / 100
              </div>
            </div>
            <div className="h-11 w-px bg-white/10" />
            <div className="text-center">
              <div className="font-mono text-[38px] font-bold leading-none text-[#F7F6F3]">
                {run.overallGrade}
              </div>
              <div className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#9A9893]">
                Grade
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Hairline KPI Strip (Anti-Card Overuse: unified crisp bordered bar) */}
      <div className="grid grid-cols-2 divide-y divide-[#E8E6E1] overflow-hidden rounded-xl border border-[#E8E6E1] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#6B6A66]">Test Cases Lulus</div>
          <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#141413]">
            {passedTc} / {run.testCases.length}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#6B6A66]">
            {run.testSuiteSummary?.executed
              ? `Suite ${run.testSuiteSummary.passed}/${run.testSuiteSummary.total} (${run.testSuiteSummary.runner})`
              : `${run.testCases.length > 0 ? Math.round((passedTc / run.testCases.length) * 100) : 0}% Pass Rate`}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#6B6A66]">Fitur Working</div>
          <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#141413]">
            {workingFeats} / {featItems.length}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#6B6A66]">
            {featItems.length > 0
              ? `${Math.round((workingFeats / featItems.length) * 100)}% berfungsi penuh`
              : 'White-box source audit'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#6B6A66]">Confirmed Bugs</div>
          <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#9B2C2C]">
            {run.confirmedBugsCount}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#6B6A66]">
            C:{run.findingsCount.critical} · H:{run.findingsCount.high} · M:
            {run.findingsCount.medium} · L:{run.findingsCount.low}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#6B6A66]">Potential &amp; AI Review</div>
          <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#8A5A00]">
            {run.potentialBugsCount}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#6B6A66]">
            {run.aiSynthesis
              ? `${run.aiSynthesis.provider} (${run.aiSynthesis.inspectedFiles?.length || 0} files)`
              : `Bobot Aktif: ${run.scoredWeightTotal ?? 100}%`}
          </div>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1 border-b border-[#E8E6E1] pb-3">
        {(
          [
            ['overview', 'Ringkasan & Skor 10D', SquaresFour],
            ['tests', `Test Cases (${run.testCases.length})`, Checks],
            ['bugs', `Bug Report (${run.findings.length})`, Bug],
            ['visual', 'Visual & 5-Viewport', Desktop],
            ['tech', 'Security, DB & Kode', ShieldCheck],
            ['roadmap', 'Roadmap & Missing', ListChecks],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`pressable inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium ${
              tab === key
                ? 'bg-[#141413] text-[#F7F6F3]'
                : 'text-[#6B6A66] hover:bg-[#EFECE6] hover:text-[#141413]'
            }`}
          >
            <Icon size={15} weight="duotone" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <section className="surface-card p-6 space-y-4">
            <h2 className="text-[15px] font-semibold text-[#141413]">
              Executive Summary &amp; Tabel Skoring 10 Dimensi
            </h2>
            <p className="max-w-[75ch] text-[14px] leading-relaxed text-[#3A3936]">
              {run.executiveSummary.replace(/\*\*/g, '')}
            </p>

            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-y border-[#E8E6E1] bg-[#FBFBFA] font-mono text-[10px] uppercase tracking-[0.06em] text-[#6B6A66]">
                    <th className="px-3 py-2.5">Dimensi</th>
                    <th className="px-3 py-2.5">Bobot</th>
                    <th className="px-3 py-2.5">Skor</th>
                    <th className="px-3 py-2.5">Poin</th>
                    <th className="px-3 py-2.5">Dasar Evaluasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E6E1]">
                  {run.categoryScores.map((c) => {
                    const col = scoreColorClasses(c.score);
                    return (
                      <tr
                        key={c.category}
                        onClick={() => {
                          if (c.status === 'SCORED') {
                            setCatFilter(c.category);
                            setTab('bugs');
                          }
                        }}
                        className={
                          c.status === 'SCORED'
                            ? 'cursor-pointer transition-colors duration-100 hover:bg-[#FBFBFA]'
                            : 'opacity-55'
                        }
                      >
                        <td className="px-3 py-2.5 font-medium text-[#141413]">{c.label}</td>
                        <td className="px-3 py-2.5 font-mono text-[#6B6A66]">{c.weight}%</td>
                        <td className="px-3 py-2.5 font-mono">
                          {c.status === 'SCORED' ? (
                            <span className={`font-semibold ${col.text}`}>
                              {c.score}/100 ({c.grade})
                            </span>
                          ) : (
                            <span className="text-[#9A9893]">N/A</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[#141413]">
                          {c.status === 'SCORED' ? c.weightedScore.toFixed(2) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-[#6B6A66]">{c.rationale}</td>
                      </tr>
                    );
                  })}
                  <tr className="bg-[#141413] font-mono text-[#F7F6F3]">
                    <td className="px-3 py-3 font-semibold">TOTAL TERNORMALISASI</td>
                    <td className="px-3 py-3">{run.scoredWeightTotal ?? 100}%</td>
                    <td className="px-3 py-3 font-semibold">
                      {run.overallScore}/100 ({run.overallGrade})
                    </td>
                    <td className="px-3 py-3">
                      {run.rawWeightedScore !== undefined
                        ? `${run.rawWeightedScore} / ${run.scoredWeightTotal}`
                        : '—'}
                    </td>
                    <td className="px-3 py-3 font-semibold">{run.readinessStatus}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {featItems.length > 0 && (
            <section className="surface-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[#141413]">
                  Feature Inventory ({featItems.length} Modul/Halaman)
                </h2>
                <span className="rounded-full border border-[#E8E6E1] bg-[#FBFBFA] px-3 py-0.5 font-mono text-[11px] text-[#6B6A66]">
                  Auth: {run.featureInventory?.authStatus}
                  {run.featureInventory?.authNote ? ` — ${run.featureInventory.authNote}` : ''}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#E8E6E1] font-mono text-[10px] uppercase text-[#6B6A66]">
                      <th className="py-2 pr-3">Modul / Rute</th>
                      <th className="py-2 pr-3">Fitur</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E6E1]">
                    {featItems.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3 font-mono text-[#141413]">{item.module}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#141413]">{item.name}</div>
                          <div className="text-[11px] text-[#6B6A66]">{item.description}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-[#6B6A66]">{item.role}</td>
                        <td className="py-2.5 pr-3">
                          <StatusPill status={item.status} />
                        </td>
                        <td className="py-2.5 text-[#6B6A66]">{item.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {run.conclusionQA.length > 0 && (
            <section className="surface-card p-6 space-y-3">
              <h2 className="text-[15px] font-semibold text-[#141413]">
                Kesimpulan &amp; Evaluasi Akhir (Q&amp;A)
              </h2>
              <div className="divide-y divide-[#E8E6E1]">
                {run.conclusionQA.map((qa, i) => (
                  <div
                    key={i}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="sm:max-w-2xl">
                      <div className="text-[13px] font-medium text-[#141413]">{qa.question}</div>
                      <div className="mt-0.5 text-[12px] text-[#6B6A66]">{qa.detail}</div>
                    </div>
                    <span className="shrink-0 self-start rounded-full bg-[#141413] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#F7F6F3]">
                      {qa.verdict}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {run.auditLimitations.length > 0 && (
            <section className="rounded-xl border border-[#EFE0B6] bg-[#FCF4DF]/60 p-5 space-y-2">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A5A00]">
                Audit Limitations (Batasan Pengujian)
              </h3>
              <ul className="list-disc space-y-1 pl-4 text-[12px] text-[#704900]">
                {run.auditLimitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: TEST CASES */}
      {tab === 'tests' && (
        <div className="space-y-4">
          {run.testSuiteSummary?.detected && (
            <section className="surface-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#6B6A66]">
                    Project Automated Test Suite
                  </div>
                  <div className="mt-0.5 text-[15px] font-semibold text-[#141413]">
                    {run.testSuiteSummary.runner}
                  </div>
                </div>
                <StatusPill
                  status={
                    !run.testSuiteSummary.executed
                      ? 'BLOCKED'
                      : run.testSuiteSummary.failed === 0
                        ? 'PASS'
                        : 'FAIL'
                  }
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-4 font-mono text-[12px] text-[#6B6A66]">
                <span>Total: {run.testSuiteSummary.total}</span>
                <span className="font-semibold text-[#245A30]">
                  PASS: {run.testSuiteSummary.passed}
                </span>
                <span className="font-semibold text-[#9B2C2C]">
                  FAIL: {run.testSuiteSummary.failed}
                </span>
                {run.testSuiteSummary.assertions !== undefined && (
                  <span>Assertions: {run.testSuiteSummary.assertions}</span>
                )}
              </div>
              {run.testSuiteSummary.blockedReason && (
                <p className="mt-2 text-[12px] text-[#8A5A00]">
                  {run.testSuiteSummary.blockedReason}
                </p>
              )}
            </section>
          )}

          <section className="surface-card p-6">
            <h2 className="mb-4 text-[15px] font-semibold text-[#141413]">
              Matriks Test Case Otomatis &amp; Fungsional ({run.testCases.length})
            </h2>
            {run.testCases.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#6B6A66]">
                Belum ada test case yang dieksekusi pada audit ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#E8E6E1] font-mono text-[10px] uppercase text-[#6B6A66]">
                      <th className="py-2 pr-3">ID</th>
                      <th className="py-2 pr-3">Test Case</th>
                      <th className="py-2 pr-3">Langkah</th>
                      <th className="py-2 pr-3">Expected</th>
                      <th className="py-2 pr-3">Actual</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E6E1]">
                    {run.testCases.map((tc) => (
                      <tr key={tc.id}>
                        <td className="py-3 pr-3 font-mono font-semibold text-[#141413]">{tc.id}</td>
                        <td className="py-3 pr-3 font-medium text-[#141413]">{tc.name}</td>
                        <td className="py-3 pr-3 text-[#6B6A66]">{tc.steps}</td>
                        <td className="py-3 pr-3 text-[#6B6A66]">{tc.expected}</td>
                        <td className="py-3 pr-3 text-[#141413]">{tc.actual}</td>
                        <td className="py-3">
                          <StatusPill status={tc.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: BUG REPORT */}
      {tab === 'bugs' && (
        <div className="space-y-4">
          <div className="surface-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', `Semua (${run.findings.length})`],
                  [
                    'confirmed',
                    `Confirmed (${run.findings.filter((f) => f.verificationStatus === 'confirmed').length})`,
                  ],
                  [
                    'potential',
                    `Potential (${run.findings.filter((f) => f.verificationStatus === 'potential').length})`,
                  ],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => setVerifFilter(v)}
                  className={`pressable rounded-md border px-2.5 py-1 text-[12px] font-medium ${
                    verifFilter === v
                      ? 'border-[#141413] bg-[#141413] text-[#F7F6F3]'
                      : 'border-[#E8E6E1] bg-white text-[#6B6A66] hover:text-[#141413]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sevFilter}
                onChange={(e) => setSevFilter(e.target.value as Severity | 'all')}
                className="rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px]"
              >
                <option value="all">Semua Severity</option>
                <option value="critical">Critical ({run.findingsCount.critical})</option>
                <option value="high">High ({run.findingsCount.high})</option>
                <option value="medium">Medium ({run.findingsCount.medium})</option>
                <option value="low">Low ({run.findingsCount.low})</option>
                <option value="info">Info ({run.findingsCount.info})</option>
              </select>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as AuditCategory | 'all')}
                className="rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px]"
              >
                <option value="all">Semua Dimensi</option>
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                value={searchFinding}
                onChange={(e) => setSearchFinding(e.target.value)}
                placeholder="Cari BUG-ID / lokasi..."
                className="w-44 rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-[#141413]"
              />
            </div>
          </div>

          {filteredFindings.length === 0 ? (
            <div className="surface-card p-12 text-center text-[13px] text-[#6B6A66]">
              Tidak ada temuan untuk filter yang dipilih.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredFindings.map((f) => (
                <article key={f.id} className="surface-card p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-[#141413] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#F7F6F3]">
                      {f.id}
                    </span>
                    <SeverityBadge severity={f.severity} />
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        f.verificationStatus === 'confirmed'
                          ? 'bg-[#2C2B29] text-[#F7F6F3]'
                          : 'bg-[#F2F0EB] text-[#6B6A66]'
                      }`}
                    >
                      {f.verificationStatus}
                    </span>
                    <span className="rounded-full border border-[#E8E6E1] bg-[#FBFBFA] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#6B6A66]">
                      {f.priority}
                    </span>
                    <span className="rounded-full border border-[#E8E6E1] bg-[#FBFBFA] px-2.5 py-0.5 text-[11px] text-[#6B6A66]">
                      {CATEGORY_LABELS[f.category]}
                    </span>
                    {f.source === 'ai' && (
                      <span className="rounded-full border border-[#CEE3D1] bg-[#EDF5EE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#245A30]">
                        AI CODE REVIEW
                      </span>
                    )}
                    {f.affectedRole && (
                      <span className="rounded-full border border-[#CAE0F3] bg-[#EBF3FB] px-2 py-0.5 text-[11px] text-[#1D5B8A]">
                        Role: {f.affectedRole}
                      </span>
                    )}
                  </div>

                  <h3 className="text-[15px] font-semibold text-[#141413]">{f.title}</h3>
                  <p className="text-[13px] text-[#3A3936]">
                    <strong className="text-[#141413]">Masalah:</strong> {f.description}
                  </p>

                  {f.location && (
                    <div className="text-[12px] text-[#6B6A66] break-all">
                      <strong className="text-[#141413]">Lokasi:</strong>{' '}
                      <code className="rounded bg-[#F2F0EB] px-1.5 py-0.5 font-mono text-[11px] text-[#141413]">
                        {f.location}
                      </code>
                    </div>
                  )}

                  {f.reproductionSteps && f.reproductionSteps.length > 0 && (
                    <div className="text-[12px] text-[#3A3936]">
                      <strong className="text-[#141413]">Langkah Reproduksi:</strong>
                      <ol className="mt-1 list-decimal space-y-0.5 pl-5">
                        {f.reproductionSteps.map((st, idx) => (
                          <li key={idx}>{st}</li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {f.rootCause && (
                    <div className="text-[12px] text-[#3A3936]">
                      <strong className="text-[#141413]">Penyebab (Root Cause):</strong> {f.rootCause}
                    </div>
                  )}

                  {(f.expected || f.actual) && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {f.expected && (
                        <div className="rounded-md border border-[#CEE3D1] bg-[#EDF5EE]/70 px-3 py-2 text-[12px] text-[#245A30]">
                          <strong>Seharusnya:</strong> {f.expected}
                        </div>
                      )}
                      {f.actual && (
                        <div className="rounded-md border border-[#F3CECE] bg-[#FCECEC]/70 px-3 py-2 text-[12px] text-[#9B2C2C]">
                          <strong>Terjadi:</strong> {f.actual}
                        </div>
                      )}
                    </div>
                  )}

                  {f.impact && (
                    <div className="text-[12px] text-[#6B6A66]">
                      <strong className="text-[#141413]">Dampak:</strong> {f.impact}
                    </div>
                  )}

                  {f.evidence && (
                    <pre className="overflow-x-auto rounded-lg bg-[#141413] p-3 font-mono text-[11px] text-[#E8E6E1]">
                      {f.evidence}
                    </pre>
                  )}

                  <div className="rounded-md border-l-2 border-[#141413] bg-[#F7F6F3] px-3.5 py-2.5 text-[12px] text-[#3A3936]">
                    <strong className="text-[#141413]">Rekomendasi Perbaikan:</strong>{' '}
                    {f.recommendation}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: VISUAL & 5-VIEWPORT */}
      {tab === 'visual' && (
        <div className="space-y-6">
          {run.responsiveMatrix.length > 0 && (
            <section className="surface-card p-6">
              <h2 className="mb-4 text-[15px] font-semibold text-[#141413]">
                Evaluasi Responsivitas 5 Breakpoint (1920px – 320px)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#E8E6E1] font-mono text-[10px] uppercase text-[#6B6A66]">
                      <th className="py-2 pr-3">Ukuran Layar</th>
                      <th className="py-2 pr-3">Target Perangkat</th>
                      <th className="py-2 pr-3">Overflow</th>
                      <th className="py-2 pr-3">Evaluasi Layout</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E6E1]">
                    {run.responsiveMatrix.map((row) => (
                      <tr key={row.viewport}>
                        <td className="py-2.5 pr-3 font-medium text-[#141413]">{row.label}</td>
                        <td className="py-2.5 pr-3 text-[#6B6A66]">{row.deviceTarget}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          {row.overflowPx > 0 ? `+${row.overflowPx}px` : '0px'}
                        </td>
                        <td className="py-2.5 pr-3 text-[#6B6A66]">{row.notes}</td>
                        <td className="py-2.5">
                          <StatusPill status={row.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {run.screenshots.length === 0 ? (
              <div className="col-span-full surface-card p-12 text-center text-[13px] text-[#6B6A66]">
                Tidak ada screenshot responsif pada audit ini.
              </div>
            ) : (
              run.screenshots.map((shot) => (
                <div key={shot.viewport} className="surface-card overflow-hidden">
                  {/* Minimalist Faux-OS Window Header */}
                  <div className="flex items-center justify-between border-b border-[#E8E6E1] bg-[#FBFBFA] px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-[12px] font-medium text-[#141413]">
                      <span className="flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-[#D8D5CE]" />
                        <span className="h-2 w-2 rounded-full bg-[#D8D5CE]" />
                        <span className="h-2 w-2 rounded-full bg-[#D8D5CE]" />
                      </span>
                      {(shot.viewport === 'desktop-xl' || shot.viewport === 'desktop') && (
                        <Desktop size={14} weight="duotone" />
                      )}
                      {shot.viewport === 'tablet' && <DeviceTablet size={14} weight="duotone" />}
                      {shot.viewport === 'mobile' && <DeviceMobile size={14} weight="duotone" />}
                      <span>{shot.label || shot.viewport}</span>
                    </div>
                    <StatusPill status={shot.overflowPx > 4 ? 'BERMASALAH' : 'SEMPURNA'} />
                  </div>
                  <div className="bg-[#F2F0EB] p-2">
                    <img
                      src={api.screenshotUrl(run.id, shot.filename)}
                      alt={`Screenshot ${shot.viewport}`}
                      className="w-full rounded border border-[#E8E6E1]"
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 5: SECURITY, DB, PERF & CODE */}
      {tab === 'tech' && (
        <div className="space-y-6">
          {run.securityStrengths.length > 0 && (
            <section className="surface-card p-6 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} weight="duotone" className="text-[#245A30]" />
                <h2 className="text-[15px] font-semibold text-[#141413]">
                  Security Strengths (Kontrol Keamanan Terverifikasi)
                </h2>
              </div>
              <div className="divide-y divide-[#E8E6E1]">
                {run.securityStrengths.map((s, idx) => (
                  <div key={idx} className="flex items-start justify-between gap-4 py-2.5 text-[12px]">
                    <div>
                      <div className="font-medium text-[#141413]">{s.area}</div>
                      <div className="text-[#6B6A66]">{s.detail}</div>
                    </div>
                    <StatusPill status={s.status} />
                  </div>
                ))}
              </div>
            </section>
          )}

          {run.databaseAudit && (
            <section className="surface-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Database size={18} weight="duotone" className="text-[#141413]" />
                  <h2 className="text-[15px] font-semibold text-[#141413]">
                    Database &amp; Integrity Audit ({run.databaseAudit.engine})
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-[#6B6A66]">
                  {run.databaseAudit.tables.length} tabel ·{' '}
                  {run.databaseAudit.softDeleteRisks.length} risiko SoftDeletes
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#E8E6E1] font-mono text-[10px] uppercase text-[#6B6A66]">
                      <th className="py-2 pr-3">Tabel</th>
                      <th className="py-2 pr-3">Kolom</th>
                      <th className="py-2 pr-3">FK</th>
                      <th className="py-2 pr-3">Index</th>
                      <th className="py-2 pr-3">SoftDeletes</th>
                      <th className="py-2">File Sumber</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E6E1]">
                    {run.databaseAudit.tables.map((t) => (
                      <tr key={t.name}>
                        <td className="py-2 pr-3 font-mono font-semibold text-[#141413]">{t.name}</td>
                        <td className="py-2 pr-3 font-mono">{t.columnsCount}</td>
                        <td className="py-2 pr-3 font-mono">{t.foreignKeysCount}</td>
                        <td className="py-2 pr-3 font-mono">{t.indexesCount}</td>
                        <td className="py-2 pr-3">{t.hasSoftDeletes ? 'Ya' : 'Tidak'}</td>
                        <td className="py-2 font-mono text-[11px] text-[#6B6A66]">{t.sourceFile}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {run.performanceMetrics && (
            <section className="surface-card p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Gauge size={18} weight="duotone" className="text-[#141413]" />
                <h2 className="text-[15px] font-semibold text-[#141413]">
                  Performance &amp; Core Web Vitals
                </h2>
              </div>
              <div className="grid grid-cols-2 divide-y divide-[#E8E6E1] rounded-lg border border-[#E8E6E1] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                {[
                  ['TTFB', run.performanceMetrics.ttfbMs !== undefined ? `${run.performanceMetrics.ttfbMs} ms` : '—'],
                  ['FCP', run.performanceMetrics.fcpMs !== undefined ? `${run.performanceMetrics.fcpMs} ms` : '—'],
                  ['LCP', run.performanceMetrics.lcpMs !== undefined ? `${run.performanceMetrics.lcpMs} ms` : '—'],
                  ['CLS', run.performanceMetrics.cls !== undefined ? String(run.performanceMetrics.cls) : '—'],
                ].map(([label, val]) => (
                  <div key={label} className="p-3.5">
                    <div className="font-mono text-[10px] uppercase text-[#6B6A66]">{label}</div>
                    <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-[#141413]">
                      {val}
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['DOM Loaded', run.performanceMetrics.domContentLoadedMs !== undefined ? `${run.performanceMetrics.domContentLoadedMs} ms` : '—'],
                  ['Total Requests', String(run.performanceMetrics.totalRequests)],
                  ['Transfer Size', `${run.performanceMetrics.totalTransferKb} KB`],
                  ['Large Assets', String(run.performanceMetrics.largeAssetsCount)],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-md border border-[#E8E6E1] bg-[#FBFBFA] p-3">
                    <div className="text-[11px] text-[#6B6A66]">{label}</div>
                    <div className="mt-0.5 font-mono text-[14px] font-semibold text-[#141413]">
                      {val}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {run.codeSummary && (
            <section className="surface-card p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Code size={18} weight="duotone" className="text-[#141413]" />
                <h2 className="text-[15px] font-semibold text-[#141413]">
                  Source Code, Routes &amp; CVE Summary
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-md border border-[#E8E6E1] bg-[#FBFBFA] p-3.5">
                  <div className="text-[11px] text-[#6B6A66]">Total File Kode</div>
                  <div className="mt-1 font-mono text-[18px] font-semibold">
                    {run.codeSummary.totalFiles}
                  </div>
                </div>
                <div className="rounded-md border border-[#E8E6E1] bg-[#FBFBFA] p-3.5">
                  <div className="text-[11px] text-[#6B6A66]">Total Baris</div>
                  <div className="mt-1 font-mono text-[18px] font-semibold">
                    {run.codeSummary.totalLines.toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="rounded-md border border-[#E8E6E1] bg-[#FBFBFA] p-3.5">
                  <div className="text-[11px] text-[#6B6A66]">Rute Terdeteksi</div>
                  <div className="mt-1 font-mono text-[18px] font-semibold">
                    {run.codeSummary.routesCount ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-[#E8E6E1] bg-[#FBFBFA] p-3.5">
                  <div className="text-[11px] text-[#6B6A66]">CVE Scanner</div>
                  <div className="mt-1 font-mono text-[12px] font-semibold">
                    {run.codeSummary.cveAudits?.length
                      ? run.codeSummary.cveAudits
                          .map((c) => `${c.tool.toUpperCase()} C:${c.critical} H:${c.high}`)
                          .join(' | ')
                      : 'N/A'}
                  </div>
                </div>
              </div>

              {run.codeSummary.detectedStack.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {run.codeSummary.detectedStack.map((s) => (
                    <span
                      key={s}
                      className="rounded-md bg-[#141413] px-2.5 py-1 font-mono text-[11px] font-medium text-[#F7F6F3]"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 6: ROADMAP & MISSING */}
      {tab === 'roadmap' && (
        <div className="space-y-6">
          {run.missingFeatures.length > 0 && (
            <section className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-semibold text-[#141413]">
                Missing Features (WAJIB · REKOMENDASI · OPSIONAL)
              </h2>
              <div className="divide-y divide-[#E8E6E1]">
                {run.missingFeatures.map((m, i) => (
                  <div key={i} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-3">
                    <span
                      className={`shrink-0 self-start rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                        m.tier === 'WAJIB'
                          ? 'border-[#F3CECE] bg-[#FCECEC] text-[#9B2C2C]'
                          : m.tier === 'REKOMENDASI'
                            ? 'border-[#EFE0B6] bg-[#FCF4DF] text-[#8A5A00]'
                            : 'border-[#E8E6E1] bg-[#F2F0EB] text-[#6B6A66]'
                      }`}
                    >
                      {m.tier}
                    </span>
                    <div>
                      <div className="text-[13px] font-semibold text-[#141413]">{m.title}</div>
                      <div className="text-[12px] text-[#6B6A66]">{m.reason}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {run.aiSynthesis && (
            <section className="rounded-xl border border-[#CEE3D1] bg-[#EDF5EE]/45 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[#245A30]">
                <div className="flex items-center gap-2">
                  <Sparkle size={18} weight="duotone" />
                  <h2 className="text-[15px] font-semibold">
                    AI Deep Code Review &amp; Synthesis ({run.aiSynthesis.provider} ·{' '}
                    {run.aiSynthesis.model})
                  </h2>
                </div>
                {run.aiSynthesis.inspectedFiles?.length ? (
                  <span className="font-mono text-[11px]">
                    {run.aiSynthesis.inspectedFiles.length} file kode dibaca AI
                  </span>
                ) : null}
              </div>

              {run.aiSynthesis.uxCritique.length > 0 && (
                <div className="rounded-lg border border-[#CEE3D1] bg-white p-4">
                  <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#245A30]">
                    Kritik &amp; Saran UI/UX
                  </h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[12px] text-[#3A3936]">
                    {run.aiSynthesis.uxCritique.map((x, idx) => (
                      <li key={idx}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}

              {run.aiSynthesis.businessLogicNotes && run.aiSynthesis.businessLogicNotes.length > 0 && (
                <div className="rounded-lg border border-[#CEE3D1] bg-white p-4">
                  <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#245A30]">
                    Catatan Alur Bisnis &amp; Konsistensi Fitur
                  </h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[12px] text-[#3A3936]">
                    {run.aiSynthesis.businessLogicNotes.map((x, idx) => (
                      <li key={idx}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}

              {run.aiSynthesis.conclusion && (
                <div className="rounded-lg border border-[#CEE3D1] bg-white px-4 py-3 text-[12px] text-[#3A3936]">
                  <strong className="text-[#141413]">Kesimpulan AI:</strong>{' '}
                  {run.aiSynthesis.conclusion}
                </div>
              )}
            </section>
          )}

          <section className="surface-card p-6 space-y-4">
            <h2 className="text-[15px] font-semibold text-[#141413]">
              Priority Improvement Roadmap
            </h2>
            {run.roadmap.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[#245A30]">
                Tidak ada item perbaikan prioritas tinggi.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#E8E6E1] font-mono text-[10px] uppercase text-[#6B6A66]">
                      <th className="py-2.5 pr-3">Prioritas</th>
                      <th className="py-2.5 pr-3">Masalah</th>
                      <th className="py-2.5 pr-3">Dimensi</th>
                      <th className="py-2.5">Rekomendasi Perbaikan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E6E1]">
                    {run.roadmap.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-3 pr-3 align-top">
                          <span className="rounded-full bg-[#141413] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#F7F6F3]">
                            {item.priority}
                          </span>
                        </td>
                        <td className="py-3 pr-3 align-top font-medium text-[#141413]">
                          {item.title}
                        </td>
                        <td className="py-3 pr-3 align-top text-[#6B6A66]">
                          {CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="py-3 align-top text-[#6B6A66]">{item.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* LIVE HTML PREVIEW MODAL (Minimalist Faux-OS Chrome) */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#141413]/70 p-3 backdrop-blur-xs sm:p-5">
          <div className="modal-panel flex flex-1 flex-col overflow-hidden rounded-xl border border-[#E8E6E1] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E6E1] bg-[#FBFBFA] px-4 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D8D5CE]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D8D5CE]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D8D5CE]" />
                </span>
                <span className="font-mono text-[12px] font-semibold text-[#141413]">
                  Laporan-Audit-{project?.name || 'Project'}.html
                </span>
                <span className="rounded-full border border-[#CEE3D1] bg-[#EDF5EE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#245A30]">
                  LIVE PREVIEW
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-md border border-[#E8E6E1] bg-[#F7F6F3] p-0.5">
                {(
                  [
                    ['desktop', 'Desktop', Desktop],
                    ['tablet', 'Tablet', DeviceTablet],
                    ['mobile', 'Mobile', DeviceMobile],
                  ] as const
                ).map(([dev, label, Icon]) => (
                  <button
                    key={dev}
                    onClick={() => setPreviewDevice(dev)}
                    className={`pressable inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium ${
                      previewDevice === dev
                        ? 'bg-[#141413] text-[#F7F6F3]'
                        : 'text-[#6B6A66] hover:text-[#141413]'
                    }`}
                  >
                    <Icon size={13} />
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={api.exportHtmlUrl(run.id, false)}
                  target="_blank"
                  rel="noreferrer"
                  className="pressable inline-flex items-center gap-1 rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
                >
                  Tab Baru
                  <ArrowUpRight size={12} />
                </a>
                <button
                  onClick={() => setPreviewOpen(false)}
                  className="pressable rounded-md p-1.5 text-[#6B6A66] hover:bg-[#EFECE6] hover:text-[#141413]"
                  aria-label="Tutup preview"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="flex flex-1 justify-center overflow-auto bg-[#EFECE6] p-4">
              <iframe
                title="Live HTML Report Preview"
                src={api.exportHtmlUrl(run.id, false)}
                style={{ width: previewWidths[previewDevice] }}
                className="h-full min-h-[75vh] rounded-lg border border-[#D8D5CE] bg-white transition-[width] duration-200 ease-out"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
