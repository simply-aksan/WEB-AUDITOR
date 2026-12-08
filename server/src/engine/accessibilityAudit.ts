import { createRequire } from 'node:module';
import type { BrowserContext } from 'playwright-core';
import type { Finding, Severity } from '../../../shared/types.js';
import { createFinding } from './findingUtils.js';

const require = createRequire(import.meta.url);

interface AxeViolation {
  id: string;
  impact?: 'critical' | 'serious' | 'moderate' | 'minor' | null;
  help: string;
  description: string;
  helpUrl: string;
  nodes: { target: string[]; failureSummary?: string }[];
}

function mapAxeImpact(impact?: string | null): Severity {
  switch (impact) {
    case 'critical':
      return 'critical';
    case 'serious':
      return 'high';
    case 'moderate':
      return 'medium';
    case 'minor':
      return 'low';
    default:
      return 'low';
  }
}

export async function runAccessibilityAudit(
  context: BrowserContext,
  urlsToAudit: string[],
  onLog: (msg: string) => void,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const targets = Array.from(new Set(urlsToAudit)).slice(0, 3);
  if (targets.length === 0) return findings;

  const axePath = require.resolve('axe-core/axe.min.js');
  const seenRuleIds = new Map<
    string,
    { violation: AxeViolation; pages: string[]; totalNodes: number }
  >();

  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });

    for (const url of targets) {
      onLog(`Menjalankan audit WCAG 2.1 (axe-core) pada ${url}...`);
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 22000 }).catch(async () => {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 18000 });
        });
        await page.waitForTimeout(350);
        await page.addScriptTag({ path: axePath });

        const violations = await page.evaluate(async () => {
          const axe = (
            window as unknown as {
              axe?: {
                run: (doc: Document, opts: unknown) => Promise<{ violations: AxeViolation[] }>;
              };
            }
          ).axe;
          if (!axe) return [];
          const res = await axe.run(document, {
            runOnly: {
              type: 'tag',
              values: ['wcag2a', 'wcag2aa', 'best-practice'],
            },
          });
          return res.violations;
        });

        for (const v of violations) {
          const existing = seenRuleIds.get(v.id);
          if (existing) {
            existing.pages.push(new URL(url).pathname || '/');
            existing.totalNodes += v.nodes.length;
          } else {
            seenRuleIds.set(v.id, {
              violation: v,
              pages: [new URL(url).pathname || '/'],
              totalNodes: v.nodes.length,
            });
          }
        }
      } catch {
        // skip page if CSP or navigation blocks axe
      }
    }

    for (const { violation: v, pages, totalNodes } of Array.from(seenRuleIds.values()).slice(0, 22)) {
      const sampleTargets = v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(', ');
      const isVisualContrast = /color-contrast/i.test(v.id);
      findings.push(
        createFinding({
          category: isVisualContrast ? 'uiDesign' : 'ux',
          severity: mapAxeImpact(v.impact),
          verificationStatus: 'confirmed',
          title: `[WCAG] ${v.help} (${totalNodes} elemen di ${pages.length} halaman)`,
          description: v.description,
          location: `${pages.join(', ')} -> ${sampleTargets || 'document'}`,
          evidence: v.nodes[0]?.failureSummary?.slice(0, 260),
          recommendation: `Perbaiki aturan "${v.id}" sesuai standar WCAG 2.1. Referensi: ${v.helpUrl}`,
          source: 'runtime',
        }),
      );
    }

    onLog(`Audit WCAG multi-halaman selesai (${targets.length} halaman): ${seenRuleIds.size} jenis pelanggaran ditemukan.`);
  } catch (err) {
    findings.push(
      createFinding({
        category: 'ux',
        severity: 'info',
        verificationStatus: 'potential',
        title: 'Audit aksesibilitas axe-core dilewati sebagian',
        description: `Gagal menjalankan axe-core (${err instanceof Error ? err.message : String(err)}).`,
        location: targets[0],
        recommendation: 'Periksa kebijakan Content-Security-Policy halaman.',
        source: 'runtime',
      }),
    );
  } finally {
    await page.close();
  }

  return findings;
}
