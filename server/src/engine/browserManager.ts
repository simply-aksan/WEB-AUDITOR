import fs from 'node:fs';
import { chromium, type Browser } from 'playwright-core';

const CANDIDATE_EXECUTABLE_PATHS = [
  process.env.CHROME_PATH,
  // Windows
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  // macOS
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  // Linux
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter((p): p is string => Boolean(p));

export function detectBrowserExecutable(): string | undefined {
  for (const candidate of CANDIDATE_EXECUTABLE_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export async function launchAuditBrowser(): Promise<Browser> {
  const executablePath = detectBrowserExecutable();
  const baseArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
  ];

  if (executablePath) {
    return chromium.launch({
      headless: true,
      executablePath,
      args: baseArgs,
    });
  }

  // Fallback to Playwright channel detection
  for (const channel of ['chrome', 'msedge'] as const) {
    try {
      return await chromium.launch({
        headless: true,
        channel,
        args: baseArgs,
      });
    } catch {
      // try next channel
    }
  }

  throw new Error(
    'Tidak ditemukan browser Chromium/Chrome/Edge lokal untuk Playwright. Install Google Chrome/Edge atau set env CHROME_PATH.',
  );
}
