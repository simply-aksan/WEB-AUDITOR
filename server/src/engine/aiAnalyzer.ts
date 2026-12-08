import fs from 'node:fs';
import path from 'node:path';
import type {
  AiSynthesis,
  AppSettings,
  AuditCategory,
  CategoryScore,
  CodeAuditSummary,
  ConclusionQA,
  DatabaseAuditSummary,
  FeatureInventory,
  Finding,
  MissingFeatureItem,
  PerformanceMetrics,
  Severity,
  TestSuiteSummary,
} from '../../../shared/types.js';
import { createFinding } from './findingUtils.js';

interface AiDeepAuditInput {
  projectName: string;
  targetUrl?: string;
  repoWorkingDir?: string;
  allRelativeFiles?: string[];
  findings: Finding[];
  featureInventory?: FeatureInventory;
  performanceMetrics?: PerformanceMetrics;
  codeSummary?: CodeAuditSummary;
  databaseAudit?: DatabaseAuditSummary;
  testSuiteSummary?: TestSuiteSummary;
}

interface AiSynthesisInput extends AiDeepAuditInput {
  overallScore: number;
  overallGrade: string;
  readinessStatus: string;
  rubricName: string;
  categoryScores: CategoryScore[];
}

function scoreFilePriority(relPath: string): number {
  const lower = relPath.toLowerCase();
  if (/\.(test|spec)\.|^tests?\/|node_modules|vendor|dist\/|build\//i.test(lower)) return -10;
  if (/\.(png|jpg|jpeg|svg|ico|woff2?|lock|map|css|scss)$/i.test(lower)) return -10;
  if (!/\.(ts|tsx|js|jsx|mjs|php|py|go|vue|svelte|prisma|sql|json|example)$/i.test(lower)) return -10;

  let score = 10; // Baseline so non-Laravel/Express repos (Python, Go, Vue, etc.) are still included
  if (/^routes\/(web|api)\.php$/i.test(lower)) score += 100;
  if (/middleware|guard|auth|role|policy/i.test(lower)) score += 85;
  if (/controller|service|livewire|handler/i.test(lower)) score += 80;
  if (/model|schema\.prisma|database\/migrations/i.test(lower)) score += 75;
  if (/checkout|payment|midtrans|stripe|order|cart|vip|admin/i.test(lower)) score += 70;
  if (/layouts?[\\/].*\.blade\.php$/i.test(lower)) score += 65;
  if (/server\/src\/(routes|engine|db)/i.test(lower)) score += 60;
  if (/src\/(pages|app|api|lib)\//i.test(lower)) score += 45;
  if (/\.env\.example$|bootstrap\/app\.php$/i.test(lower)) score += 50;
  return score;
}

function buildNumberedCodeBundle(
  workingDir: string,
  allRelativeFiles: string[],
  maxChars = 58000,
  maxFiles = 18,
): { bundleText: string; inspectedFiles: string[] } {
  const ranked = allRelativeFiles
    .map((rel) => ({ rel, score: scoreFilePriority(rel) }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxFiles * 2);

  const chunks: string[] = [];
  const inspectedFiles: string[] = [];
  let usedChars = 0;

  for (const item of ranked) {
    if (inspectedFiles.length >= maxFiles || usedChars >= maxChars) break;
    const full = path.join(workingDir, item.rel);
    try {
      const stat = fs.statSync(full);
      if (stat.size > 48 * 1024) continue;
      const raw = fs.readFileSync(full, 'utf-8');
      const allLines = raw.split('\n');
      const limit = 260;
      const numbered = allLines
        .slice(0, limit)
        .map((line, idx) => `${idx + 1}: ${line}`)
        .join('\n');
      const truncNote =
        allLines.length > limit
          ? `\n// [EXCERPT TRUNCATED AT LINE ${limit} OF ${allLines.length} TOTAL LINES FOR PROMPT BUDGET — DO NOT REPORT THIS TRUNCATION AS A BUG]\n`
          : '\n';
      const chunk = `=== FILE: ${item.rel} (${allLines.length} lines) ===\n${numbered}${truncNote}`;
      if (usedChars + chunk.length > maxChars && inspectedFiles.length > 0) continue;
      chunks.push(chunk);
      inspectedFiles.push(item.rel);
      usedChars += chunk.length;
    } catch {
      // ignore
    }
  }

  return { bundleText: chunks.join('\n'), inspectedFiles };
}

function extractGeminiText(json: {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}): string {
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const nonThought = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text!)
    .join('');
  if (nonThought.trim()) return nonThought;
  return parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text!)
    .join('');
}

async function callLlmJson(
  settings: AppSettings,
  prompt: string,
  timeoutMs = 55000,
): Promise<{ text: string; provider: string; model: string } | null> {
  if (settings.aiProvider === 'gemini') {
    const primaryModel = settings.aiModel?.trim() || 'gemini-3.5-flash';
    const candidates = Array.from(
      new Set([primaryModel, 'gemini-3.5-flash', 'gemini-3.5-flash-lite']),
    );

    for (const model of candidates) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.aiApiKey.trim())}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (res.status === 404 || res.status === 503) {
          await res.body?.cancel().catch(() => undefined);
          continue; // try fallback Gemini model
        }
        if (!res.ok) {
          await res.body?.cancel().catch(() => undefined);
          return null;
        }

        const json = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
        };
        const text = extractGeminiText(json);
        if (text.trim()) {
          return { text, provider: 'Gemini', model };
        }
      } catch {
        clearTimeout(timeout);
      }
    }
    return null;
  }

  if (settings.aiProvider === 'openai') {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const model = settings.aiModel || 'gpt-4o-mini';
      const baseUrl = (settings.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.aiApiKey.trim()}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: 'You are a strict Lead QA & Security Auditor. Output strictly valid JSON in Indonesian.',
            },
            { role: 'user', content: prompt },
          ],
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = json.choices?.[0]?.message?.content || '';
      return text ? { text, provider: 'OpenAI', model } : null;
    } catch {
      clearTimeout(timeout);
      return null;
    }
  }

  return null;
}

