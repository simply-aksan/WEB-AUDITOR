import type { BrowserContext } from 'playwright-core';
import type {
  CrawledPageInfo,
  FeatureInventory,
  FeatureItem,
  Finding,
  TestCaseResult,
} from '../../../shared/types.js';
import type { AuthResult } from './authHelper.js';
import { createFinding } from './findingUtils.js';

export interface WebCrawlOutput {
  findings: Finding[];
  featureInventory: FeatureInventory;
  testCases: TestCaseResult[];
  visitedUrls: string[];
  primaryHtml: string;
  primaryHeaders: Record<string, string>;
}

function normalizeInternalUrl(href: string, base: URL): string | null {
  try {
    const resolved = new URL(href, base);
    if (resolved.origin !== base.origin) return null;
    if (!['http:', 'https:'].includes(resolved.protocol)) return null;
    if (
      /\.(pdf|zip|png|jpg|jpeg|gif|svg|webp|mp4|mp3|woff2?|css|js|ico)$/i.test(resolved.pathname) ||
      /[?&]download=1\b/i.test(resolved.search)
    ) {
      return null;
    }
    resolved.hash = '';
    return resolved.toString().replace(/\/$/, '') || resolved.origin;
  } catch {
    return null;
  }
}

export async function runWebCrawler(
  context: BrowserContext,
  targetUrl: string,
  maxPages: number,
  protectedPaths: string[] | undefined,
  authResult: AuthResult,
  onLog: (msg: string) => void,
): Promise<WebCrawlOutput> {
  const findings: Finding[] = [];
  const pagesInfo: CrawledPageInfo[] = [];
  const testCases: TestCaseResult[] = [];
  const detectedFeatureSet = new Set<string>();
  const featureItems: FeatureItem[] = [];

  const baseUrl = new URL(targetUrl);
  const startUrl = normalizeInternalUrl(targetUrl, baseUrl) || targetUrl;
  const queue: string[] = [startUrl];

  if (protectedPaths && protectedPaths.length > 0) {
    for (const p of protectedPaths) {
      const trimmed = p.trim();
      if (!trimmed) continue;
      const full = normalizeInternalUrl(trimmed, baseUrl);
      if (full && !queue.includes(full)) {
        queue.push(full);
      }
    }
  }

  const visited = new Set<string>();
  const discoveredExternalLinks = new Set<string>();
  let primaryHtml = '';
  let primaryHeaders: Record<string, string> = {};
  let testedEmptyForm = false;

  if (authResult.status === 'authenticated') {
    testCases.push({
      id: 'TC-AUTH-01',
      group: 'auth',
      name: 'Autentikasi Sesi Utama',
      steps: 'Menjalankan konfigurasi autentikasi (Form/Cookie/Header) pada target.',
      expected: 'Sesi terautentikasi aktif untuk mengakses halaman terproteksi.',
      actual: authResult.note || 'Login berhasil.',
      status: 'PASS',
    });
  } else if (authResult.status === 'failed') {
    testCases.push({
      id: 'TC-AUTH-01',
      group: 'auth',
      name: 'Autentikasi Sesi Utama',
      steps: 'Menjalankan konfigurasi autentikasi yang dimasukkan.',
      expected: 'Sesi berhasil login dan masuk ke dashboard.',
      actual: authResult.note || 'Autentikasi gagal.',
      status: 'FAIL',
    });
    findings.push(
      createFinding({
        category: 'functional',
        severity: 'high',
        verificationStatus: 'confirmed',
        title: 'Autentikasi otomatis untuk audit gagal',
        description: authResult.note || 'Tidak dapat masuk menggunakan kredensial/cookie sesi.',
        location: targetUrl,
        affectedRole: 'User / Admin',
        rootCause: 'Kredensial tidak cocok, selector login tidak terdeteksi, atau form login error.',
        expected: 'Proses login berhasil membentuk sesi aktif.',
        actual: authResult.note || 'Login gagal.',
        recommendation:
          'Periksa kembali URL login, kredensial akun demo, atau gunakan mode Cookie / Authorization Header.',
        source: 'runtime',
      }),
    );
  }

  let funcTcCounter = 1;

  while (queue.length > 0 && visited.size < maxPages) {
    const url = queue.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: { url: string; status: number | string }[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text().slice(0, 240));
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message.slice(0, 240));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedRequests.push({ url: res.url(), status: res.status() });
      }
    });
    page.on('requestfailed', (req) => {
      failedRequests.push({
        url: req.url(),
        status: req.failure()?.errorText || 'FAILED',
      });
    });

    const startedAt = Date.now();
    try {
      onLog(`Crawling (${visited.size}/${maxPages}): ${url}`);
      const response = await page
        .goto(url, { waitUntil: 'networkidle', timeout: 25000 })
        .catch(async () => {
          return page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        });
      await page.waitForTimeout(500);

      const loadTimeMs = Date.now() - startedAt;
      const status = response?.status() ?? 0;

      if (visited.size === 1) {
        primaryHtml = await page.content();
        primaryHeaders = response ? await response.allHeaders() : {};
      }

      if (status >= 500) {
        findings.push(
          createFinding({
            category: 'functional',
            severity: 'critical',
            verificationStatus: 'confirmed',
            title: `Runtime Server Crash (HTTP ${status}) pada ${new URL(url).pathname}`,
            description: `Halaman mengembalikan status HTTP ${status} Internal Server Error.`,
            location: url,
            affectedRole: 'Pengguna yang mengakses rute ini',
            reproductionSteps: [`Buka URL ${url} di browser.`],
            rootCause: 'Unhandled exception di server backend saat merender halaman.',
            expected: 'Halaman terbuka normal dengan HTTP 200.',
            actual: `Server mengembalikan HTTP ${status}.`,
            impact: 'Halaman tidak dapat digunakan sama sekali oleh user.',
            recommendation: 'Periksa laravel.log / server error logs untuk memperbaiki exception pada controller/view.',
            source: 'runtime',
          }),
        );
      } else if (status >= 400) {
        findings.push(
          createFinding({
            category: 'functional',
            severity: 'high',
            verificationStatus: 'confirmed',
            title: `Broken Route / Halaman tidak dapat diakses (HTTP ${status})`,
            description: `Tautan internal mengembalikan status HTTP ${status}.`,
            location: url,
            expected: 'Rute internal merespons HTTP 200 (atau redirect 302 valid).',
            actual: `HTTP ${status}.`,
            recommendation: 'Perbaiki routing atau hapus/perbarui tautan rusak.',
            source: 'runtime',
          }),
        );
      }

      const domSummary = await page.evaluate(() => {
        const title = document.title.trim();
        const formsCount = document.querySelectorAll('form').length;
        const links = Array.from(document.querySelectorAll('a[href]')).map(
          (a) => (a as HTMLAnchorElement).getAttribute('href') || '',
        );
        const buttonsCount = document.querySelectorAll(
          'button, input[type="submit"], [role="button"]',
        ).length;
        const headingsCount = document.querySelectorAll('h1, h2, h3').length;

        const brokenImages = Array.from(document.querySelectorAll('img'))
          .filter((img) => img.complete && img.naturalWidth === 0)
          .map((img) => img.getAttribute('src') || img.alt || 'unnamed-img')
          .slice(0, 10);

        const bodyText = (document.body?.innerText || '').slice(0, 4000);
        const hasPasswordInput = Boolean(document.querySelector('input[type="password"]'));
        const hasSearchInput = Boolean(
          document.querySelector(
            'input[type="search"], input[placeholder*="cari" i], input[placeholder*="search" i]',
          ),
        );
        const hasTable = Boolean(document.querySelector('table'));
        const hasFileInput = Boolean(document.querySelector('input[type="file"]'));
        const hasCanvas = document.querySelectorAll('canvas').length > 0;
        const hasNav = Boolean(document.querySelector('nav, header'));
        const hasFooter = Boolean(document.querySelector('footer'));
        const hasPlaceholderText = /(lorem ipsum|coming soon|under construction|segera hadir)/i.test(
          bodyText,
        );

        return {
          title,
          formsCount,
          links,
          buttonsCount,
          headingsCount,
          brokenImages,
          bodyTextLength: bodyText.trim().length,
          bodyTextSample: bodyText.toLowerCase(),
          hasPasswordInput,
          hasSearchInput,
          hasTable,
          hasFileInput,
          hasCanvas,
          hasNav,
          hasFooter,
          hasPlaceholderText,
        };
      });

      const pathname = new URL(url).pathname || '/';
      const significantFailed = failedRequests.filter((r) => !/favicon\.ico$/i.test(r.url));
      const totalPageErrors = consoleErrors.length + pageErrors.length + significantFailed.length;

      // Feature Inventory entry per distinct page/module
      const pageFeatureStatus =
        status >= 500 || status >= 400 || domSummary.bodyTextLength < 15
          ? 'BROKEN'
          : domSummary.hasPlaceholderText
            ? 'PLACEHOLDER'
            : totalPageErrors > 0 || domSummary.brokenImages.length > 0
              ? 'PARTIAL'
              : 'WORKING';

      featureItems.push({
        id: `feat-${visited.size}`,
        module: pathname,
        name: domSummary.title || pathname,
        description: `${domSummary.formsCount} form, ${domSummary.buttonsCount} tombol aksi, ${domSummary.links.length} tautan.`,
        role: authResult.status === 'authenticated' ? 'Authenticated / Public' : 'Guest / Public',
        status: pageFeatureStatus,
        notes:
          pageFeatureStatus === 'WORKING'
            ? `HTTP ${status} (${loadTimeMs} ms)`
            : pageFeatureStatus === 'PLACEHOLDER'
              ? 'Terdapat teks placeholder/coming soon di halaman.'
              : `HTTP ${status}, ${totalPageErrors} error runtime/network, ${domSummary.brokenImages.length} broken img.`,
      });

      // Functional Test Case per crawled page
      testCases.push({
        id: `TC-FUNC-${String(funcTcCounter++).padStart(2, '0')}`,
        group: 'functional',
        name: `Render & Stabilitas Halaman ${pathname}`,
        steps: `Navigasi ke ${url}, tunggu networkidle, cek status HTTP, console & network.`,
        expected: 'HTTP 200, konten ter-render, 0 console/page error, 0 failed request, 0 broken image.',
        actual: `HTTP ${status} (${loadTimeMs} ms), ${consoleErrors.length + pageErrors.length} JS err, ${significantFailed.length} net err, ${domSummary.brokenImages.length} broken img.`,
        status: status >= 200 && status < 400 && totalPageErrors === 0 && domSummary.brokenImages.length === 0 ? 'PASS' : 'FAIL',
      });

      // Interactive Negative Form Validation Test (safe empty submit on first non-destructive form, e.g. login/search)
      if (!testedEmptyForm && domSummary.formsCount > 0 && status >= 200 && status < 300) {
        const isSafeForm =
          domSummary.hasPasswordInput ||
          /login|masuk|register|daftar|contact|kontak/i.test(pathname + ' ' + domSummary.bodyTextSample);
        if (isSafeForm) {
          testedEmptyForm = true;
          const submitBtn = page.locator('form button[type="submit"], form input[type="submit"]').first();
          if ((await submitBtn.count()) > 0 && (await submitBtn.isVisible().catch(() => false))) {
            onLog(`Menguji validasi form kosong (negative test) pada ${pathname}...`);
            const preErrs = pageErrors.length;
            let formStatus = 200;
            const onResp = (r: { status: () => number; request: () => { method: () => string } }) => {
              if (r.request().method() !== 'GET') formStatus = Math.max(formStatus, r.status());
            };
            page.on('response', onResp);
            await submitBtn.click().catch(() => undefined);
            await page.waitForTimeout(700);
            page.off('response', onResp);

            const crashed = formStatus >= 500 || pageErrors.length > preErrs;
            testCases.push({
              id: 'TC-VAL-01',
              group: 'validation',
              name: `Validasi Submit Form Kosong (${pathname})`,
              steps: `Buka ${url}, klik tombol submit tanpa mengisi input wajib.`,
              expected: 'Browser HTML5 validation atau pesan error validasi (422/alert) muncul tanpa crash 500.',
              actual: crashed
                ? `Crash terdeteksi (HTTP ${formStatus}, JS errors baru: ${pageErrors.length - preErrs}).`
                : 'Form menolak input kosong dengan aman tanpa HTTP 500 / crash JS.',
              status: crashed ? 'FAIL' : 'PASS',
            });

            if (crashed) {
              findings.push(
                createFinding({
                  category: 'functional',
                  severity: 'high',
                  verificationStatus: 'confirmed',
                  title: `Crash saat submit form kosong pada ${pathname}`,
                  description: 'Mengirim form tanpa mengisi data memicu HTTP 500 atau uncaught JS exception.',
                  location: url,
                  reproductionSteps: [`Buka ${url}`, 'Langsung klik tombol submit tanpa mengisi field.'],
                  rootCause: 'Validasi input sisi client/server belum menangani payload kosong secara aman.',
                  expected: 'Muncul pesan validasi ramah pengguna (HTTP 422 / HTML5 required).',
                  actual: `HTTP ${formStatus} / JS exception.`,
                  recommendation: 'Tambahkan validasi required di HTML/frontend serta FormRequest / schema validation di backend.',
                  source: 'runtime',
                }),
              );
            }
          }
        }
      }

      // Feature detection tags
      if (domSummary.hasNav) detectedFeatureSet.add('Navigation Header');
      if (domSummary.hasFooter) detectedFeatureSet.add('Footer Section');
      if (domSummary.hasPasswordInput || /login|masuk|register|daftar/i.test(url + ' ' + domSummary.bodyTextSample)) {
        detectedFeatureSet.add('Authentication / Login');
      }
      if (domSummary.hasSearchInput) detectedFeatureSet.add('Search / Filter');
      if (domSummary.hasTable) detectedFeatureSet.add('Data Table / Listing');
      if (domSummary.formsCount > 0) detectedFeatureSet.add('Interactive Forms');
      if (domSummary.hasFileInput) detectedFeatureSet.add('File Upload');
      if (domSummary.hasCanvas) detectedFeatureSet.add('Charts / Data Visualization');
      if (/dashboard|admin|analytics|statistik/i.test(url + ' ' + domSummary.bodyTextSample)) {
        detectedFeatureSet.add('Dashboard / Analytics');
      }
      if (/cart|keranjang|checkout|bayar|payment|qris|midtrans/i.test(domSummary.bodyTextSample)) {
        detectedFeatureSet.add('E-Commerce / Payment');
      }

      if (domSummary.hasPlaceholderText) {
        findings.push(
          createFinding({
            category: 'features',
            severity: 'medium',
            verificationStatus: 'confirmed',
            title: `Konten Placeholder / Coming Soon tampil di halaman ${pathname}`,
            description: 'Halaman menampilkan teks "Lorem ipsum" / "Coming soon" / "Segera hadir" pada tampilan pengguna.',
            location: url,
            recommendation: 'Lengkapi fitur/konten sebenarnya atau sembunyikan menu yang belum siap sebelum rilis.',
            source: 'runtime',
          }),
        );
      }

      if (domSummary.bodyTextLength < 15 && status >= 200 && status < 300) {
        findings.push(
          createFinding({
            category: 'functional',
            severity: 'high',
            verificationStatus: 'confirmed',
            title: 'Halaman Blank / Gagal Render',
            description: 'Halaman mengembalikan HTTP 200 namun tidak menampilkan konten teks yang berarti.',
            location: url,
            recommendation: 'Periksa runtime error JS, kegagalan mount React/Vue, atau error template server.',
            source: 'runtime',
          }),
        );
      }

      for (const err of pageErrors.slice(0, 5)) {
        findings.push(
          createFinding({
            category: 'functional',
            severity: 'critical',
            verificationStatus: 'confirmed',
            title: 'Uncaught JavaScript Exception di Runtime',
            description: 'Runtime error JavaScript tidak tertangani sehingga berpotensi memutus interaktivitas halaman.',
            location: url,
            evidence: err,
            recommendation: 'Tangani kondisi null/undefined, gunakan try-catch dan Error Boundary.',
            source: 'runtime',
          }),
        );
      }

      if (consoleErrors.length > 0) {
        findings.push(
          createFinding({
            category: 'functional',
            severity: consoleErrors.length >= 3 ? 'high' : 'medium',
            verificationStatus: 'confirmed',
            title: `${consoleErrors.length} Console Error pada ${pathname}`,
            description: `Terdeteksi ${consoleErrors.length} pesan error pada browser console saat halaman dimuat.`,
            location: url,
            evidence: consoleErrors.slice(0, 3).join('\n'),
            recommendation: 'Selesaikan seluruh error yang tampil di browser DevTools Console.',
            source: 'runtime',
          }),
        );
      }

      if (significantFailed.length > 0) {
        const has5xx = significantFailed.some((r) => typeof r.status === 'number' && r.status >= 500);
        findings.push(
          createFinding({
            category: 'functional',
            severity: has5xx ? 'high' : 'medium',
            verificationStatus: 'confirmed',
            title: `${significantFailed.length} Network Request gagal pada ${pathname}`,
            description: 'Request API atau aset halaman gagal dimuat dengan status 4xx/5xx.',
            location: url,
            evidence: significantFailed
              .slice(0, 5)
              .map((r) => `[${r.status}] ${r.url}`)
              .join('\n'),
            recommendation: 'Periksa endpoint API, symlink storage/aset statis, dan konfigurasi CORS.',
            source: 'runtime',
          }),
        );
      }

      if (domSummary.brokenImages.length > 0) {
        findings.push(
          createFinding({
            category: 'uiDesign',
            severity: 'medium',
            verificationStatus: 'confirmed',
            title: `${domSummary.brokenImages.length} Gambar gagal dimuat (Broken Images) di ${pathname}`,
            description: 'Elemen <img> memiliki naturalWidth = 0 (gagal load / 404).',
            location: url,
            evidence: domSummary.brokenImages.join(', '),
            recommendation: 'Pastikan path gambar valid, symlink storage aktif, dan sediakan gambar fallback.',
            source: 'runtime',
          }),
        );
      }

      for (const href of domSummary.links) {
        const norm = normalizeInternalUrl(href, baseUrl);
        if (
          norm &&
          !visited.has(norm) &&
          !queue.includes(norm) &&
          visited.size + queue.length < maxPages * 2
        ) {
          queue.push(norm);
        } else if (/^https?:\/\//i.test(href) && !href.startsWith(baseUrl.origin)) {
          if (discoveredExternalLinks.size < 15) discoveredExternalLinks.add(href);
        }
      }

      pagesInfo.push({
        url,
        title: domSummary.title || '(Tanpa Judul)',
        status,
        loadTimeMs,
        formsCount: domSummary.formsCount,
        linksCount: domSummary.links.length,
        buttonsCount: domSummary.buttonsCount,
        headingsCount: domSummary.headingsCount,
        consoleErrors: consoleErrors.length + pageErrors.length,
        failedRequests: significantFailed.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/Download is starting/i.test(msg)) {
        onLog(`Link download valid terdeteksi (dilewati dari DOM crawl): ${url}`);
      } else {
        findings.push(
          createFinding({
            category: 'functional',
            severity: 'critical',
            verificationStatus: 'confirmed',
            title: 'Gagal membuka halaman target',
            description: `Browser tidak dapat memuat halaman (${msg}).`,
            location: url,
            recommendation: 'Pastikan server target berjalan, URL benar, dan dapat diakses.',
            source: 'runtime',
          }),
        );
      }
    } finally {
      await page.close();
    }
  }

  // Active Broken Link Checker across unvisited internal queue + external links
  const linksToProbe = [
    ...queue.filter((u) => !visited.has(u)).slice(0, 8),
    ...Array.from(discoveredExternalLinks).slice(0, 10),
  ];
  if (linksToProbe.length > 0) {
    onLog(`Memeriksa ${linksToProbe.length} tautan internal/eksternal (Broken Link Checker)...`);
    const brokenLinks: string[] = [];
    await Promise.all(
      linksToProbe.map(async (linkUrl) => {
        try {
          const controller = new AbortController();
          const t = setTimeout(() => controller.abort(), 4500);
          let res = await fetch(linkUrl, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
          await res.body?.cancel().catch(() => undefined);
          if (res.status === 405 || res.status === 403) {
            res = await fetch(linkUrl, { method: 'GET', redirect: 'follow', signal: controller.signal });
            await res.body?.cancel().catch(() => undefined);
          }
          clearTimeout(t);
          if (res.status === 404 || res.status === 410 || res.status >= 500) {
            brokenLinks.push(`[HTTP ${res.status}] ${linkUrl}`);
          }
        } catch {
          // ignore external timeouts to avoid flaky false positives
        }
      }),
    );

    testCases.push({
      id: 'TC-LINK-01',
      group: 'functional',
      name: `Active Broken Link Check (${linksToProbe.length} tautan)`,
      steps: `Menguji respons HTTP pada ${linksToProbe.length} tautan internal & eksternal yang ditemukan di halaman.`,
      expected: 'Seluruh tautan aktif (tidak mengembalikan 404/410/5xx).',
      actual:
        brokenLinks.length > 0
          ? `FAIL: Ditemukan ${brokenLinks.length} broken links.`
          : `PASS: Semua ${linksToProbe.length} tautan sampel aktif.`,
      status: brokenLinks.length > 0 ? 'FAIL' : 'PASS',
    });

    if (brokenLinks.length > 0) {
      findings.push(
        createFinding({
          category: 'functional',
          severity: 'medium',
          verificationStatus: 'confirmed',
          title: `${brokenLinks.length} Broken Links terdeteksi (404 / 5xx)`,
          description: 'Ditemukan tautan aktif di halaman yang mengarah ke URL rusak atau sudah tidak tersedia.',
          location: targetUrl,
          evidence: brokenLinks.slice(0, 8).join('\n'),
          recommendation: 'Perbarui atau hapus tautan yang mengembalikan 404/410/5xx.',
          source: 'runtime',
        }),
      );
    }
  }

  return {
    findings,
    featureInventory: {
      pages: pagesInfo,
      detectedFeatures: Array.from(detectedFeatureSet),
      items: featureItems,
      authStatus: authResult.status,
      authNote: authResult.note,
    },
    testCases,
    visitedUrls: Array.from(visited),
    primaryHtml,
    primaryHeaders,
  };
}
