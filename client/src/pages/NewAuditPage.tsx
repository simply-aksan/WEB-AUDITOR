import {
  CaretDown,
  CaretUp,
  GlobeHemisphereWest,
  Key,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkle,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ALL_AUDIT_CATEGORIES,
  CATEGORY_LABELS,
  SCORING_RUBRICS,
  type AppSettings,
  type AuditCategory,
  type AuditModulesConfig,
  type AuthConfig,
  type Project,
  type RoleAccount,
} from '../../../shared/types';
import { FolderDropzone } from '../components/FolderDropzone';
import { api } from '../lib/api';

const MODULE_OPTIONS: { key: keyof AuditModulesConfig; label: string; desc: string }[] = [
  {
    key: 'functional',
    label: 'Functional, Form & Broken Links',
    desc: 'Multi-page crawl, active broken link checker, error runtime & negative form test',
  },
  {
    key: 'uiux',
    label: 'UI/UX & 5-Viewport Responsive',
    desc: 'Screenshot & evaluasi overflow 1920px, 1366px, 768px, 390px, 320px',
  },
  {
    key: 'accessibility',
    label: 'Multi-Page WCAG 2.1 Audit',
    desc: 'Injeksi axe-core offline hingga 3 halaman utama untuk kontras & aksesibilitas',
  },
  {
    key: 'performance',
    label: 'Performance, Caching & Technical SEO',
    desc: 'Web Vitals (TTFB, FCP, LCP, CLS), Gzip/Brotli, render-blocking, heading & robots.txt',
  },
  {
    key: 'security',
    label: 'Security, CORS, Redirect & RBAC',
    desc: 'Headers, cookies, CORS, Open Redirect, debug panels (/telescope, /_debugbar) & Multi-Role',
  },
  {
    key: 'codeQuality',
    label: 'Deep Code, N+1, Duplication & Env Drift',
    desc: 'Routes, Laravel/React bug detectors, N+1 loop, duplikasi lintas file & .env.example drift',
  },
  {
    key: 'databaseAudit',
    label: 'Database & SoftDeletes Integrity',
    desc: 'Migrations/Prisma/SQL tables, FK constraint & deteksi belongsTo tanpa withTrashed()',
  },
  {
    key: 'runTestSuite',
    label: 'Project Test Suite & CVE Scanner',
    desc: 'Eksekusi PHPUnit/Artisan, Vitest/Jest/NPM test serta Composer & NPM CVE audit',
  },
];

