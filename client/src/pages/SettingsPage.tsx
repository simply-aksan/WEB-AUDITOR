import {
  CheckCircle,
  CircleNotch,
  FloppyDisk,
  Key,
  PlugsConnected,
  Sparkle,
  Trash,
  XCircle,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { SCORING_RUBRICS, type AppSettings } from '../../../shared/types';
import { api } from '../lib/api';

const GEMINI_MODEL_SUGGESTIONS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-neon',
];

export function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>({
    aiProvider: 'none',
    aiApiKey: '',
    aiApiKeyConfigured: false,
    aiModel: 'gemini-3.5-flash',
    aiBaseUrl: 'https://api.openai.com/v1',
    defaultRubricId: 'trpl-deep',
    defaultMaxPages: 8,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then((res) => setSettings(res.settings))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setTestResult(null);
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      setSavedMsg('Pengaturan berhasil disimpan.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestAi = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      if (settings.aiApiKey.trim()) {
        const saved = await api.updateSettings(settings);
        setSettings(saved.settings);
      }
      const res = await api.testAiConnection();
      setTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mengetes koneksi AI.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setTestResult(null);
    try {
      const res = await api.updateSettings({ clearApiKey: true });
      setSettings(res.settings);
      setSavedMsg('API key berhasil dihapus dari penyimpanan lokal.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="h-80 animate-pulse rounded-xl border border-[#E8E6E1] bg-white" />;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#6B6A66]">
          Konfigurasi Sistem Lokal
        </p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.025em] text-[#141413]">
          Pengaturan &amp; Agentic AI
        </h1>
        <p className="mt-1 text-[13px] text-[#6B6A66]">
          Kelola provider AI (BYOK) untuk Deep Code Review lintas file serta rubrik default 10 dimensi.
        </p>
      </div>

      {savedMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-[#CEE3D1] bg-[#EDF5EE] px-4 py-3 text-[13px] text-[#245A30]">
          <CheckCircle size={16} weight="duotone" />
          {savedMsg}
        </div>
      )}

      {testResult && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-[13px] ${
            testResult.ok
              ? 'border-[#CEE3D1] bg-[#EDF5EE] text-[#245A30]'
              : 'border-[#F3CECE] bg-[#FCECEC] text-[#9B2C2C]'
          }`}
        >
          {testResult.ok ? (
            <CheckCircle size={16} weight="duotone" />
          ) : (
            <XCircle size={16} weight="duotone" />
          )}
          {testResult.message}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        <section className="surface-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkle size={18} weight="duotone" className="text-[#245A30]" />
              <h2 className="text-[15px] font-semibold text-[#141413]">
                Agentic AI Code Auditor (BYOK)
              </h2>
            </div>
            {settings.aiProvider !== 'none' && settings.aiApiKeyConfigured && (
              <span className="rounded-full border border-[#CEE3D1] bg-[#EDF5EE] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#245A30]">
                KEY TERPASANG
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                ['none', 'Nonaktif', '100% Deterministik'],
                ['gemini', 'Google Gemini', 'gemini-3.5-flash'],
                ['openai', 'OpenAI / Compatible', 'GPT / Groq / OpenRouter'],
              ] as const
            ).map(([val, title, sub]) => (
              <button
                type="button"
                key={val}
                onClick={() =>
                  setSettings((prev) => ({
                    ...prev,
                    aiProvider: val,
                    aiModel:
                      val === 'gemini'
                        ? 'gemini-3.5-flash'
                        : val === 'openai'
                          ? 'gpt-4o-mini'
                          : prev.aiModel,
                  }))
                }
                className={`pressable rounded-lg border p-3 text-left ${
                  settings.aiProvider === val
                    ? 'border-[#141413] bg-[#141413] text-[#F7F6F3]'
                    : 'border-[#E8E6E1] bg-white text-[#141413] hover:bg-[#FBFBFA]'
                }`}
              >
                <div className="text-[13px] font-semibold">{title}</div>
                <div
                  className={`mt-0.5 font-mono text-[11px] ${
                    settings.aiProvider === val ? 'text-[#B8B6B0]' : 'text-[#6B6A66]'
                  }`}
                >
                  {sub}
                </div>
              </button>
            ))}
          </div>

          {settings.aiProvider !== 'none' && (
            <div className="space-y-4 border-t border-[#E8E6E1] pt-4">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="ai-api-key" className="flex items-center gap-1.5 text-[12px] font-semibold text-[#141413]">
                    <Key size={13} />
                    API Key (disimpan lokal di SQLite)
                  </label>
                  {settings.aiApiKeyConfigured && (
                    <button
                      type="button"
                      onClick={() => void handleClearKey()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9B2C2C] hover:underline"
                    >
                      <Trash size={12} />
                      Hapus Key
                    </button>
                  )}
                </div>
                <input
                  id="ai-api-key"
                  type="password"
                  value={settings.aiApiKey}
                  onChange={(e) => setSettings((prev) => ({ ...prev, aiApiKey: e.target.value }))}
                  placeholder={
                    settings.aiApiKeyConfigured
                      ? '•••••••••••••••• (Key tersimpan — isi untuk mengganti)'
                      : 'Masukkan API Key...'
                  }
                  className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-[#141413]"
                />
              </div>

              <div>
                <label htmlFor="ai-model" className="block text-[12px] font-semibold text-[#141413]">Nama Model</label>
                <input
                  id="ai-model"
                  value={settings.aiModel}
                  onChange={(e) => setSettings((prev) => ({ ...prev, aiModel: e.target.value }))}
                  placeholder={settings.aiProvider === 'gemini' ? 'gemini-3.5-flash' : 'gpt-4o-mini'}
                  className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-[#141413]"
                />
                {settings.aiProvider === 'gemini' && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {GEMINI_MODEL_SUGGESTIONS.map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() => setSettings((prev) => ({ ...prev, aiModel: m }))}
                        className={`pressable rounded border px-2 py-0.5 font-mono text-[11px] ${
                          settings.aiModel === m
                            ? 'border-[#141413] bg-[#141413] text-[#F7F6F3]'
                            : 'border-[#E8E6E1] bg-[#FBFBFA] text-[#6B6A66] hover:text-[#141413]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {settings.aiProvider === 'openai' && (
                <div>
                  <label className="block text-[12px] font-semibold text-[#141413]">
                    Base URL (OpenAI / OpenRouter / Groq / Ollama)
                  </label>
                  <input
                    value={settings.aiBaseUrl}
                    onChange={(e) => setSettings((prev) => ({ ...prev, aiBaseUrl: e.target.value }))}
                    placeholder="https://api.openai.com/v1"
                    className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-[#141413]"
                  />
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={testing || (!settings.aiApiKeyConfigured && !settings.aiApiKey.trim())}
                  onClick={() => void handleTestAi()}
                  className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#E8E6E1] bg-[#FBFBFA] px-3.5 py-1.5 text-[12px] font-medium text-[#141413] hover:bg-[#F2F0EB] disabled:opacity-45"
                >
                  {testing ? (
                    <CircleNotch size={14} className="animate-spin" />
                  ) : (
                    <PlugsConnected size={14} weight="duotone" />
                  )}
                  {testing ? 'Mengetes koneksi...' : 'Test Koneksi AI'}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="surface-card p-6 space-y-4">
          <h2 className="text-[15px] font-semibold text-[#141413]">Default Konfigurasi Audit</h2>
          <div>
            <label htmlFor="default-rubric" className="block text-[12px] font-semibold text-[#141413]">Rubrik Default</label>
            <select
              id="default-rubric"
              value={settings.defaultRubricId}
              onChange={(e) => setSettings((prev) => ({ ...prev, defaultRubricId: e.target.value }))}
              className="mt-1.5 w-full rounded-md border border-[#E8E6E1] bg-white px-3 py-2 text-[13px]"
            >
              {SCORING_RUBRICS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="default-max-pages" className="block text-[12px] font-semibold text-[#141413]">
              Default Maksimal Halaman Crawl (1–20)
            </label>
            <input
              id="default-max-pages"
              type="number"
              min={1}
              max={20}
              value={settings.defaultMaxPages}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, defaultMaxPages: Number(e.target.value) || 8 }))
              }
              className="mt-1.5 w-32 rounded-md border border-[#E8E6E1] bg-white px-3 py-2 font-mono text-[13px]"
            />
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="pressable inline-flex items-center gap-2 rounded-md bg-[#141413] px-5 py-2.5 text-[13px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29] disabled:opacity-50"
          >
            <FloppyDisk size={15} weight="duotone" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>
    </div>
  );
}
