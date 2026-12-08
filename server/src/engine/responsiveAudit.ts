import fs from 'node:fs';
import path from 'node:path';
import type { BrowserContext } from 'playwright-core';
import type {
  Finding,
  ResponsiveViewportResult,
  ScreenshotArtifact,
  TestCaseResult,
} from '../../../shared/types.js';
import { SCREENSHOTS_DIR } from '../db/database.js';
import { createFinding } from './findingUtils.js';

const VIEWPORTS: {
  name: ResponsiveViewportResult['viewport'];
  label: string;
  deviceTarget: string;
  width: number;
  height: number;
  captureScreenshot: boolean;
}[] = [
  {
    name: 'desktop-xl',
    label: '1920px (Desktop)',
    deviceTarget: 'Desktop Full HD / Ultra-wide',
    width: 1920,
    height: 1080,
    captureScreenshot: true,
  },
  {
    name: 'laptop',
    label: '1366px (Laptop)',
    deviceTarget: 'Laptop Standar',
    width: 1366,
    height: 768,
    captureScreenshot: false,
  },
  {
    name: 'tablet',
    label: '768px (Tablet)',
    deviceTarget: 'Tablet Portrait / iPad',
    width: 768,
    height: 1024,
    captureScreenshot: true,
  },
  {
    name: 'mobile',
    label: '390px (Mobile)',
    deviceTarget: 'Smartphone Standar',
    width: 390,
    height: 844,
    captureScreenshot: true,
  },
  {
    name: 'mobile-sm',
    label: '320px (Small Mobile)',
    deviceTarget: 'Smartphone Layar Kecil',
    width: 320,
    height: 568,
    captureScreenshot: false,
  },
];

export interface ResponsiveAuditOutput {
  findings: Finding[];
  screenshots: ScreenshotArtifact[];
  responsiveMatrix: ResponsiveViewportResult[];
  testCases: TestCaseResult[];
}