export function NewAuditPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const presetProjectId = searchParams.get('projectId') || '';

  const [projects, setProjects] = useState<Project[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const [projectMode, setProjectMode] = useState<'existing' | 'new'>('existing');
  const [projectId, setProjectId] = useState(presetProjectId);
  const [newProjectName, setNewProjectName] = useState('');

  const [targetUrl, setTargetUrl] = useState('');
  const [repoPath, setRepoPath] = useState('');
  const [maxPages, setMaxPages] = useState(8);

  const [modules, setModules] = useState<AuditModulesConfig>({
    functional: true,
    uiux: true,
    accessibility: true,
    performance: true,
    security: true,
    codeQuality: true,
    databaseAudit: true,
    runTestSuite: true,
  });

  const [rubricId, setRubricId] = useState('trpl-deep');
  const [customWeights, setCustomWeights] = useState<Record<AuditCategory, number>>({
    ...SCORING_RUBRICS[0].weights,
  });

  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthConfig['mode']>('none');
  const [loginUrl, setLoginUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [usernameSelector, setUsernameSelector] = useState('');
  const [passwordSelector, setPasswordSelector] = useState('');
  const [submitSelector, setSubmitSelector] = useState('');
  const [cookies, setCookies] = useState('');
  const [authHeader, setAuthHeader] = useState('');
  const [protectedPathsRaw, setProtectedPathsRaw] = useState('');
  const [adminPathsRaw, setAdminPathsRaw] = useState('');
  const [roles, setRoles] = useState<RoleAccount[]>([]);

  const [useAi, setUseAi] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.listProjects(), api.getSettings()])
      .then(([projList, settingsRes]) => {
        setProjects(projList);
        setSettings(settingsRes.settings);
        const validRubric = SCORING_RUBRICS.some((r) => r.id === settingsRes.settings.defaultRubricId)
          ? settingsRes.settings.defaultRubricId
          : 'trpl-deep';
        setRubricId(validRubric);
        setMaxPages(settingsRes.settings.defaultMaxPages || 8);
        setUseAi(
          settingsRes.settings.aiProvider !== 'none' &&
            Boolean(settingsRes.settings.aiApiKeyConfigured),
        );

        if (projList.length === 0) {
          setProjectMode('new');
        } else {
          const picked = projList.find((p) => p.id === presetProjectId) || projList[0];
          setProjectId(picked.id);
          setTargetUrl(picked.targetUrl || '');
          setRepoPath(picked.repoPath || '');
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi'))
      .finally(() => setLoading(false));
  }, [presetProjectId]);

  const handleProjectChange = (id: string) => {
    setProjectId(id);
    const p = projects.find((item) => item.id === id);
    if (p) {
      setTargetUrl(p.targetUrl || '');
      setRepoPath(p.repoPath || '');
    }
  };

  const addRoleAccount = () => {
    setRoles((prev) => [
      ...prev,
      { roleName: `User/Staff ${prev.length + 1}`, isPrivileged: false, username: '', password: '' },
    ]);
  };

  const totalCustomWeight = ALL_AUDIT_CATEGORIES.reduce(
    (sum, cat) => sum + (Number(customWeights[cat]) || 0),
    0,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!targetUrl.trim() && !repoPath.trim()) {
      setError('Masukkan minimal satu target: URL Website Live atau Drag & Drop Folder / Repo.');
      return;
    }

    setSubmitting(true);
    try {
      let resolvedProjectId = projectId;
      if (projectMode === 'new') {
        if (!newProjectName.trim()) {
          throw new Error('Nama proyek baru wajib diisi.');
        }
        const created = await api.createProject({
          name: newProjectName.trim(),
          targetUrl: targetUrl.trim(),
          repoPath: repoPath.trim(),
        });
        resolvedProjectId = created.id;
      }

      const splitPaths = (raw: string) =>
        raw
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean);

      const protectedPaths = splitPaths(protectedPathsRaw);
      const adminPaths = splitPaths(adminPathsRaw);

      const auth: AuthConfig = {
        mode: authMode,
        loginUrl: loginUrl.trim() || undefined,
        username: username.trim() || undefined,
        password: password || undefined,
        usernameSelector: usernameSelector.trim() || undefined,
        passwordSelector: passwordSelector.trim() || undefined,
        submitSelector: submitSelector.trim() || undefined,
        cookies: cookies.trim() || undefined,
        authHeader: authHeader.trim() || undefined,
        protectedPaths: protectedPaths.length > 0 ? protectedPaths : undefined,
        adminPaths: adminPaths.length > 0 ? adminPaths : undefined,
        roles: roles.filter((r) => r.roleName.trim() && (r.username || r.cookies || r.authHeader)),
      };

      const { runId } = await api.startAudit({
        projectId: resolvedProjectId,
        targetUrl: targetUrl.trim() || undefined,
        repoPath: repoPath.trim() || undefined,
        maxPages,
        modules,
        auth,
        rubricId,
        customWeights: rubricId === 'custom' ? customWeights : undefined,
        useAi,
      });

      navigate(`/audits/${runId}/live`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai audit');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="h-96 animate-pulse rounded-xl border border-[#E8E6E1] bg-white" />;
  }

  const aiReady = Boolean(settings && settings.aiProvider !== 'none' && settings.aiApiKeyConfigured);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#5C5B57]">
          Konfigurasi Deep Audit
        </p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.025em] text-[#141413]">
          Mulai Audit Proyek Baru
        </h1>
        <p className="mt-1 text-[13px] text-[#5C5B57]">
          Tarik folder proyekmu langsung ke dropzone di bawah atau pilih lewat Windows Explorer, tambahkan URL live, lalu jalankan audit 10 dimensi.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-[#F3CECE] bg-[#FCECEC] px-4 py-3 text-[13px] text-[#9B2C2C]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* 1. Target URL & Drag-Drop Folder FIRST (most important interaction!) */}
        <section className="surface-card p-6 space-y-5">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6B6A66]">
            01 · Target Website &amp; Folder Proyek
          </h2>

          <FolderDropzone
            value={repoPath}
            onChange={setRepoPath}
            onProjectNameHint={(folderName) => {
              if (projectMode === 'new' && !newProjectName.trim()) {
                setNewProjectName(folderName);
              }
            }}
          />

          <div className="border-t border-[#E8E6E1] pt-4">
            <label htmlFor="target-url" className="flex items-center gap-1.5 text-[12px] font-semibold text-[#141413]">
              <GlobeHemisphereWest size={14} weight="duotone" />
              URL Website Live / Localhost
            </label>
            <input
              id="target-url"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="http://127.0.0.1:8000 atau https://project-kamu.vercel.app"
              className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2.5 font-mono text-[13px] outline-none transition-[border-color] duration-150 focus:border-[#141413]"
            />
            <p className="mt-1 text-[11px] text-[#5C5B57]">
              Isi keduanya sekaligus (Folder + URL Live) untuk akurasi maksimal ala auditor senior.
            </p>
          </div>

          <div className="pt-1">
            <div className="flex items-center justify-between text-[12px] font-medium text-[#5C5B57]">
              <label htmlFor="max-pages-range">Batas Halaman Crawl</label>
              <span className="font-mono font-semibold text-[#141413]">{maxPages} halaman</span>
            </div>
            <input
              id="max-pages-range"
              type="range"
              min={1}
              max={15}
              value={maxPages}
              onChange={(e) => setMaxPages(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#141413]"
            />
          </div>
        </section>

        {/* 2. Workspace Folder Assignment */}
        <section className="surface-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6B6A66]">
              02 · Simpan ke Folder Workspace
            </h2>
            {projects.length > 0 && (
              <div className="inline-flex rounded-md border border-[#E8E6E1] bg-[#F7F6F3] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setProjectMode('existing')}
                  className={`pressable rounded px-2.5 py-1 font-medium ${
                    projectMode === 'existing' ? 'bg-white text-[#141413]' : 'text-[#6B6A66]'
                  }`}
                >
                  Proyek Ada
                </button>
                <button
                  type="button"
                  onClick={() => setProjectMode('new')}
                  className={`pressable rounded px-2.5 py-1 font-medium ${
                    projectMode === 'new' ? 'bg-white text-[#141413]' : 'text-[#6B6A66]'
                  }`}
                >
                  Buat Baru
                </button>
              </div>
            )}
          </div>

          {projectMode === 'existing' && projects.length > 0 ? (
            <select
              aria-label="Pilih Folder Proyek Workspace"
              value={projectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2.5 text-[13px] font-medium text-[#141413] outline-none focus:border-[#141413]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.targetUrl ? `(${p.targetUrl})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <input
              required
              aria-label="Nama proyek baru"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Nama proyek baru (otomatis terisi saat drag & drop folder)"
              className="w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2.5 text-[13px] outline-none focus:border-[#141413]"
            />
          )}
        </section>

        {/* 3. Modules & 10D Rubric */}
        <section className="surface-card p-6 space-y-5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={15} weight="duotone" className="text-[#6B6A66]" />
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6B6A66]">
              03 · Cakupan Audit &amp; Rubrik 10 Dimensi
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {MODULE_OPTIONS.map((opt) => (
              <label
                key={opt.key}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] transition-[border-color,background-color] duration-150 ${
                  modules[opt.key]
                    ? 'border-[#D3D0C9] bg-white'
                    : 'border-[#E8E6E1] bg-[#FBFBFA] opacity-70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={modules[opt.key]}
                  onChange={(e) => setModules((prev) => ({ ...prev, [opt.key]: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 rounded accent-[#141413]"
                />
                <div>
                  <div className="font-medium text-[#141413]">{opt.label}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[#6B6A66]">{opt.desc}</div>
                </div>
              </label>
            ))}
          </div>

          <div className="space-y-3 border-t border-[#E8E6E1] pt-4">
            <label className="block text-[12px] font-semibold text-[#141413]">
              Template Rubrik Penilaian
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                ...SCORING_RUBRICS,
                {
                  id: 'custom',
                  name: 'Custom 10-Dimensi',
                  description: 'Atur bobot sendiri untuk 10 dimensi penilaian.',
                },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRubricId(r.id)}
                  className={`pressable rounded-lg border p-3.5 text-left ${
                    rubricId === r.id
                      ? 'border-[#141413] bg-[#141413] text-[#F7F6F3]'
                      : 'border-[#E8E6E1] bg-white text-[#141413] hover:bg-[#FBFBFA]'
                  }`}
                >
                  <div className="text-[13px] font-semibold">{r.name}</div>
                  <div
                    className={`mt-0.5 text-[11px] leading-relaxed ${
                      rubricId === r.id ? 'text-[#B8B6B0]' : 'text-[#6B6A66]'
                    }`}
                  >
                    {r.description}
                  </div>
                </button>
              ))}
            </div>

            {rubricId === 'custom' && (
              <div className="rounded-lg border border-[#E8E6E1] bg-[#FBFBFA] p-4 space-y-3">
                <div className="flex items-center justify-between text-[12px] font-medium">
                  <span className="text-[#6B6A66]">Bobot Kustom per Dimensi</span>
                  <span className={`font-mono ${totalCustomWeight === 100 ? 'text-[#245A30]' : 'text-[#8A5A00]'}`}>
                    Total: {totalCustomWeight}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {ALL_AUDIT_CATEGORIES.map((cat) => (
                    <div key={cat}>
                      <label className="block truncate text-[11px] text-[#6B6A66]" title={CATEGORY_LABELS[cat]}>
                        {CATEGORY_LABELS[cat]}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={customWeights[cat]}
                        onChange={(e) =>
                          setCustomWeights((prev) => ({
                            ...prev,
                            [cat]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          }))
                        }
                        className="mt-1 w-full rounded-md border border-[#E8E6E1] bg-white px-2 py-1.5 font-mono text-[12px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 4. Multi-Role Auth & RBAC */}
        <section className="surface-card overflow-hidden">
          <button
            type="button"
            onClick={() => setAuthOpen((o) => !o)}
            className="flex w-full items-center justify-between px-6 py-4 text-left transition-colors duration-150 hover:bg-[#FBFBFA]"
          >
            <div className="flex items-center gap-3">
              <Key size={17} weight="duotone" className="text-[#6B6A66]" />
              <div>
                <div className="text-[13px] font-semibold text-[#141413]">
                  04 · Autentikasi &amp; Uji Kontrol Akses Multi-Role RBAC (Opsional)
                </div>
                <div className="text-[12px] text-[#6B6A66]">
                  Login otomatis, Cookie/Header sesi, proteksi Guest → /admin, &amp; tes privilege escalation.
                </div>
              </div>
            </div>
            {authOpen ? <CaretUp size={15} /> : <CaretDown size={15} />}
          </button>

          {authOpen && (
            <div className="border-t border-[#E8E6E1] p-6 space-y-4">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['none', 'Tanpa Login'],
                    ['form', 'Form Login Otomatis'],
                    ['cookie', 'Cookie Sesi'],
                    ['header', 'Authorization Header'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setAuthMode(mode)}
                    className={`pressable rounded-md border px-3 py-1.5 text-[12px] font-medium ${
                      authMode === mode
                        ? 'border-[#141413] bg-[#141413] text-[#F7F6F3]'
                        : 'border-[#E8E6E1] bg-white text-[#6B6A66] hover:text-[#141413]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {authMode === 'form' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[12px] font-medium text-[#141413]">URL Halaman Login</label>
                    <input
                      value={loginUrl}
                      onChange={(e) => setLoginUrl(e.target.value)}
                      placeholder="http://127.0.0.1:8000/login"
                      className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 font-mono text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#141413]">Email / Username</label>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin@example.com"
                      className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#141413]">Password</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B6A66]">Username Selector (opsional)</label>
                    <input
                      value={usernameSelector}
                      onChange={(e) => setUsernameSelector(e.target.value)}
                      placeholder="Auto-detect"
                      className="mt-1 w-full rounded-md border border-[#E8E6E1] px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#6B6A66]">Password Selector (opsional)</label>
                    <input
                      value={passwordSelector}
                      onChange={(e) => setPasswordSelector(e.target.value)}
                      placeholder="Auto-detect"
                      className="mt-1 w-full rounded-md border border-[#E8E6E1] px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#6B6A66]">Submit Button Selector (opsional)</label>
                    <input
                      value={submitSelector}
                      onChange={(e) => setSubmitSelector(e.target.value)}
                      placeholder="Auto-detect"
                      className="mt-1 w-full rounded-md border border-[#E8E6E1] px-2.5 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                </div>
              )}

              {authMode === 'cookie' && (
                <div>
                  <label className="block text-[12px] font-medium text-[#141413]">Raw Cookie / JSON Array</label>
                  <textarea
                    rows={3}
                    value={cookies}
                    onChange={(e) => setCookies(e.target.value)}
                    placeholder="laravel_session=...; XSRF-TOKEN=..."
                    className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 font-mono text-[12px]"
                  />
                </div>
              )}

              {authMode === 'header' && (
                <div>
                  <label className="block text-[12px] font-medium text-[#141413]">Authorization Header</label>
                  <input
                    value={authHeader}
                    onChange={(e) => setAuthHeader(e.target.value)}
                    placeholder="Bearer eyJ..."
                    className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 font-mono text-[12px]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 border-t border-[#E8E6E1] pt-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[12px] font-medium text-[#141413]">Rute Terproteksi User</label>
                  <input
                    value={protectedPathsRaw}
                    onChange={(e) => setProtectedPathsRaw(e.target.value)}
                    placeholder="/dashboard, /profile"
                    className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 font-mono text-[12px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#141413]">Rute Khusus Admin/Staff</label>
                  <input
                    value={adminPathsRaw}
                    onChange={(e) => setAdminPathsRaw(e.target.value)}
                    placeholder="/admin/dashboard, /admin/users"
                    className="mt-1 w-full rounded-md border border-[#E8E6E1] px-3 py-2 font-mono text-[12px]"
                  />
                </div>
              </div>

              <div className="space-y-2.5 border-t border-[#E8E6E1] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[#141413]">
                    Akun Role Non-Admin Tambahan (Tes Privilege Escalation)
                  </span>
                  <button
                    type="button"
                    onClick={addRoleAccount}
                    className="pressable inline-flex items-center gap-1 rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
                  >
                    <Plus size={12} />
                    Tambah Role
                  </button>
                </div>

                {roles.map((role, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-[#E8E6E1] bg-[#FBFBFA] p-3 sm:grid-cols-4"
                  >
                    <input
                      value={role.roleName}
                      onChange={(e) =>
                        setRoles((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, roleName: e.target.value } : r)),
                        )
                      }
                      placeholder="Role (mis. Peserta)"
                      className="rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px]"
                    />
                    <input
                      value={role.username || ''}
                      onChange={(e) =>
                        setRoles((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, username: e.target.value } : r)),
                        )
                      }
                      placeholder="Email/Username"
                      className="rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px]"
                    />
                    <input
                      type="password"
                      value={role.password || ''}
                      onChange={(e) =>
                        setRoles((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, password: e.target.value } : r)),
                        )
                      }
                      placeholder="Password"
                      className="rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => setRoles((prev) => prev.filter((_, i) => i !== idx))}
                      className="pressable inline-flex items-center justify-center gap-1 rounded-md border border-[#F3CECE] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#9B2C2C] hover:bg-[#FCECEC]"
                    >
                      <Trash size={13} />
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 5. Agentic Deep Code AI Toggle */}
        <section className="surface-card p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#CEE3D1] bg-[#EDF5EE] text-[#245A30]">
                <Sparkle size={18} weight="duotone" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-[#141413]">
                    Agentic Deep Code Review &amp; Synthesis AI
                  </span>
                  {aiReady && (
                    <span className="rounded-full border border-[#CEE3D1] bg-[#EDF5EE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#245A30]">
                      AKTIF · {settings?.aiModel}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[12px] text-[#6B6A66]">
                  {aiReady
                    ? `AI membaca hingga 18 file kode inti bernomor baris untuk mendeteksi bug logika bisnis lintas file, menyusun kritik UI/UX, dan kesimpulan Q&A.`
                    : 'API Key belum aktif. Semua scanner deterministik tetap berjalan 100% tanpa AI.'}
                </p>
                {!aiReady && (
                  <Link
                    to="/settings"
                    className="mt-1 inline-block text-[12px] font-medium text-[#1D5B8A] hover:underline"
                  >
                    Aktifkan API Key di Pengaturan →
                  </Link>
                )}
              </div>
            </div>

            <input
              type="checkbox"
              aria-label="Aktifkan Agentic Deep Code Review AI"
              disabled={!aiReady}
              checked={useAi && aiReady}
              onChange={(e) => setUseAi(e.target.checked)}
              className="h-5 w-5 accent-[#141413] disabled:opacity-40"
            />
          </div>
        </section>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <Link
            to="/"
            className="pressable rounded-md border border-[#E8E6E1] bg-white px-4 py-2.5 text-[13px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
          >
            Batal
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="pressable inline-flex items-center gap-2 rounded-md bg-[#141413] px-5 py-2.5 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29] disabled:opacity-50"
          >
            <Play size={14} weight="fill" />
            {submitting ? 'Memulai Deep Engine...' : 'Mulai Deep Audit Sekarang'}
          </button>
        </div>
      </form>
    </div>
  );
}
