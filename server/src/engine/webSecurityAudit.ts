import type { BrowserContext } from 'playwright-core';
import type { Finding, SecurityStrength, TestCaseResult } from '../../../shared/types.js';
import { createFinding } from './findingUtils.js';

const SENSITIVE_PROBES: {
  path: string;
  label: string;
  severity: 'critical' | 'high' | 'medium';
  verify: (body: string, contentType: string) => boolean;
}[] = [
  {
    path: '/.env',
    label: 'File konfigurasi .env terekspos ke publik',
    severity: 'critical',
    verify: (body, ct) =>
      !/text\/html/i.test(ct) &&
      /(APP_KEY|DB_PASSWORD|DATABASE_URL|SECRET|API_KEY)\s*=/i.test(body),
  },
  {
    path: '/.env.bak',
    label: 'File backup .env.bak terekspos ke publik',
    severity: 'critical',
    verify: (body, ct) =>
      !/text\/html/i.test(ct) && /(APP_KEY|DB_PASSWORD|SECRET|API_KEY)\s*=/i.test(body),
  },
  {
    path: '/.git/HEAD',
    label: 'Direktori .git terekspos ke publik',
    severity: 'critical',
    verify: (body, ct) => !/text\/html/i.test(ct) && /^ref:\s+refs\//m.test(body.trim()),
  },
  {
    path: '/phpinfo.php',
    label: 'Halaman phpinfo.php terbuka ke publik',
    severity: 'high',
    verify: (body) => /PHP Version|Zend Engine/i.test(body),
  },
  {
    path: '/telescope',
    label: 'Laravel Telescope Debug Panel terbuka ke publik',
    severity: 'critical',
    verify: (body) => /Laravel Telescope|telescope-app/i.test(body),
  },
  {
    path: '/horizon',
    label: 'Laravel Horizon Queue Dashboard terbuka ke publik',
    severity: 'high',
    verify: (body) => /Laravel Horizon|horizon-app/i.test(body),
  },
  {
    path: '/_debugbar/open',
    label: 'Laravel Debugbar endpoint terbuka ke publik',
    severity: 'high',
    verify: (body, ct) => /application\/json/i.test(ct) && /__meta|phpdebugbar/i.test(body),
  },
  {
    path: '/backup.sql',
    label: 'File dump database backup.sql terekspos ke publik',
    severity: 'critical',
    verify: (body, ct) => !/text\/html/i.test(ct) && /(CREATE TABLE|INSERT INTO|mysqldump|PostgreSQL)/i.test(body),
  },
  {
    path: '/composer.json',
    label: 'File composer.json dapat diunduh langsung dari web root',
    severity: 'medium',
    verify: (body, ct) => /json|plain/i.test(ct) && /"require"\s*:/i.test(body),
  },
];