export async function runResponsiveAudit(
  context: BrowserContext,
  targetUrl: string,
  runId: string,
  onLog: (msg: string) => void,
): Promise<ResponsiveAuditOutput> {
  const findings: Finding[] = [];
  const screenshots: ScreenshotArtifact[] = [];
  const responsiveMatrix: ResponsiveViewportResult[] = [];
  const testCases: TestCaseResult[] = [];

  const outDir = path.join(SCREENSHOTS_DIR, runId);
  fs.mkdirSync(outDir, { recursive: true });

  const page = await context.newPage();
  let anyOverflow = false;

  try {
    for (const vp of VIEWPORTS) {
      onLog(`Menguji layout responsif pada ${vp.label} (${vp.width}x${vp.height})...`);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 25000 }).catch(async () => {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      });
      await page.waitForTimeout(400);

      const metrics = await page.evaluate((vpName) => {
        const overflowPx = Math.max(
          0,
          Math.round(document.documentElement.scrollWidth - window.innerWidth),
        );
        const viewportMeta =
          document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';

        let tinyTextCount = 0;
        const textEls = Array.from(
          document.querySelectorAll('p, span, a, li, td, label, button'),
        ).slice(0, 200);
        for (const el of textEls) {
          const text = (el.textContent || '').trim();
          if (text.length < 2) continue;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const size = parseFloat(style.fontSize);
          if (!Number.isNaN(size) && size > 0 && size < 11) tinyTextCount++;
        }

        let smallTapTargets = 0;
        let unlabeledButtons = 0;
        if (vpName === 'mobile') {
          const interactive = Array.from(
            document.querySelectorAll('button, a[href], input[type="submit"]'),
          ).slice(0, 120);
          for (const el of interactive) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 32 || rect.height < 32) smallTapTargets++;
          }
        }

        if (vpName === 'desktop-xl') {
          const btns = Array.from(document.querySelectorAll('button')).slice(0, 100);
          for (const btn of btns) {
            const rect = btn.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const label =
              (btn.textContent || '').trim() ||
              btn.getAttribute('aria-label') ||
              btn.getAttribute('title') ||
              '';
            if (!label) unlabeledButtons++;
          }
        }

        return {
          overflowPx,
          viewportMeta,
          tinyTextCount,
          smallTapTargets,
          unlabeledButtons,
        };
      }, vp.name);

      let screenshotFilename: string | undefined;
      if (vp.captureScreenshot) {
        screenshotFilename = `${vp.name}.png`;
        await page.screenshot({
          path: path.join(outDir, screenshotFilename),
          fullPage: false,
        });
        screenshots.push({
          viewport: vp.name,
          label: vp.label,
          width: vp.width,
          height: vp.height,
          url: targetUrl,
          filename: screenshotFilename,
          overflowPx: metrics.overflowPx,
        });
      }

      const vpStatus: ResponsiveViewportResult['status'] =
        metrics.overflowPx > 20
          ? 'BERMASALAH'
          : metrics.overflowPx > 4
            ? 'CATATAN'
            : vp.name === 'mobile' && metrics.smallTapTargets >= 5
              ? 'BAIK'
              : 'SEMPURNA';

      const notes =
        metrics.overflowPx > 4
          ? `Terdeteksi horizontal overflow sebesar +${metrics.overflowPx}px.`
          : vp.name === 'mobile' && metrics.smallTapTargets >= 5
            ? `Tanpa overflow, namun ${metrics.smallTapTargets} tombol/link < 32px.`
            : 'Layout beradaptasi rapi tanpa horizontal overflow.';

      responsiveMatrix.push({
        viewport: vp.name,
        label: vp.label,
        deviceTarget: vp.deviceTarget,
        width: vp.width,
        height: vp.height,
        overflowPx: metrics.overflowPx,
        status: vpStatus,
        notes,
        screenshotFilename,
      });

      if (metrics.overflowPx > 4) {
        anyOverflow = true;
        findings.push(
          createFinding({
            category: 'responsive',
            severity: vp.name === 'mobile' || vp.name === 'mobile-sm' ? 'high' : 'medium',
            verificationStatus: 'confirmed',
            title: `Horizontal Overflow pada layar ${vp.label} (+${metrics.overflowPx}px)`,
            description: `Lebar konten melebihi viewport ${vp.width}px sebesar ${metrics.overflowPx}px sehingga memunculkan scroll horizontal.`,
            location: `${targetUrl} (${vp.width}x${vp.height})`,
            expected: 'Seluruh elemen muat dalam lebar viewport (overflow = 0px).',
            actual: `scrollWidth melebihi innerWidth sebesar +${metrics.overflowPx}px.`,
            recommendation:
              'Periksa container dengan width fixed, tabel tanpa overflow-x-auto, atau elemen flex/grid yang belum wrap.',
            source: 'runtime',
          }),
        );
      }

      if (vp.name === 'mobile' && !metrics.viewportMeta) {
        findings.push(
          createFinding({
            category: 'responsive',
            severity: 'high',
            verificationStatus: 'confirmed',
            title: 'Meta tag viewport tidak ditemukan',
            description: 'Halaman tidak memiliki <meta name="viewport" content="width=device-width, initial-scale=1">.',
            location: targetUrl,
            recommendation: 'Tambahkan meta viewport pada <head>.',
            source: 'runtime',
          }),
        );
      }

      if (vp.name === 'mobile' && metrics.smallTapTargets >= 5) {
        findings.push(
          createFinding({
            category: 'ux',
            severity: 'low',
            verificationStatus: 'confirmed',
            title: `${metrics.smallTapTargets} elemen interaktif terlalu kecil di Mobile (< 32px)`,
            description: 'Banyak tombol atau link berukuran < 32×32px sehingga kurang nyaman ditekan di layar sentuh.',
            location: `${targetUrl} (Mobile 390px)`,
            recommendation: 'Tingkatkan ukuran tap target minimal 40–44px di mobile.',
            source: 'runtime',
          }),
        );
      }

      if (vp.name === 'desktop-xl' && metrics.tinyTextCount >= 8) {
        findings.push(
          createFinding({
            category: 'uiDesign',
            severity: 'low',
            verificationStatus: 'confirmed',
            title: `${metrics.tinyTextCount} elemen teks sangat kecil (< 11px)`,
            description: 'Terdapat banyak teks berukuran di bawah 11px yang mengurangi keterbacaan visual.',
            location: targetUrl,
            recommendation: 'Gunakan font-size minimal 12px untuk caption dan 14–16px untuk body text.',
            source: 'runtime',
          }),
        );
      }

      if (vp.name === 'desktop-xl' && metrics.unlabeledButtons > 0) {
        findings.push(
          createFinding({
            category: 'ux',
            severity: 'medium',
            verificationStatus: 'confirmed',
            title: `${metrics.unlabeledButtons} tombol tanpa label teks atau aria-label`,
            description: 'Tombol icon-only tidak memiliki teks, aria-label, maupun title.',
            location: targetUrl,
            recommendation: 'Tambahkan aria-label deskriptif pada seluruh tombol icon.',
            source: 'runtime',
          }),
        );
      }
    }

    testCases.push({
      id: 'TC-RESP-01',
      group: 'responsive',
      name: 'Evaluasi Responsivitas 5 Breakpoint (1920px–320px)',
      steps: 'Uji tampilan pada 1920px, 1366px, 768px, 390px, dan 320px.',
      expected: 'Tidak ada horizontal overflow (> 4px) di seluruh breakpoint.',
      actual: anyOverflow
        ? `Overflow terdeteksi di ${responsiveMatrix.filter((r) => r.overflowPx > 4).map((r) => r.label).join(', ')}.`
        : 'Seluruh 5 breakpoint rapi tanpa horizontal overflow.',
      status: anyOverflow ? 'FAIL' : 'PASS',
    });
  } catch (err) {
    findings.push(
      createFinding({
        category: 'responsive',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: 'Responsive audit tidak dapat diselesaikan penuh',
        description: err instanceof Error ? err.message : String(err),
        location: targetUrl,
        recommendation: 'Pastikan halaman dapat dimuat secara stabil.',
        source: 'runtime',
      }),
    );
  } finally {
    await page.close();
  }

  return { findings, screenshots, responsiveMatrix, testCases };
}
