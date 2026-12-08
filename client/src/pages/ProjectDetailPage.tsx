import {
  ArrowLeft,
  ArrowUpRight,
  Clock,
  DownloadSimple,
  FolderSimple,
  GitBranch,
  GlobeHemisphereWest,
  Play,
  Trash,
  TrendDown,
  TrendUp,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AuditRunSummary, Project } from '../../../shared/types';
import { ReadinessBadge, ScorePill, formatDateTime } from '../components/ScoreBadge';
import { api } from '../lib/api';

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [runs, setRuns] = useState<AuditRunSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    api
      .getProject(id)
      .then((res) => {
        setProject(res.project);
        setRuns(res.runs);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat proyek'))
      .finally(() => setLoading(false));
  }, [id]);

  const handleDeleteRun = async (runId: string) => {
    if (!confirm('Hapus laporan audit ini?')) return;
    await api.deleteAudit(runId);
    setRuns((prev) => prev.filter((r) => r.id !== runId));
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-[#E8E6E1] bg-white" />;
  }

  if (error || !project) {
    return (
      <div className="rounded-xl border border-[#F3CECE] bg-[#FCECEC] p-6 text-[13px] text-[#9B2C2C]">
        {error || 'Proyek tidak ditemukan.'}
      </div>
    );
  }

  const completedRuns = runs.filter((r) => r.status === 'completed');
  const latest = completedRuns[0];
  const previous = completedRuns[1];
  const scoreDelta =
    latest && previous ? Number((latest.overallScore - previous.overallScore).toFixed(1)) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-[13px] text-[#6B6A66]">
        <Link to="/" className="inline-flex items-center gap-1 hover:text-[#141413]">
          <ArrowLeft size={14} />
          Workspace
        </Link>
        <span>/</span>
        <span className="font-medium text-[#141413]">{project.name}</span>
      </div>

      <section className="surface-card p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-[#F7F6F3]"
              style={{ backgroundColor: project.color }}
            >
              <FolderSimple size={24} weight="duotone" />
            </div>
            <div className="min-w-0">
              <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[#141413]">
                {project.name}
              </h1>
              {project.description && (
                <p className="mt-1 text-[13px] text-[#6B6A66]">{project.description}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-[#6B6A66]">
                {project.targetUrl && (
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#E8E6E1] bg-[#FBFBFA] px-2.5 py-1 font-mono">
                    <GlobeHemisphereWest size={13} />
                    {project.targetUrl}
                  </span>
                )}
                {project.repoPath && (
                  <span className="inline-flex max-w-md items-center gap-1.5 truncate rounded border border-[#E8E6E1] bg-[#FBFBFA] px-2.5 py-1 font-mono">
                    <GitBranch size={13} className="shrink-0" />
                    <span className="truncate">{project.repoPath}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            onClick={() => navigate(`/audit/new?projectId=${project.id}`)}
            className="pressable inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
          >
            <Play size={14} weight="fill" />
            Jalankan Audit Baru
          </button>
        </div>

        {latest && previous && scoreDelta !== null && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8E6E1] bg-[#FBFBFA] px-4 py-3 text-[13px]">
            <div className="flex items-center gap-2.5">
              {scoreDelta >= 0 ? (
                <TrendUp size={18} weight="bold" className="text-[#245A30]" />
              ) : (
                <TrendDown size={18} weight="bold" className="text-[#9B2C2C]" />
              )}
              <span>
                Perbandingan terhadap audit sebelumnya:{' '}
                <strong className={scoreDelta >= 0 ? 'text-[#245A30]' : 'text-[#9B2C2C]'}>
                  {scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta} poin
                </strong>{' '}
                <span className="font-mono text-[12px] text-[#6B6A66]">
                  ({previous.overallScore} → {latest.overallScore})
                </span>
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#6B6A66] tabular-nums">
              Critical+High: {previous.findingsCount.critical + previous.findingsCount.high} →{' '}
              {latest.findingsCount.critical + latest.findingsCount.high}
            </div>
          </div>
        )}
      </section>

      <section className="surface-card overflow-hidden">
        <div className="border-b border-[#E8E6E1] px-6 py-3.5">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            Histori Laporan Audit ({runs.length})
          </h2>
        </div>

        {runs.length === 0 ? (
          <div className="px-6 py-14 text-center text-[13px] text-[#6B6A66]">
            Belum ada laporan audit untuk proyek ini. Klik <strong>Jalankan Audit Baru</strong> untuk memulai.
          </div>
        ) : (
          <div className="divide-y divide-[#E8E6E1]">
            {runs.map((run, idx) => (
              <div
                key={run.id}
                style={{ ['--stagger-i' as string]: idx }}
                className="stagger-item flex flex-col gap-3 px-6 py-4 transition-colors duration-150 hover:bg-[#FBFBFA] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {run.status === 'completed' ? (
                      <>
                        <ScorePill score={run.overallScore} grade={run.overallGrade} />
                        <ReadinessBadge status={run.readinessStatus} />
                      </>
                    ) : run.status === 'running' ? (
                      <span className="rounded-full border border-[#CAE0F3] bg-[#EBF3FB] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1D5B8A]">
                        RUNNING
                      </span>
                    ) : (
                      <span className="rounded-full border border-[#F3CECE] bg-[#FCECEC] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#9B2C2C]">
                        FAILED
                      </span>
                    )}
                    <span className="text-[13px] font-medium text-[#141413]">{run.rubricName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#6B6A66]">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} />
                      {formatDateTime(run.createdAt)} · {(run.durationMs / 1000).toFixed(1)}s
                    </span>
                    {run.status === 'completed' && (
                      <span>
                        C:{run.findingsCount.critical} · H:{run.findingsCount.high} · M:
                        {run.findingsCount.medium} · L:{run.findingsCount.low}
                      </span>
                    )}
                    {run.errorMessage && <span className="text-[#9B2C2C]">{run.errorMessage}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {run.status === 'running' ? (
                    <Link
                      to={`/audits/${run.id}/live`}
                      className="pressable inline-flex items-center gap-1 rounded-md bg-[#1D5B8A] px-3 py-1.5 text-[12px] font-medium text-white"
                    >
                      Pantau Live
                      <ArrowUpRight size={13} />
                    </Link>
                  ) : (
                    <>
                      <Link
                        to={`/audits/${run.id}`}
                        className="pressable inline-flex items-center gap-1 rounded-md bg-[#141413] px-3 py-1.5 text-[12px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
                      >
                        Buka Laporan
                        <ArrowUpRight size={13} />
                      </Link>
                      {run.status === 'completed' && (
                        <>
                          <a
                            href={api.exportHtmlUrl(run.id, false)}
                            target="_blank"
                            rel="noreferrer"
                            className="pressable inline-flex items-center gap-1 rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
                          >
                            HTML
                          </a>
                          <a
                            href={api.exportHtmlUrl(run.id, true)}
                            className="pressable inline-flex items-center rounded-md border border-[#E8E6E1] bg-white p-1.5 text-[#6B6A66] hover:bg-[#F2F0EB] hover:text-[#141413]"
                            title="Download Laporan-Audit.html"
                            aria-label="Download HTML"
                          >
                            <DownloadSimple size={14} />
                          </a>
                        </>
                      )}
                    </>
                  )}
                  <button
                    onClick={() => void handleDeleteRun(run.id)}
                    className="pressable rounded-md p-1.5 text-[#9A9893] hover:bg-[#FCECEC] hover:text-[#9B2C2C]"
                    title="Hapus laporan"
                    aria-label="Hapus laporan"
                  >
                    <Trash size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