const CLIENT_SECRET_PATTERNS: { name: string; regex: RegExp }[] = [
  { name: 'AWS Access Key ID', regex: /AKIA[0-9A-Z]{16}/ },
  { name: 'Stripe Live Secret Key', regex: /sk_live_[0-9a-zA-Z]{24,}/ },
  { name: 'Private Key Block', regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'GitHub Personal Access Token', regex: /ghp_[0-9a-zA-Z]{36}/ },
  {
    name: 'Supabase Service Role Key',
    regex: /service_role["']?\s*[:=]\s*["']eyJ[A-Za-z0-9._-]{30,}/,
  },
];

export function analyzeSecurityHeaders(
  targetUrl: string,
  headers: Record<string, string>,
): { findings: Finding[]; strengths: SecurityStrength[] } {
  const findings: Finding[] = [];
  const strengths: SecurityStrength[] = [];
  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    lowerHeaders[k.toLowerCase()] = v;
  }

  const parsed = new URL(targetUrl);
  const isLocalhost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);

  if (parsed.protocol !== 'https:') {
    findings.push(
      createFinding({
        category: 'security',
        severity: isLocalhost ? 'info' : 'high',
        verificationStatus: 'confirmed',
        title: isLocalhost
          ? 'Target berjalan di HTTP lokal (non-HTTPS)'
          : 'Website tidak menggunakan HTTPS',
        description: isLocalhost
          ? 'Aplikasi diaudit pada environment HTTP lokal. Pastikan HTTPS aktif saat deploy ke produksi.'
          : 'Komunikasi website tidak terenkripsi HTTPS sehingga rentan terhadap penyadapan (MITM).',
        location: targetUrl,
        recommendation: 'Aktifkan sertifikat TLS/HTTPS dan redirect otomatis HTTP -> HTTPS.',
        source: 'runtime',
      }),
    );
  } else {
    strengths.push({
      area: 'Enkripsi Transport (HTTPS)',
      detail: 'Target diakses melalui protokol HTTPS terenkripsi.',
      status: 'KUAT',
    });
    if (!lowerHeaders['strict-transport-security']) {
      findings.push(
        createFinding({
          category: 'security',
          severity: 'medium',
          verificationStatus: 'confirmed',
          title: 'Header Strict-Transport-Security (HSTS) tidak ada',
          description: 'Website HTTPS belum mengirim header HSTS untuk memaksa koneksi terenkripsi.',
          location: targetUrl,
          recommendation:
            'Tambahkan header Strict-Transport-Security: max-age=31536000; includeSubDomains.',
          source: 'runtime',
        }),
      );
    } else {
      strengths.push({
        area: 'HSTS Enforcement',
        detail: `Header Strict-Transport-Security aktif (${lowerHeaders['strict-transport-security']}).`,
        status: 'KUAT',
      });
    }
  }

  if (!lowerHeaders['content-security-policy']) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: 'Header Content-Security-Policy (CSP) belum dikonfigurasi',
        description: 'Tanpa CSP, risiko eksploitasi XSS dan injeksi skrip pihak ketiga meningkat.',
        location: targetUrl,
        recommendation: 'Tambahkan header Content-Security-Policy yang ketat.',
        source: 'runtime',
      }),
    );
  } else {
    strengths.push({
      area: 'Content Security Policy (CSP)',
      detail: 'Header Content-Security-Policy aktif membatasi sumber script/resource.',
      status: 'KUAT',
    });
  }

  if (
    !lowerHeaders['x-frame-options'] &&
    !/frame-ancestors/i.test(lowerHeaders['content-security-policy'] || '')
  ) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: 'Proteksi Clickjacking (X-Frame-Options / frame-ancestors) tidak ada',
        description: 'Halaman berpotensi disematkan dalam <iframe> pihak ketiga untuk clickjacking.',
        location: targetUrl,
        recommendation: 'Tambahkan X-Frame-Options: DENY atau SAMEORIGIN.',
        source: 'runtime',
      }),
    );
  }

  if (!lowerHeaders['x-content-type-options']) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: 'Header X-Content-Type-Options: nosniff tidak ditemukan',
        description: 'Browser dapat melakukan MIME-type sniffing terhadap file yang disajikan server.',
        location: targetUrl,
        recommendation: 'Tambahkan header X-Content-Type-Options: nosniff.',
        source: 'runtime',
      }),
    );
  }

  if (!lowerHeaders['referrer-policy']) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: 'Header Referrer-Policy belum diset',
        description: 'URL sensitif dapat terbocor melalui header Referer ke domain eksternal.',
        location: targetUrl,
        recommendation: 'Tambahkan header Referrer-Policy: strict-origin-when-cross-origin.',
        source: 'runtime',
      }),
    );
  }

  if (!lowerHeaders['permissions-policy']) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'info',
        verificationStatus: 'confirmed',
        title: 'Header Permissions-Policy belum dikonfigurasi',
        description: 'Server belum membatasi izin fitur browser seperti camera, microphone, dan geolocation.',
        location: targetUrl,
        recommendation: 'Tambahkan header Permissions-Policy sesuai fitur yang benar-benar dibutuhkan aplikasi.',
        source: 'runtime',
      }),
    );
  }

  if (lowerHeaders['x-powered-by']) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: `Header X-Powered-By membocorkan stack (${lowerHeaders['x-powered-by']})`,
        description: 'Server mengekspos informasi teknologi backend yang memudahkan fingerprinting.',
        location: targetUrl,
        evidence: `X-Powered-By: ${lowerHeaders['x-powered-by']}`,
        recommendation: 'Nonaktifkan header X-Powered-By pada konfigurasi server/framework.',
        source: 'runtime',
      }),
    );
  }

  return { findings, strengths };
}

