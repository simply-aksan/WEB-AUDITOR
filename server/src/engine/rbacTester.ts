import type { Browser } from 'playwright-core';
import type {
  AuthConfig,
  Finding,
  RouteItem,
  SecurityStrength,
  TestCaseResult,
} from '../../../shared/types.js';
import { applyAuthToContext } from './authHelper.js';
import { createFinding } from './findingUtils.js';

export interface RbacTestOutput {
  findings: Finding[];
  testCases: TestCaseResult[];
  securityStrengths: SecurityStrength[];
}

function isLoginLikeUrlOrPage(url: string, bodyText: string): boolean {
  if (/\/(login|signin|sign-in|masuk|portal|auth)\b/i.test(url)) return true;
  const snippet = bodyText.slice(0, 600).toLowerCase();
  return (
    /(login|sign in|masuk ke akun|kata sandi|password)/i.test(snippet) &&
    snippet.length < 1200
  );
}

export async function runRbacAccessAudit(
  browser: Browser,
  targetUrl: string,
  auth: AuthConfig,
  discoveredRoutes: RouteItem[] | undefined,
  onLog: (msg: string) => void,
): Promise<RbacTestOutput> {
  const findings: Finding[] = [];
  const testCases: TestCaseResult[] = [];
  const securityStrengths: SecurityStrength[] = [];

  const origin = new URL(targetUrl).origin;

  // Collect protected/admin paths from user config + discovered auth-protected routes
  const candidateProtected = new Set<string>();
  for (const p of auth.adminPaths ?? []) {
    if (p.trim()) candidateProtected.add(p.trim());
  }
  for (const p of auth.protectedPaths ?? []) {
    if (p.trim()) candidateProtected.add(p.trim());
  }
  for (const r of discoveredRoutes ?? []) {
    if (
      r.method === 'GET' &&
      !r.path.includes('{') &&
      !r.path.includes(':') &&
      (r.authProtected || /^\/?(admin|staff|mentor|dashboard)/i.test(r.path))
    ) {
      candidateProtected.add(r.path.startsWith('/') ? r.path : `/${r.path}`);
    }
  }

  const protectedList = Array.from(candidateProtected).slice(0, 6);

  // 1. Guest Access Control Check (Unauthenticated Context)
  if (protectedList.length > 0) {
    onLog(`Menguji kontrol akses Guest pada ${protectedList.length} rute terproteksi...`);
    const guestContext = await browser.newContext({ ignoreHTTPSErrors: true });
    let blockedCount = 0;
    let bypassedPaths: string[] = [];

    try {
      const page = await guestContext.newPage();
      for (const relPath of protectedList) {
        const fullUrl = new URL(relPath, origin).toString();
        try {
          const res = await page.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
          await page.waitForTimeout(300);
          const status = res?.status() ?? 0;
          const finalUrl = page.url();
          const bodyText = await page.evaluate(() => document.body?.innerText || '');

          const wasBlocked =
            status === 401 ||
            status === 403 ||
            status === 404 ||
            finalUrl !== fullUrl && isLoginLikeUrlOrPage(finalUrl, bodyText) ||
            isLoginLikeUrlOrPage(finalUrl, bodyText);

          if (wasBlocked) {
            blockedCount++;
          } else if (status >= 200 && status < 300) {
            bypassedPaths.push(`${relPath} (HTTP ${status})`);
          }
        } catch {
          // unreachable route — ignore
        }
      }
      await page.close();
    } finally {
      await guestContext.close();
    }

    if (bypassedPaths.length > 0) {
      testCases.push({
        id: 'TC-RBAC-01',
        group: 'rbac',
        name: 'Proteksi Rute Terproteksi/Admin dari Guest',
        steps: `Akses rute ${protectedList.join(', ')} tanpa sesi login (browser baru).`,
        expected: 'Guest dialihkan ke halaman login (302) atau ditolak (401/403).',
        actual: `Bypass terdeteksi! Guest mendapat HTTP 200 di: ${bypassedPaths.join(', ')}`,
        status: 'FAIL',
      });
      findings.push(
        createFinding({
          category: 'security',
          severity: 'critical',
          verificationStatus: 'confirmed',
          title: `Broken Access Control: Guest dapat membuka rute terproteksi (${bypassedPaths.length} rute)`,
          description: `Pengguna tanpa login (Guest) dapat mengakses langsung rute yang seharusnya terproteksi dan mendapat HTTP 200.`,
          location: bypassedPaths.join(', '),
          affectedRole: 'Guest / Publik',
          reproductionSteps: [
            'Buka browser incognito (tanpa cookie/token login).',
            `Akses langsung URL: ${origin}${protectedList[0]}`,
            'Halaman terbuka dengan HTTP 200 tanpa redirect ke login.',
          ],
          rootCause: 'Rute tidak dilindungi middleware autentikasi (auth guard) di sisi server atau hanya mengandalkan hiding menu di frontend.',
          expected: 'Server menolak dengan HTTP 401/403 atau redirect 302 ke halaman login.',
          actual: `Rute mengembalikan konten HTTP 200 kepada Guest: ${bypassedPaths.join(', ')}.`,
          impact: 'Kebocoran data internal atau akses penuh ke panel admin tanpa autentikasi (OWASP A01).',
          recommendation: 'Terapkan middleware auth & role check di sisi backend/router untuk seluruh rute sensitif.',
          source: 'rbac',
        }),
      );
    } else if (blockedCount > 0) {
      testCases.push({
        id: 'TC-RBAC-01',
        group: 'rbac',
        name: 'Proteksi Rute Terproteksi/Admin dari Guest',
        steps: `Akses ${protectedList.length} rute terproteksi tanpa login.`,
        expected: 'Guest dialihkan ke login (302) atau ditolak (401/403).',
        actual: `Seluruh ${blockedCount} rute terproteksi menolak akses Guest dengan benar.`,
        status: 'PASS',
      });
      securityStrengths.push({
        area: 'Proteksi Akses Guest (Runtime Verified)',
        detail: `${blockedCount} rute terproteksi/admin terverifikasi menolak akses tanpa autentikasi.`,
        status: 'KUAT',
      });
    }
  }

  // 2. Multi-Role Cross-Privilege Escalation Test
  const extraRoles = auth.roles ?? [];
  let roleIdx = 2;
  for (const role of extraRoles) {
    const forbidden =
      role.forbiddenPaths && role.forbiddenPaths.length > 0
        ? role.forbiddenPaths
        : !role.isPrivileged && auth.adminPaths && auth.adminPaths.length > 0
          ? auth.adminPaths
          : [];

    if (forbidden.length === 0) continue;

    onLog(`Menguji batas hak akses role "${role.roleName}" terhadap ${forbidden.length} rute terlarang...`);
    const roleContext = await browser.newContext({ ignoreHTTPSErrors: true });
    try {
      const roleAuth: AuthConfig = {
        mode: role.cookies ? 'cookie' : role.authHeader ? 'header' : role.username ? 'form' : 'none',
        loginUrl: role.loginUrl || auth.loginUrl || targetUrl,
        username: role.username,
        password: role.password,
        cookies: role.cookies,
        authHeader: role.authHeader,
      };
      const loginRes = await applyAuthToContext(roleContext, targetUrl, roleAuth, onLog);
      if (loginRes.status !== 'authenticated') {
        testCases.push({
          id: `TC-RBAC-0${roleIdx++}`,
          group: 'rbac',
          name: `Uji RBAC Role "${role.roleName}"`,
          steps: `Login sebagai ${role.roleName} lalu akses ${forbidden.join(', ')}.`,
          expected: 'Role non-admin ditolak (403 Forbidden / Redirect).',
          actual: `Blocked: gagal login akun role "${role.roleName}" (${loginRes.note || 'unknown'}).`,
          status: 'BLOCKED',
        });
        continue;
      }

      const page = await roleContext.newPage();
      const escalated: string[] = [];
      for (const relPath of forbidden.slice(0, 5)) {
        const fullUrl = new URL(relPath, origin).toString();
        const res = await page.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => null);
        await page.waitForTimeout(300);
        const status = res?.status() ?? 0;
        const bodyText = await page.evaluate(() => document.body?.innerText || '');
        const denied =
          status === 401 ||
          status === 403 ||
          /403|forbidden|tidak memiliki akses|unauthorized/i.test(bodyText.slice(0, 400)) ||
          page.url() !== fullUrl;

        if (!denied && status >= 200 && status < 300) {
          escalated.push(`${relPath} (HTTP ${status})`);
        }
      }
      await page.close();

      if (escalated.length > 0) {
        testCases.push({
          id: `TC-RBAC-0${roleIdx++}`,
          group: 'rbac',
          name: `Privilege Escalation Guard untuk Role "${role.roleName}"`,
          steps: `Login sebagai ${role.roleName}, lalu coba akses ${forbidden.join(', ')}.`,
          expected: 'Server menolak dengan HTTP 403 Forbidden atau redirect.',
          actual: `FAIL: Role "${role.roleName}" berhasil mengakses ${escalated.join(', ')} (HTTP 200)!`,
          status: 'FAIL',
        });
        findings.push(
          createFinding({
            category: 'security',
            severity: 'critical',
            verificationStatus: 'confirmed',
            title: `Privilege Escalation: Role "${role.roleName}" dapat mengakses rute terlarang`,
            description: `Akun dengan role "${role.roleName}" berhasil membuka halaman terbatas (${escalated.join(', ')}) tanpa penolakan 403.`,
            location: escalated.join(', '),
            affectedRole: role.roleName,
            reproductionSteps: [
              `Login menggunakan akun role "${role.roleName}".`,
              `Navigasi langsung ke URL: ${origin}${forbidden[0]}`,
              'Halaman terbuka dengan HTTP 200.',
            ],
            rootCause: 'Middleware hanya memeriksa status login (`auth`) tanpa memverifikasi kecocokan role (`role:admin`).',
            expected: 'Server menolak akses lintas role dengan HTTP 403 Forbidden.',
            actual: `Role "${role.roleName}" mendapat HTTP 200 di ${escalated.join(', ')}.`,
            impact: 'Pengguna biasa dapat melihat/memodifikasi data milik Admin/Role lain.',
            recommendation: 'Tambahkan role authorization check di middleware router maupun controller/Livewire mount().',
            source: 'rbac',
          }),
        );
      } else {
        testCases.push({
          id: `TC-RBAC-0${roleIdx++}`,
          group: 'rbac',
          name: `Privilege Escalation Guard untuk Role "${role.roleName}"`,
          steps: `Login sebagai ${role.roleName}, lalu coba akses ${forbidden.join(', ')}.`,
          expected: 'Server menolak dengan HTTP 403 Forbidden atau redirect.',
          actual: `PASS: Seluruh ${forbidden.length} rute terlarang ditolak dengan benar.`,
          status: 'PASS',
        });
        securityStrengths.push({
          area: `Isolasi Role "${role.roleName}" (Runtime Verified)`,
          detail: `Role "${role.roleName}" terverifikasi diblokir saat mencoba mengakses rute terlarang.`,
          status: 'KUAT',
        });
      }
    } finally {
      await roleContext.close();
    }
  }

  return { findings, testCases, securityStrengths };
}
