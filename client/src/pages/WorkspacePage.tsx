import {
  ArrowUpRight,
  FolderPlus,
  FolderSimple,
  GlobeHemisphereWest,
  MagnifyingGlass,
  Play,
  ShieldCheck,
  Trash,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Project } from '../../../shared/types';
import { FolderDropzone } from '../components/FolderDropzone';
import { ReadinessBadge, ScorePill, formatDateTime } from '../components/ScoreBadge';
import { api } from '../lib/api';

const FOLDER_COLORS = [
  '#141413',
  '#245A30',
  '#1D5B8A',
  '#9B2C2C',
  '#8A5A00',
  '#5B4B8A',
  '#2E6F6D',
  '#6B6A66',
];

export function WorkspacePage() {
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [repoPath, setRepoPath] = useState('');
  const [color, setColor] = useState(FOLDER_COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'Escape' && modalOpen) {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  useEffect(() => {
    setLoading(true);
    api
      .listProjects()
      .then((data) => setProjects(data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat workspace'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.targetUrl.toLowerCase().includes(q)
    );
  });

  const totalRuns = projects.reduce((sum, p) => sum + p.runsCount, 0);
  const auditedProjects = projects.filter((p) => p.latestRun?.status === 'completed');
  const avgScore =
    auditedProjects.length > 0
      ? (
          auditedProjects.reduce((sum, p) => sum + (p.latestRun?.overallScore || 0), 0) /
          auditedProjects.length
        ).toFixed(1)
      : '—';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError('');
    try {
      const created = await api.createProject({
        name: name.trim(),
        description: description.trim(),
        targetUrl: targetUrl.trim(),
        repoPath: repoPath.trim(),
        color,
      });
      setModalOpen(false);
      setName('');
      setDescription('');
      setTargetUrl('');
      setRepoPath('');
      navigate(`/projects/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat proyek');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, project: Project) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(`Hapus proyek "${project.name}" beserta seluruh histori laporan auditnya?`)) return;
    await api.deleteProject(project.id);
    setProjects((prev) => prev.filter((p) => p.id !== project.id));
  };

  return (
    <div className="space-y-8">
      {/* Asymmetric Left-Aligned Editorial Header + Summary Metrics Strip */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-7">
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#6B6A66]">
            Quality Assurance &amp; Security Workspace
          </p>
          <h1 className="mt-1.5 text-[28px] font-semibold tracking-[-0.03em] leading-[1.15] text-[#141413] sm:text-[32px]">
            Daftar Proyek Audit
          </h1>
          <p className="mt-2 max-w-[58ch] text-[14px] text-[#6B6A66]">
            Kelola repositori &amp; aplikasi web yang sedang diaudit, pantau perkembangan skor 10 dimensi, dan ekspor laporan HTML mandiri.
          </p>
        </div>

        <div className="grid grid-cols-3 divide-x divide-[#E8E6E1] rounded-lg border border-[#E8E6E1] bg-white py-3 lg:col-span-5">
          <div className="min-w-0 px-2.5 sm:px-4">
            <div className="truncate text-[11px] text-[#5C5B57]">Proyek</div>
            <div className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums text-[#141413] sm:text-[20px]">
              {projects.length}
            </div>
          </div>
          <div className="min-w-0 px-2.5 sm:px-4">
            <div className="truncate text-[11px] text-[#5C5B57]">Total Audit</div>
            <div className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums text-[#141413] sm:text-[20px]">
              {totalRuns}
            </div>
          </div>
          <div className="min-w-0 px-2.5 sm:px-4">
            <div className="truncate text-[11px] text-[#5C5B57]">Rata-rata</div>
            <div className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums text-[#141413] sm:text-[20px]">
              {avgScore}
            </div>
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-y border-[#E8E6E1] py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <MagnifyingGlass
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9A9893]"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Cari proyek atau URL"
            placeholder="Cari proyek atau URL..."
            className="w-full rounded-md border border-[#E8E6E1] bg-white py-1.5 pl-9 pr-10 text-[13px] text-[#141413] outline-none transition-[border-color] duration-150 focus:border-[#141413]"
          />
          <kbd className="kbd-key pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
            /
          </kbd>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setModalOpen(true)}
            className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#E8E6E1] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
          >
            <FolderPlus size={15} weight="duotone" />
            Proyek Baru
          </button>
          <Link
            to="/audit/new"
            className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-3.5 py-1.5 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
          >
            <Play size={13} weight="fill" />
            Mulai Deep Audit
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#F3CECE] bg-[#FCECEC] px-4 py-3 text-[13px] text-[#9B2C2C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border border-[#E8E6E1] bg-white" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D3D0C9] bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-[#E8E6E1] bg-[#F7F6F3] text-[#141413]">
            <ShieldCheck size={22} weight="duotone" />
          </div>
          <h2 className="mt-4 text-[16px] font-semibold text-[#141413]">
            {projects.length === 0 ? 'Workspace masih kosong' : 'Proyek tidak ditemukan'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] text-[#6B6A66]">
            Tarik folder proyekmu langsung ke halaman Audit Baru atau buat folder proyek di sini untuk mulai mengaudit website dan source code.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2.5">
            <button
              onClick={() => setModalOpen(true)}
              className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#E8E6E1] bg-white px-4 py-2 text-[13px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
            >
              <FolderPlus size={15} weight="duotone" />
              Buat Proyek
            </button>
            <Link
              to="/audit/new"
              className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
            >
              <Play size={13} weight="fill" />
              Langsung Audit
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((project, idx) => (
            <Link
              key={project.id}
              to={`/projects/${project.id}`}
              style={{ ['--stagger-i' as string]: idx }}
              className="stagger-item surface-interactive group flex min-w-0 flex-col justify-between overflow-hidden p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#F7F6F3]"
                      style={{ backgroundColor: project.color }}
                    >
                      <FolderSimple size={20} weight="duotone" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[#141413]">
                        {project.name}
                      </h2>
                      <div className="font-mono text-[11px] text-[#5C5B57]">
                        {project.runsCount} laporan tersimpan
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {project.latestRun?.status === 'completed' ? (
                      <ScorePill
                        score={project.latestRun.overallScore}
                        grade={project.latestRun.overallGrade}
                      />
                    ) : project.latestRun?.status === 'running' ? (
                      <span className="rounded-full border border-[#CAE0F3] bg-[#EBF3FB] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1D5B8A]">
                        RUNNING
                      </span>
                    ) : (
                      <span className="rounded-full border border-[#E8E6E1] bg-[#F2F0EB] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#6B6A66]">
                        BARU
                      </span>
                    )}
                    <button
                      onClick={(e) => void handleDelete(e, project)}
                      className="pressable rounded-md p-1.5 text-[#9A9893] opacity-0 transition-opacity duration-150 hover:bg-[#FCECEC] hover:text-[#9B2C2C] group-hover:opacity-100"
                      title="Hapus proyek"
                      aria-label={`Hapus ${project.name}`}
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                </div>

                {project.description && (
                  <p className="mt-3 line-clamp-2 text-[13px] text-[#6B6A66]">{project.description}</p>
                )}

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  {project.latestRun?.status === 'completed' && (
                    <ReadinessBadge status={project.latestRun.readinessStatus} />
                  )}
                  {project.targetUrl && (
                    <span className="inline-flex max-w-full items-center gap-1 truncate rounded border border-[#E8E6E1] bg-[#FBFBFA] px-2 py-0.5 font-mono text-[11px] text-[#6B6A66]">
                      <GlobeHemisphereWest size={12} className="shrink-0" />
                      <span className="truncate">{project.targetUrl}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#E8E6E1] pt-3 text-[12px] text-[#6B6A66]">
                <span className="font-mono text-[11px]">
                  {project.latestRun ? formatDateTime(project.latestRun.createdAt) : 'Belum pernah diaudit'}
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#141413]">
                  Buka Workspace
                  <ArrowUpRight size={13} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Create Project Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/45 p-4 backdrop-blur-xs">
          <div className="modal-panel max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#E8E6E1] bg-white p-6">
            <div className="flex items-center justify-between border-b border-[#E8E6E1] pb-4">
              <div>
                <h2 className="text-[16px] font-semibold text-[#141413]">Buat Folder Proyek Baru</h2>
                <p className="text-[12px] text-[#6B6A66]">
                  Tarik langsung folder proyekmu atau isi URL target default.
                </p>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="pressable rounded-md p-1.5 text-[#6B6A66] hover:bg-[#F2F0EB] hover:text-[#141413]"
                aria-label="Tutup modal"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-5 space-y-4">
              <div>
                <label className="block text-[12px] font-semibold text-[#141413]">Nama Proyek *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: NongkrongID, SpeakUp, TokoKu"
                  className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 text-[13px] outline-none focus:border-[#141413]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#141413]">Deskripsi Singkat</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Aplikasi web Final Project / sistem informasi ..."
                  className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 text-[13px] outline-none focus:border-[#141413]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#141413]">
                  URL Target Default (Opsional)
                </label>
                <input
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8000 atau https://app.kamu.id"
                  className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-[#141413]"
                />
              </div>

              <FolderDropzone
                value={repoPath}
                onChange={setRepoPath}
                onProjectNameHint={(folderName) => {
                  if (!name.trim()) setName(folderName);
                }}
              />

              <div>
                <label className="block text-[12px] font-semibold text-[#141413]">Warna Identitas Folder</label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {FOLDER_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setColor(c)}
                      className={`pressable h-6 w-6 rounded-md ${
                        color === c ? 'ring-2 ring-[#141413] ring-offset-2' : ''
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={`Pilih warna ${c}`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-[#E8E6E1] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="pressable rounded-md border border-[#E8E6E1] bg-white px-4 py-2 text-[13px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="pressable rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29] disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Buat Proyek'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