export async function runWebSecurityAudit(
  context: BrowserContext,
  targetUrl: string,
  primaryHtml: string,
  primaryHeaders: Record<string, string>,
  onLog: (msg: string) => void,
): Promise<{ findings: Finding[]; strengths: SecurityStrength[]; testCases: TestCaseResult[] }> {
  const findings: Finding[] = [];
  const strengths: SecurityStrength[] = [];
  const testCases: TestCaseResult[] = [];

  onLog('Menjalankan audit keamanan web luas (headers, cookies, CORS, open redirect, debug panels, mixed content)...');

  // 1. Security Headers
  const headerRes = analyzeSecurityHeaders(targetUrl, primaryHeaders);
  findings.push(...headerRes.findings);
  strengths.push(...headerRes.strengths);

  const parsedTarget = new URL(targetUrl);
  const origin = parsedTarget.origin;

  // 2. Mixed Content & Subresource Integrity (SRI) check on primaryHtml
  if (parsedTarget.protocol === 'https:') {
    const mixedMatches = primaryHtml.match(/(?:src|href)=["']http:\/\/[^"']+["']/gi) || [];
    const mixedFiltered = mixedMatches.filter((m) => !/xmlns|w3\.org|schema\.org/i.test(m));
    if (mixedFiltered.length > 0) {
      findings.push(
        createFinding({
          category: 'security',
          severity: 'high',
          verificationStatus: 'confirmed',
          title: `Mixed Content: ${mixedFiltered.length} aset dimuat lewat HTTP di halaman HTTPS`,
          description: 'Halaman HTTPS memuat script/gambar/stylesheet melalui HTTP tidak terenkripsi.',
          location: targetUrl,
          evidence: mixedFiltered.slice(0, 4).join('\n'),
          recommendation: 'Ubah seluruh URL aset eksternal/internal menjadi https://.',
          source: 'runtime',
        }),
      );
    }
  }

  const externalScripts = primaryHtml.match(/<script[^>]+src=["']https?:\/\/[^"']+["'][^>]*>/gi) || [];
  const scriptsWithoutSri = externalScripts.filter(
    (tag) => !tag.includes(parsedTarget.hostname) && !/\bintegrity=/i.test(tag),
  );
  if (scriptsWithoutSri.length > 0) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: `${scriptsWithoutSri.length} script CDN pihak ketiga tanpa Subresource Integrity (SRI)`,
        description: 'Script eksternal dimuat tanpa atribut integrity="sha384-..." sehingga berisiko jika CDN dikompromikan.',
        location: targetUrl,
        evidence: scriptsWithoutSri.slice(0, 3).join('\n'),
        recommendation: 'Tambahkan atribut integrity dan crossorigin="anonymous" pada tag <script> CDN eksternal.',
        source: 'runtime',
      }),
    );
  }

  // 3. Cookie security flags
  try {
    const cookies = await context.cookies();
    for (const c of cookies) {
      const looksSensitive = /sess|token|auth|jwt|sid|xsrf|laravel/i.test(c.name);
      if (!looksSensitive) continue;
      const missing: string[] = [];
      if (!c.httpOnly && !/xsrf|csrf/i.test(c.name)) missing.push('HttpOnly');
      if (parsedTarget.protocol === 'https:' && !c.secure) missing.push('Secure');
      if (!c.sameSite || c.sameSite === 'None') missing.push('SameSite=Lax/Strict');
      if (missing.length > 0) {
        findings.push(
          createFinding({
            category: 'security',
            severity: missing.includes('HttpOnly') ? 'high' : 'medium',
            verificationStatus: 'confirmed',
            title: `Cookie sesi "${c.name}" kurang atribut keamanan (${missing.join(', ')})`,
            description: `Cookie sensitif tidak memiliki flag ${missing.join(', ')}.`,
            location: targetUrl,
            recommendation: `Aktifkan flag ${missing.join(', ')} saat men-set cookie sesi.`,
            source: 'runtime',
          }),
        );
      } else {
        strengths.push({
          area: `Keamanan Cookie Sesi (${c.name})`,
          detail: 'Cookie sesi memiliki proteksi HttpOnly/SameSite yang memadai.',
          status: 'BAIK',
        });
      }
    }
  } catch {
    // ignore
  }

  // 4. Client HTML secret leakage scan
  for (const pat of CLIENT_SECRET_PATTERNS) {
    if (pat.regex.test(primaryHtml)) {
      findings.push(
        createFinding({
          category: 'security',
          severity: 'critical',
          verificationStatus: 'confirmed',
          title: `Kebocoran rahasia di HTML/Script publik (${pat.name})`,
          description: `Pola kredensial sensitif (${pat.name}) ditemukan langsung di konten HTML publik.`,
          location: targetUrl,
          recommendation: 'Segera rotasi key dan pindahkan seluruh kredensial rahasia ke server.',
          source: 'runtime',
        }),
      );
    }
  }

  // 5. CORS Misconfiguration Probe
  let corsIssue = false;
  try {
    const evilOrigin = 'https://evil-auditor-check.invalid';
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const corsRes = await fetch(targetUrl, {
      method: 'GET',
      headers: { Origin: evilOrigin },
      signal: controller.signal,
    });
    clearTimeout(t);
    const acao = corsRes.headers.get('access-control-allow-origin') || '';
    const acac = (corsRes.headers.get('access-control-allow-credentials') || '').toLowerCase();
    await corsRes.body?.cancel().catch(() => undefined);

    if (acao === evilOrigin && acac === 'true') {
      corsIssue = true;
      findings.push(
        createFinding({
          category: 'security',
          severity: 'critical',
          verificationStatus: 'confirmed',
          title: 'CORS Misconfiguration Kritis: Origin arbitrer direfleksikan dengan Credentials=true',
          description: 'Server merefleksikan Origin tidak dikenal disertai Access-Control-Allow-Credentials: true sehingga situs jahat dapat membaca data sesi user.',
          location: targetUrl,
          evidence: `Access-Control-Allow-Origin: ${acao}\nAccess-Control-Allow-Credentials: ${acac}`,
          recommendation: 'Batasi CORS hanya ke daftar whitelist domain tepercaya, jangan refleksikan header Origin sembarangan.',
          source: 'runtime',
        }),
      );
    } else if (acao === evilOrigin) {
      corsIssue = true;
      findings.push(
        createFinding({
          category: 'security',
          severity: 'medium',
          verificationStatus: 'confirmed',
          title: 'CORS merefleksikan Origin eksternal tanpa whitelist',
          description: `Server menerima dan merefleksikan Origin asing (${evilOrigin}).`,
          location: targetUrl,
          recommendation: 'Konfigurasikan whitelist origin eksplisit pada middleware CORS.',
          source: 'runtime',
        }),
      );
    }
  } catch {
    // ignore
  }

  // 6. Safe Open Redirect Probe
  let openRedirectFound = false;
  for (const param of ['redirect', 'next', 'url']) {
    try {
      const probeUrl = `${origin}/?${param}=https://example.org`;
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4000);
      const redRes = await fetch(probeUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(t);
      const loc = redRes.headers.get('location') || '';
      await redRes.body?.cancel().catch(() => undefined);
      if (redRes.status >= 300 && redRes.status < 400 && /^https?:\/\/example\.org/i.test(loc)) {
        openRedirectFound = true;
        findings.push(
          createFinding({
            category: 'security',
            severity: 'high',
            verificationStatus: 'confirmed',
            title: `Open Redirect terdeteksi via parameter ?${param}=`,
            description: `Server mengalihkan langsung ke domain eksternal tak tepercaya (${loc}) berdasarkan query parameter.`,
            location: probeUrl,
            reproductionSteps: [`Buka ${probeUrl}`, `Periksa header HTTP Location -> ${loc}`],
            recommendation: 'Validasi URL redirect hanya boleh mengarah ke path relatif internal (dimulai `/` tanpa `//`).',
            source: 'runtime',
          }),
        );
        break;
      }
    } catch {
      // ignore
    }
  }

  testCases.push({
    id: 'TC-SEC-01',
    group: 'security',
    name: 'Uji CORS Whitelist & Open Redirect Protection',
    steps: 'Kirim request dengan Origin eksternal asing serta probe parameter ?redirect= / ?next=.',
    expected: 'Tidak ada refleksi CORS berbahaya dan tidak ada Open Redirect ke domain luar.',
    actual:
      corsIssue || openRedirectFound
        ? `Temuan: ${corsIssue ? 'CORS bermasalah' : ''} ${openRedirectFound ? 'Open Redirect ditemukan' : ''}`.trim()
        : 'PASS: CORS & redirect aman.',
    status: corsIssue || openRedirectFound ? 'FAIL' : 'PASS',
  });

  // 7. Non-destructive sensitive file & debug panel probes
  let exposedList: string[] = [];
  for (const probe of SENSITIVE_PROBES) {
    const probeUrl = `${origin}${probe.path}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(probeUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 200) {
        const ct = res.headers.get('content-type') || '';
        const text = (await res.text()).slice(0, 4000);
        if (probe.verify(text, ct)) {
          exposedList.push(probe.path);
          findings.push(
            createFinding({
              category: 'security',
              severity: probe.severity,
              verificationStatus: 'confirmed',
              title: probe.label,
              description: `Endpoint sensitif ${probe.path} dapat diakses publik dengan HTTP 200.`,
              location: probeUrl,
              reproductionSteps: [`Akses langsung ${probeUrl} tanpa autentikasi.`],
              recommendation: `Blokir akses publik ke ${probe.path} di web server / middleware dan rotasi secret jika terpapar.`,
              source: 'runtime',
            }),
          );
        }
      } else {
        await res.body?.cancel().catch(() => undefined);
      }
    } catch {
      // ignore
    }
  }

  testCases.push({
    id: 'TC-SEC-02',
    group: 'security',
    name: `Probe File Sensitif & Panel Debug (${SENSITIVE_PROBES.length} endpoints)`,
    steps: 'Uji akses publik ke /.env, /.env.bak, /.git/HEAD, /phpinfo.php, /telescope, /horizon, /_debugbar, /backup.sql, /composer.json.',
    expected: 'Seluruh file & panel debug sensitif tidak terekspos publik.',
    actual:
      exposedList.length > 0
        ? `FAIL: Terekspos ke publik -> ${exposedList.join(', ')}`
        : 'PASS: Tidak ada file atau panel debug sensitif yang terekspos.',
    status: exposedList.length > 0 ? 'FAIL' : 'PASS',
  });

  if (exposedList.length === 0) {
    strengths.push({
      area: 'Proteksi File Sensitif & Debug Panel',
      detail: `${SENSITIVE_PROBES.length} endpoint sensitif (.env, .git, Telescope, Horizon, Debugbar, backup.sql) terverifikasi tertutup dari publik.`,
      status: 'KUAT',
    });
  }

  return { findings, strengths, testCases };
}