export async function testAiConnection(
  settings: AppSettings,
): Promise<{ ok: boolean; provider?: string; model?: string; message: string }> {
  if (settings.aiProvider === 'none' || !settings.aiApiKey.trim()) {
    return {
      ok: false,
      message: 'Provider AI belum aktif atau API Key belum diisi.',
    };
  }
  const res = await callLlmJson(
    settings,
    'Balas dengan JSON valid persis seperti ini: {"status":"connected","note":"Siap mengaudit"}',
    18000,
  );
  if (!res) {
    return {
      ok: false,
      message: `Gagal terhubung ke ${settings.aiProvider} (${settings.aiModel}). Periksa API Key atau nama model.`,
    };
  }
  return {
    ok: true,
    provider: res.provider,
    model: res.model,
    message: `Koneksi berhasil! Aktif menggunakan ${res.provider} (${res.model}).`,
  };
}

function parseJsonSafe<T>(raw: string): T | null {
  try {
    const cleaned = raw
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const VALID_CATEGORIES = new Set<AuditCategory>([
  'functional',
  'features',
  'uiDesign',
  'ux',
  'security',
  'codeQuality',
  'responsive',
  'performance',
  'database',
  'businessLogic',
]);

const VALID_SEVERITIES = new Set<Severity>(['critical', 'high', 'medium', 'low', 'info']);

export async function runAgenticCodeBugHunter(
  settings: AppSettings,
  input: AiDeepAuditInput,
  onLog: (msg: string) => void,
): Promise<{ findings: Finding[]; inspectedFiles: string[] }> {
  if (
    settings.aiProvider === 'none' ||
    !settings.aiApiKey.trim() ||
    !input.repoWorkingDir ||
    !input.allRelativeFiles?.length
  ) {
    return { findings: [], inspectedFiles: [] };
  }

  const { bundleText, inspectedFiles } = buildNumberedCodeBundle(
    input.repoWorkingDir,
    input.allRelativeFiles,
  );
  if (inspectedFiles.length === 0) {
    return { findings: [], inspectedFiles: [] };
  }

  onLog(
    `[AI Deep Code Review] Membaca ${inspectedFiles.length} file kode inti dengan ${settings.aiProvider.toUpperCase()} (${settings.aiModel || 'gemini-3.5-flash'})...`,
  );

  const prompt = `Kamu adalah Lead QA Engineer & Application Security Auditor yang sangat teliti dan objektif.
Kamu sedang mengaudit proyek "${input.projectName}". Berikut adalah isi SOURCE CODE AKTUAL bernomor baris dari file-file inti proyek ini.

TUGASMU:
Temukan bug NYATA berbasis bukti kode (JANGAN mengarang atau menulis saran generik tanpa bukti baris kode!). Fokus cari:
1. Bug logika bisnis lintas file (misal: Service mengembalikan key A tapi Controller mengecek key B; urutan sort ASC padahal label "terbaru"; status backend berbeda dengan klaim UI).
2. Crash runtime / Null-pointer pada relasi database / missing guard.
3. Celah keamanan nyata (IDOR, missing auth/role check di controller/route, mass assignment berbahaya, unvalidated file upload, client-side price tampering, path traversal).
4. Fitur rusak/placeholder/error variable yang tidak pernah di-render di view.
5. Duplikasi logika besar atau query N+1 yang nyata di loop.

DAFTAR TEMUAN STATIC YANG SUDAH ADA (jangan duplikasi):
${input.findings.slice(0, 18).map((f) => `- ${f.title} (${f.location || ''})`).join('\n')}

SOURCE CODE PROYEK:
${bundleText}

Balas HANYA JSON valid:
{
  "bugs": [
    {
      "category": "functional|features|uiDesign|ux|security|codeQuality|database|businessLogic",
      "severity": "critical|high|medium|low",
      "verificationStatus": "confirmed|potential",
      "title": "Judul bug spesifik & tajam",
      "description": "Ringkasan masalah",
      "location": "path/file.ext:baris",
      "affectedRole": "Role terdampak (misal Admin / User / Guest)",
      "reproductionSteps": ["Langkah 1", "Langkah 2"],
      "rootCause": "Penyebab teknis menyebut nama fungsi/variabel persis di kode",
      "expected": "Perilaku yang seharusnya",
      "actual": "Perilaku yang terjadi akibat kode tersebut",
      "impact": "Dampak terhadap user/bisnis",
      "evidence": "Cuplikan singkat baris kode bermasalah",
      "recommendation": "Langkah perbaikan konkret"
    }
  ]
}
Kembalikan maksimal 10 bug paling berdampak dan benar-benar terbukti dari kode di atas (boleh array kosong jika kode bersih).`;

  const llmRes = await callLlmJson(settings, prompt, 60000);
  if (!llmRes) {
    onLog('[AI Deep Code Review] Tidak ada respons dari LLM. Melanjutkan dengan temuan deterministik.');
    return { findings: [], inspectedFiles };
  }

  const parsed = parseJsonSafe<{ bugs?: Record<string, unknown>[] }>(llmRes.text);
  const rawBugs = Array.isArray(parsed?.bugs) ? parsed.bugs : [];
  const aiFindings: Finding[] = [];

  for (const b of rawBugs.slice(0, 10)) {
    const cat = VALID_CATEGORIES.has(b.category as AuditCategory)
      ? (b.category as AuditCategory)
      : 'businessLogic';
    const sev = VALID_SEVERITIES.has(b.severity as Severity) ? (b.severity as Severity) : 'medium';
    if (!b.title || !b.description) continue;

    aiFindings.push(
      createFinding({
        category: cat,
        severity: sev,
        verificationStatus: b.verificationStatus === 'confirmed' ? 'confirmed' : 'potential',
        title: String(b.title),
        description: String(b.description),
        location: b.location ? String(b.location) : undefined,
        affectedRole: b.affectedRole ? String(b.affectedRole) : undefined,
        reproductionSteps: Array.isArray(b.reproductionSteps)
          ? b.reproductionSteps.map(String)
          : undefined,
        rootCause: b.rootCause ? String(b.rootCause) : undefined,
        expected: b.expected ? String(b.expected) : undefined,
        actual: b.actual ? String(b.actual) : undefined,
        impact: b.impact ? String(b.impact) : undefined,
        evidence: b.evidence ? String(b.evidence).slice(0, 280) : undefined,
        recommendation: String(b.recommendation || 'Perbaiki implementasi sesuai best practice.'),
        source: 'ai',
      }),
    );
  }

  onLog(`[AI Deep Code Review] ${llmRes.provider} (${llmRes.model}) menemukan ${aiFindings.length} temuan logika/kode mendalam.`);
  return { findings: aiFindings, inspectedFiles };
}

export async function runAiSynthesis(
  settings: AppSettings,
  input: AiSynthesisInput,
  inspectedFiles: string[],
  onLog: (msg: string) => void,
): Promise<AiSynthesis | undefined> {
  if (settings.aiProvider === 'none' || !settings.aiApiKey.trim()) {
    return undefined;
  }

  onLog(`Menjalankan AI Synthesis laporan akhir (${settings.aiProvider} · ${settings.aiModel || 'gemini-3.5-flash'})...`);

  const contextPayload = {
    projectName: input.projectName,
    targetUrl: input.targetUrl,
    overallScore: input.overallScore,
    overallGrade: input.overallGrade,
    readinessStatus: input.readinessStatus,
    rubricName: input.rubricName,
    categoryScores: input.categoryScores
      .filter((c) => c.status === 'SCORED')
      .map((c) => ({ label: c.label, score: c.score, weight: c.weight, rationale: c.rationale })),
    testSuiteSummary: input.testSuiteSummary,
    detectedFeatures: input.featureInventory?.detectedFeatures ?? [],
    crawledPagesCount: input.featureInventory?.pages.length ?? 0,
    databaseTables: input.databaseAudit?.tables.map((t) => t.name) ?? [],
    codeStack: input.codeSummary?.detectedStack ?? [],
    inspectedFiles,
    topFindings: input.findings.slice(0, 22).map((f) => ({
      id: f.id,
      category: f.category,
      severity: f.severity,
      verification: f.verificationStatus,
      title: f.title,
      location: f.location,
      rootCause: f.rootCause,
    })),
  };

  const prompt = `Kamu adalah Lead QA Engineer & Security/UI-UX Auditor. Berdasarkan hasil audit terstruktur berikut untuk proyek "${input.projectName}", susun sintesis laporan mendalam dalam Bahasa Indonesia yang jujur, tegas, dan actionable.

DATA AUDIT:
${JSON.stringify(contextPayload, null, 2)}

Balas HANYA JSON valid:
{
  "executiveSummary": "Ringkasan eksekutif 2-4 kalimat yang objektif tentang kualitas, kekuatan utama, dan kelemahan terbesar proyek.",
  "uxCritique": ["3-5 kritik & rekomendasi konkret untuk peningkatan UI/UX."],
  "missingFeaturesTiered": [
    { "tier": "WAJIB|REKOMENDASI|OPSIONAL", "title": "Nama fitur/perbaikan", "reason": "Alasan pentingnya fitur ini" }
  ],
  "businessLogicNotes": ["2-4 evaluasi alur bisnis / konsistensi fitur."],
  "roadmapNarrative": "Narasi 2 kalimat tentang urutan prioritas perbaikan P0 -> P1 -> P2.",
  "conclusion": "Kesimpulan akhir 2 kalimat terkait status kesiapan (${input.readinessStatus}).",
  "conclusionQA": [
    { "question": "Pertanyaan evaluasi", "verdict": "YA|TIDAK|SEBAGIAN|PERLU PERBAIKAN", "detail": "Penjelasan singkat berbasis bukti" }
  ]
}`;

  const llmRes = await callLlmJson(settings, prompt, 45000);
  if (!llmRes) {
    onLog('AI Synthesis tidak mengembalikan respons. Menggunakan sintesis deterministik.');
    return undefined;
  }

  const parsed = parseJsonSafe<{
    executiveSummary?: string;
    uxCritique?: string[];
    missingFeaturesTiered?: MissingFeatureItem[];
    businessLogicNotes?: string[];
    roadmapNarrative?: string;
    conclusion?: string;
    conclusionQA?: ConclusionQA[];
  }>(llmRes.text);

  if (!parsed?.executiveSummary) return undefined;

  const tiered = Array.isArray(parsed.missingFeaturesTiered)
    ? parsed.missingFeaturesTiered
        .filter((m) => m && m.title)
        .map((m) => ({
          tier: (['WAJIB', 'REKOMENDASI', 'OPSIONAL'].includes(m.tier)
            ? m.tier
            : 'REKOMENDASI') as MissingFeatureItem['tier'],
          title: String(m.title),
          reason: String(m.reason || ''),
        }))
    : [];

  return {
    provider: llmRes.provider,
    model: llmRes.model,
    inspectedFiles,
    executiveSummary: String(parsed.executiveSummary),
    uxCritique: Array.isArray(parsed.uxCritique) ? parsed.uxCritique.map(String) : [],
    missingFeatures: tiered.map((m) => `[${m.tier}] ${m.title}: ${m.reason}`),
    missingFeaturesTiered: tiered,
    businessLogicNotes: Array.isArray(parsed.businessLogicNotes)
      ? parsed.businessLogicNotes.map(String)
      : [],
    roadmapNarrative: String(parsed.roadmapNarrative || ''),
    conclusion: String(parsed.conclusion || ''),
    conclusionQA: Array.isArray(parsed.conclusionQA) ? parsed.conclusionQA : undefined,
  };
}
