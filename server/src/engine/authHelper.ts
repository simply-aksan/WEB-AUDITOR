import type { BrowserContext } from 'playwright-core';
import type { AuthConfig } from '../../../shared/types.js';

export interface AuthResult {
  status: 'not_configured' | 'authenticated' | 'failed';
  note?: string;
}

export async function applyAuthToContext(
  context: BrowserContext,
  targetUrl: string,
  auth: AuthConfig,
  onLog: (msg: string) => void,
): Promise<AuthResult> {
  if (!auth || auth.mode === 'none') {
    return { status: 'not_configured' };
  }

  const originUrl = new URL(targetUrl);

  if (auth.mode === 'header') {
    if (!auth.authHeader?.trim()) {
      return { status: 'failed', note: 'Mode header dipilih tetapi Authorization header kosong.' };
    }
    await context.setExtraHTTPHeaders({
      Authorization: auth.authHeader.trim(),
    });
    onLog('Authorization header diterapkan ke seluruh request browser.');
    return { status: 'authenticated', note: 'Header Authorization aktif untuk sesi audit.' };
  }

  if (auth.mode === 'cookie') {
    if (!auth.cookies?.trim()) {
      return { status: 'failed', note: 'Mode cookie dipilih tetapi string cookie kosong.' };
    }
    try {
      const raw = auth.cookies.trim();
      if (raw.startsWith('[')) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          await context.addCookies(parsed);
          onLog(`Berhasil menerapkan ${parsed.length} cookie JSON ke browser context.`);
          return { status: 'authenticated', note: `${parsed.length} cookie sesi aktif.` };
        }
      }

      const pairs = raw
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((pair) => {
          const idx = pair.indexOf('=');
          if (idx === -1) return null;
          return {
            name: pair.slice(0, idx).trim(),
            value: pair.slice(idx + 1).trim(),
            url: originUrl.origin,
          };
        })
        .filter((c): c is NonNullable<typeof c> => Boolean(c && c.name));

      if (pairs.length === 0) {
        return { status: 'failed', note: 'Format cookie tidak valid. Gunakan format key=value; key2=value2.' };
      }

      await context.addCookies(pairs);
      onLog(`Berhasil menerapkan ${pairs.length} cookie sesi ke domain ${originUrl.hostname}.`);
      return { status: 'authenticated', note: `${pairs.length} cookie sesi diterapkan.` };
    } catch (err) {
      return {
        status: 'failed',
        note: `Gagal memproses cookie: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (auth.mode === 'form') {
    const loginUrl = auth.loginUrl?.trim() || targetUrl;
    if (!auth.username || !auth.password) {
      return { status: 'failed', note: 'Username/email dan password wajib diisi untuk mode form login.' };
    }

    const page = await context.newPage();
    try {
      onLog(`Membuka halaman login: ${loginUrl}`);
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(800);

      const userSelectors = auth.usernameSelector
        ? [auth.usernameSelector]
        : [
            'input[type="email"]',
            'input[name*="email" i]',
            'input[name*="user" i]',
            'input[id*="email" i]',
            'input[id*="user" i]',
            'input[placeholder*="email" i]',
            'input[placeholder*="username" i]',
            'input[type="text"]',
          ];

      const passSelectors = auth.passwordSelector
        ? [auth.passwordSelector]
        : ['input[type="password"]', 'input[name*="pass" i]'];

      const submitSelectors = auth.submitSelector
        ? [auth.submitSelector]
        : [
            'button[type="submit"]',
            'input[type="submit"]',
            'button:has-text("Login")',
            'button:has-text("Masuk")',
            'button:has-text("Sign in")',
            'button:has-text("Log in")',
          ];

      let filledUser = false;
      for (const sel of userSelectors) {
        const loc = page.locator(sel).first();
        if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) {
          await loc.fill(auth.username);
          filledUser = true;
          break;
        }
      }

      let filledPass = false;
      for (const sel of passSelectors) {
        const loc = page.locator(sel).first();
        if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) {
          await loc.fill(auth.password);
          filledPass = true;
          break;
        }
      }

      if (!filledUser || !filledPass) {
        return {
          status: 'failed',
          note: `Field login tidak ditemukan otomatis (user=${filledUser}, pass=${filledPass}). Isi custom CSS selector bila perlu.`,
        };
      }

      const beforeUrl = page.url();
      let clicked = false;
      for (const sel of submitSelectors) {
        const loc = page.locator(sel).first();
        if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) {
          await loc.click();
          await page.waitForTimeout(450);
          await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
          clicked = true;
          break;
        }
      }

      if (!clicked) {
        await page.keyboard.press('Enter');
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
      }

      await page.waitForTimeout(1000);
      const afterUrl = page.url();
      const cookies = await context.cookies();
      const hasToken = await page.evaluate(() => {
        return Object.keys(localStorage).some((k) => /token|auth|session|user/i.test(k));
      });

      if (afterUrl !== beforeUrl || cookies.length > 0 || hasToken) {
        onLog(`Login berhasil (URL sekarang: ${afterUrl}, cookies: ${cookies.length}).`);
        return {
          status: 'authenticated',
          note: `Login otomatis berhasil -> ${afterUrl}`,
        };
      }

      return {
        status: 'failed',
        note: 'Form login dikirim tetapi URL & sesi tidak berubah. Periksa kredensial atau selector.',
      };
    } catch (err) {
      return {
        status: 'failed',
        note: `Error saat login otomatis: ${err instanceof Error ? err.message : String(err)}`,
      };
    } finally {
      await page.close();
    }
  }

  return { status: 'not_configured' };
}
