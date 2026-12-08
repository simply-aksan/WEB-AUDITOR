import type { BrowserContext } from 'playwright-core';
import type { Finding, PerformanceMetrics } from '../../../shared/types.js';
import { createFinding } from './findingUtils.js';

export interface PerfSeoOutput {
  findings: Finding[];
  metrics: PerformanceMetrics;
}

export async function runPerfSeoAudit(
  context: BrowserContext,
  targetUrl: string,
  onLog: (msg: string) => void,
): Promise<PerfSeoOutput> {
  const findings: Finding[] = [];
  const page = await context.newPage();

  let totalRequests = 0;
  let totalTransferBytes = 0;
  const largeAssets: { url: string; kb: number }[] = [];
  let uncompressedTextAssets = 0;
  let uncachedStaticAssets = 0;

  page.on('response', (res) => {
    totalRequests++;
    const headers = res.headers();
    const contentLength = Number(headers['content-length'] || 0);
    const contentType = headers['content-type'] || '';
    const encoding = headers['content-encoding'] || '';
    const cacheControl = headers['cache-control'] || '';

    if (contentLength > 0) {
      totalTransferBytes += contentLength;
      if (contentLength > 400 * 1024) {
        largeAssets.push({ url: res.url(), kb: Math.round(contentLength / 1024) });
      }
      if (contentLength > 30 * 1024 && /(javascript|css|json|html)/i.test(contentType) && !/gzip|br|deflate/i.test(encoding)) {
        uncompressedTextAssets++;
      }
    }

    if (/\.(js|css|woff2?|png|jpg|jpeg|webp|svg)(\?|$)/i.test(res.url()) && !cacheControl) {
      uncachedStaticAssets++;
    }
  });

  let metrics: PerformanceMetrics = {
    totalRequests: 0,
    totalTransferKb: 0,
    largeAssetsCount: 0,
  };

  try {
    onLog('Mengukur Core Web Vitals, kompresi, caching, optimasi aset & SEO teknis...');
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.addInitScript(() => {
      const w = window as unknown as { __auditLcp?: number; __auditCls?: number };
      w.__auditLcp = 0;
      w.__auditCls = 0;
      try {
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1];
          if (last) w.__auditLcp = Math.round(last.startTime);
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        // unsupported
      }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as unknown as { hadRecentInput?: boolean; value?: number }[]) {
            if (!entry.hadRecentInput && entry.value) {
              w.__auditCls = (w.__auditCls || 0) + entry.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // unsupported
      }
    });

    await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 25000 }).catch(async () => {
      await page.goto(targetUrl, { waitUntil: 'load', timeout: 20000 });
    });
    await page.waitForTimeout(700);

    const evaluated = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const paintEntries = performance.getEntriesByType('paint');
      const fcp = paintEntries.find((e) => e.name === 'first-contentful-paint');
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const transferFromPerf = resources.reduce(
        (sum, r) => sum + (r.transferSize || r.encodedBodySize || 0),
        0,
      );
      const w = window as unknown as { __auditLcp?: number; __auditCls?: number };

      // Render-blocking scripts in <head>
      const renderBlockingScripts = Array.from(document.querySelectorAll('head script[src]')).filter(
        (s) =>
          !s.hasAttribute('defer') &&
          !s.hasAttribute('async') &&
          s.getAttribute('type') !== 'module',
      ).length;

      // Images without lazy loading or dimensions
      const allImgs = Array.from(document.querySelectorAll('img'));
      const imgsWithoutAlt = allImgs.filter(
        (img) => !img.hasAttribute('alt') || img.getAttribute('alt')?.trim() === '',
      ).length;
      const imgsWithoutDims = allImgs.filter(
        (img) => !img.hasAttribute('width') && !img.hasAttribute('height') && img.getBoundingClientRect().height > 80,
      ).length;

      // Heading hierarchy check
      const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((h) =>
        Number(h.tagName.slice(1)),
      );
      let skippedHeadingLevel = false;
      for (let i = 1; i < headings.length; i++) {
        if (headings[i] - headings[i - 1] > 1) {
          skippedHeadingLevel = true;
          break;
        }
      }

      const title = document.title.trim();
      const metaDesc =
        document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
      const htmlLang = document.documentElement.getAttribute('lang')?.trim() || '';
      const ogTitle =
        document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || '';
      const ogDesc =
        document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() || '';
      const canonical =
        document.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || '';
      const hasFavicon = Boolean(document.querySelector('link[rel*="icon"]'));
      const hasJsonLd = Boolean(document.querySelector('script[type="application/ld+json"]'));
      const h1Count = document.querySelectorAll('h1').length;

      return {
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : undefined,
        fcpMs: fcp ? Math.round(fcp.startTime) : undefined,
        lcpMs: w.__auditLcp ? Math.round(w.__auditLcp) : undefined,
        cls: w.__auditCls !== undefined ? Number(w.__auditCls.toFixed(3)) : undefined,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : undefined,
        loadEventMs: nav ? Math.round(nav.loadEventEnd) : undefined,
        transferFromPerf,
        renderBlockingScripts,
        imgsWithoutDims,
        seo: {
          title,
          metaDesc,
          htmlLang,
          ogTitle,
          ogDesc,
          canonical,
          hasFavicon,
          hasJsonLd,
          h1Count,
          imgsWithoutAlt,
          skippedHeadingLevel,
        },
      };
    });

    const effectiveBytes = Math.max(totalTransferBytes, evaluated.transferFromPerf);
    metrics = {
      ttfbMs: evaluated.ttfbMs,
      fcpMs: evaluated.fcpMs,
      lcpMs: evaluated.lcpMs,
      cls: evaluated.cls,
      domContentLoadedMs: evaluated.domContentLoadedMs,
      loadEventMs: evaluated.loadEventMs,
      totalRequests,
      totalTransferKb: Math.round(effectiveBytes / 1024),
      largeAssetsCount: largeAssets.length,
    };

    // Performance findings
    if (metrics.ttfbMs && metrics.ttfbMs > 800) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: metrics.ttfbMs > 1800 ? 'high' : 'medium',
          verificationStatus: 'confirmed',
          title: `TTFB (Time to First Byte) lambat (${metrics.ttfbMs} ms)`,
          description: 'Server membutuhkan waktu respons awal di atas 800 ms.',
          location: targetUrl,
          recommendation: 'Optimasi query database, aktifkan caching (Redis/HTTP cache), atau CDN.',
          source: 'runtime',
        }),
      );
    }

    if (metrics.lcpMs && metrics.lcpMs > 2500) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: metrics.lcpMs > 4000 ? 'high' : 'medium',
          verificationStatus: 'confirmed',
          title: `LCP (Largest Contentful Paint) lambat (${metrics.lcpMs} ms)`,
          description: 'Elemen visual utama membutuhkan waktu > 2.5 detik (standar Core Web Vitals <= 2500 ms).',
          location: targetUrl,
          recommendation: 'Kompres hero image ke WebP/AVIF, preload aset utama, dan pecah bundle JS.',
          source: 'runtime',
        }),
      );
    }

    if (metrics.cls !== undefined && metrics.cls > 0.1) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: metrics.cls > 0.25 ? 'high' : 'medium',
          verificationStatus: 'confirmed',
          title: `Cumulative Layout Shift (CLS) tinggi (${metrics.cls})`,
          description: 'Elemen halaman bergeser saat loading (standar baik <= 0.1).',
          location: targetUrl,
          recommendation: 'Set width/height atau aspect-ratio eksplisit pada gambar dan container dinamis.',
          source: 'runtime',
        }),
      );
    }

    if (evaluated.renderBlockingScripts > 0) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'medium',
          verificationStatus: 'confirmed',
          title: `${evaluated.renderBlockingScripts} render-blocking <script> di <head>`,
          description: 'Script eksternal di <head> tanpa atribut defer/async menunda rendering halaman pertama (FCP).',
          location: targetUrl,
          recommendation: 'Tambahkan atribut `defer` atau `type="module"` pada script di <head>.',
          source: 'runtime',
        }),
      );
    }

    if (largeAssets.length > 0) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: largeAssets.length >= 3 ? 'medium' : 'low',
          verificationStatus: 'confirmed',
          title: `${largeAssets.length} aset berukuran besar (> 400 KB)`,
          description: 'File JS/CSS/gambar besar memperlambat waktu muat di jaringan mobile.',
          location: targetUrl,
          evidence: largeAssets
            .slice(0, 5)
            .map((a) => `${a.kb} KB — ${a.url}`)
            .join('\n'),
          recommendation: 'Gunakan code-splitting, lazy loading, kompresi WebP/AVIF, dan Brotli/Gzip.',
          source: 'runtime',
        }),
      );
    }

    const parsedUrl = new URL(targetUrl);
    const isLocal = ['localhost', '127.0.0.1'].includes(parsedUrl.hostname);

    if (uncompressedTextAssets > 0 && !isLocal) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: `${uncompressedTextAssets} aset teks (> 30 KB) tanpa kompresi Gzip/Brotli`,
          description: 'Server mengirim file JS/CSS/HTML besar tanpa header Content-Encoding gzip atau br.',
          location: targetUrl,
          recommendation: 'Aktifkan kompresi Gzip/Brotli di Nginx/Cloudflare/Express compression middleware.',
          source: 'runtime',
        }),
      );
    }

    if (uncachedStaticAssets >= 4 && !isLocal) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: `${uncachedStaticAssets} aset statis tanpa header Cache-Control`,
          description: 'Aset JS/CSS/gambar tidak mengirim header Cache-Control untuk caching browser.',
          location: targetUrl,
          recommendation: 'Set header Cache-Control: public, max-age=31536000, immutable untuk aset ber-hash.',
          source: 'runtime',
        }),
      );
    }

    // SEO findings
    const seo = evaluated.seo;
    if (!seo.title) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'medium',
          verificationStatus: 'confirmed',
          title: '[SEO] Tag <title> kosong atau tidak ada',
          description: 'Halaman tidak memiliki judul dokumen (<title>).',
          location: targetUrl,
          recommendation: 'Tambahkan <title> unik dan deskriptif (30–60 karakter).',
          source: 'runtime',
        }),
      );
    }
    if (!seo.metaDesc) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: '[SEO] Meta description tidak ditemukan',
          description: 'Halaman belum memiliki <meta name="description">.',
          location: targetUrl,
          recommendation: 'Tambahkan meta description 120–160 karakter di <head>.',
          source: 'runtime',
        }),
      );
    }
    if (!seo.htmlLang) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: '[SEO] Atribut lang pada <html> belum diset',
          description: 'Tag <html> belum memiliki atribut lang="id" atau lang="en".',
          location: targetUrl,
          recommendation: 'Tambahkan atribut lang yang sesuai pada elemen root <html>.',
          source: 'runtime',
        }),
      );
    }
    if (seo.h1Count === 0) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: '[SEO] Tidak ada heading <h1> utama',
          description: 'Halaman tidak memiliki elemen <h1> sebagai judul konten utama.',
          location: targetUrl,
          recommendation: 'Tambahkan tepat satu <h1> yang menggambarkan topik utama halaman.',
          source: 'runtime',
        }),
      );
    } else if (seo.h1Count > 1) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'info',
          verificationStatus: 'confirmed',
          title: `[SEO] Ditemukan ${seo.h1Count} tag <h1> pada satu halaman`,
          description: 'Sebaiknya hanya terdapat 1 tag <h1> utama per halaman untuk hirarki semantik yang bersih.',
          location: targetUrl,
          recommendation: 'Gunakan <h2>–<h6> untuk sub-judul lainnya.',
          source: 'runtime',
        }),
      );
    }
    if (seo.skippedHeadingLevel) {
      findings.push(
        createFinding({
          category: 'ux',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: 'Urutan level Heading (H1–H6) melompat',
          description: 'Struktur heading melompati tingkatan (misal dari <h1> langsung ke <h4>) sehingga membingungkan pembaca layar.',
          location: targetUrl,
          recommendation: 'Susun heading secara berurutan (H1 -> H2 -> H3) dan atur ukuran visual lewat CSS.',
          source: 'runtime',
        }),
      );
    }
    if (seo.imgsWithoutAlt > 0) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: `[SEO] ${seo.imgsWithoutAlt} gambar tanpa atribut alt`,
          description: 'Gambar tanpa alt text menurunkan aksesibilitas dan SEO gambar.',
          location: targetUrl,
          recommendation: 'Tambahkan atribut alt deskriptif pada gambar informatif.',
          source: 'runtime',
        }),
      );
    }
    if (evaluated.imgsWithoutDims >= 4) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'info',
          verificationStatus: 'confirmed',
          title: `${evaluated.imgsWithoutDims} gambar besar tanpa atribut width/height eksplisit`,
          description: 'Gambar tanpa dimensi eksplisit dapat memicu pergeseran layout (CLS) saat dimuat.',
          location: targetUrl,
          recommendation: 'Tambahkan width & height atau class aspect-ratio pada tag <img>.',
          source: 'runtime',
        }),
      );
    }
    if (!seo.hasFavicon) {
      findings.push(
        createFinding({
          category: 'uiDesign',
          severity: 'info',
          verificationStatus: 'confirmed',
          title: 'Favicon (<link rel="icon">) belum didefinisikan di <head>',
          description: 'Tab browser dan bookmark tidak menampilkan ikon identitas brand.',
          location: targetUrl,
          recommendation: 'Tambahkan <link rel="icon" href="/favicon.svg"> di <head>.',
          source: 'runtime',
        }),
      );
    }
    if (!seo.ogTitle || !seo.ogDesc) {
      findings.push(
        createFinding({
          category: 'performance',
          severity: 'info',
          verificationStatus: 'confirmed',
          title: '[SEO] OpenGraph metadata (og:title / og:description) belum lengkap',
          description: 'Preview saat tautan dibagikan di WhatsApp/LinkedIn/X belum optimal.',
          location: targetUrl,
          recommendation: 'Tambahkan meta og:title, og:description, dan og:image di <head>.',
          source: 'runtime',
        }),
      );
    }

    // Check robots.txt for public non-local websites
    if (!isLocal) {
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 3500);
        const rob = await fetch(`${parsedUrl.origin}/robots.txt`, { signal: controller.signal });
        clearTimeout(t);
        await rob.body?.cancel().catch(() => undefined);
        if (!rob.ok) {
          findings.push(
            createFinding({
              category: 'performance',
              severity: 'info',
              verificationStatus: 'confirmed',
              title: '[SEO] File /robots.txt tidak ditemukan',
              description: 'Mesin pencari tidak menemukan arahan crawling di /robots.txt.',
              location: `${parsedUrl.origin}/robots.txt`,
              recommendation: 'Tambahkan file public/robots.txt beserta tautan Sitemap jika situs bersifat publik.',
              source: 'runtime',
            }),
          );
        }
      } catch {
        // ignore
      }
    }
  } catch (err) {
    findings.push(
      createFinding({
        category: 'performance',
        severity: 'info',
        verificationStatus: 'potential',
        title: 'Pengukuran performa tidak lengkap',
        description: err instanceof Error ? err.message : String(err),
        location: targetUrl,
        recommendation: 'Ulangi audit saat server target responsif.',
        source: 'runtime',
      }),
    );
  } finally {
    await page.close();
  }

  return { findings, metrics };
}
