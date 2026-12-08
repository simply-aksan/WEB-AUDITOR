import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CveAuditSummary,
  Finding,
  TestCaseResult,
  TestSuiteSummary,
} from '../../../shared/types.js';
import { createFinding } from './findingUtils.js';

export interface TestAndCveOutput {
  testSuiteSummary: TestSuiteSummary;
  testCases: TestCaseResult[];
  cveAudits: CveAuditSummary[];
  findings: Finding[];
}

function runCmdCapture(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs = 55000,
): { ok: boolean; stdout: string; stderr: string; exitCode: number } {
  try {
    const isWinBatch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
    const actualCmd = isWinBatch ? 'cmd.exe' : cmd;
    const actualArgs = isWinBatch ? ['/d', '/s', '/c', cmd, ...args] : args;
    const stdout = execFileSync(actualCmd, actualArgs, {
      cwd,
      encoding: 'utf-8',
      timeout: timeoutMs,
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0', NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: stdout || '', stderr: '', exitCode: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; status?: number; message?: string };
    return {
      ok: false,
      stdout: typeof e?.stdout === 'string' ? e.stdout : '',
      stderr: typeof e?.stderr === 'string' ? e.stderr : e?.message || '',
      exitCode: typeof e?.status === 'number' ? e.status : 1,
    };
  }
}

export function parseTestOutput(
  runner: string,
  output: string,
  ok: boolean,
): {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  assertions?: number;
  failedTests: { name: string; message: string }[];
} {
  const clean = output.replace(/\x1b\[[0-9;]*m/g, '');
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let total = 0;
  let assertions: number | undefined;
  const failedTests: { name: string; message: string }[] = [];

  // Laravel / PHPUnit style:
  // "Tests:    1 failed, 115 passed (438 assertions)" or "Tests: 12 passed (30 assertions)"
  const laravelMatch = clean.match(
    /Tests:\s+(?:(\d+)\s+failed,\s*)?(?:(\d+)\s+skipped,\s*)?(\d+)\s+passed(?:\s*\((\d+)\s+assertions?\))?/i,
  );
  if (laravelMatch) {
    failed = Number(laravelMatch[1] || 0);
    skipped = Number(laravelMatch[2] || 0);
    passed = Number(laravelMatch[3] || 0);
    assertions = laravelMatch[4] ? Number(laravelMatch[4]) : undefined;
    total = passed + failed + skipped;

    const failLines = clean.match(/^\s*(?:⨯|FAILED|FAIL)\s+(.+)$/gm) || [];
    for (const line of failLines.slice(0, 15)) {
      failedTests.push({
        name: line.replace(/^\s*(?:⨯|FAILED|FAIL)\s+/, '').trim(),
        message: 'Test case gagal pada PHPUnit / Artisan test suite.',
      });
    }
    return { total, passed, failed, skipped, assertions, failedTests };
  }

  // PHPUnit classic: "OK (115 tests, 438 assertions)" or "Tests: 20, Assertions: 50, Failures: 2"
  const phpunitOk = clean.match(/OK\s*\((\d+)\s+tests?,\s*(\d+)\s+assertions?\)/i);
  if (phpunitOk) {
    passed = Number(phpunitOk[1]);
    assertions = Number(phpunitOk[2]);
    return { total: passed, passed, failed: 0, skipped: 0, assertions, failedTests };
  }
  const phpunitFail = clean.match(
    /Tests:\s*(\d+),\s*Assertions:\s*(\d+)(?:,\s*(?:Errors|Failures):\s*(\d+))?/i,
  );
  if (phpunitFail) {
    total = Number(phpunitFail[1]);
    assertions = Number(phpunitFail[2]);
    failed = Number(phpunitFail[3] || 0);
    passed = Math.max(0, total - failed);
    return { total, passed, failed, skipped: 0, assertions, failedTests };
  }

  // Node test runner (`node --test` / `tsx --test`)
  const nodeTests = clean.match(/ℹ\s*tests\s+(\d+)/);
  const nodePass = clean.match(/ℹ\s*pass\s+(\d+)/);
  const nodeFail = clean.match(/ℹ\s*fail\s+(\d+)/);
  const nodeSkip = clean.match(/ℹ\s*skipped\s+(\d+)/);
  if (nodeTests && nodePass) {
    total = Number(nodeTests[1]);
    passed = Number(nodePass[1]);
    failed = Number(nodeFail?.[1] || 0);
    skipped = Number(nodeSkip?.[1] || 0);
    const fails = clean.match(/^\s*✖\s+(.+)$/gm) || [];
    for (const l of fails.slice(0, 15)) {
      const name = l.replace(/^\s*✖\s+/, '').trim();
      if (!/failing tests:/i.test(name)) {
        failedTests.push({ name, message: 'Test case gagal pada Node test runner.' });
      }
    }
    return { total, passed, failed, skipped, failedTests };
  }

  // Vitest / Jest: "Tests  2 failed | 14 passed (16)" or "Tests: 1 failed, 10 passed, 11 total"
  const vitestMatch = clean.match(
    /Tests\s+(?:(\d+)\s+failed\s*\|\s*)?(?:(\d+)\s+passed)(?:\s*\|\s*(\d+)\s+skipped)?/i,
  );
  if (vitestMatch) {
    failed = Number(vitestMatch[1] || 0);
    passed = Number(vitestMatch[2] || 0);
    skipped = Number(vitestMatch[3] || 0);
    total = passed + failed + skipped;
    return { total, passed, failed, skipped, failedTests };
  }

  const jestMatch = clean.match(
    /Tests:\s*(?:(\d+)\s+failed,\s*)?(?:(\d+)\s+skipped,\s*)?(\d+)\s+passed,\s*(\d+)\s+total/i,
  );
  if (jestMatch) {
    failed = Number(jestMatch[1] || 0);
    skipped = Number(jestMatch[2] || 0);
    passed = Number(jestMatch[3] || 0);
    total = Number(jestMatch[4] || passed + failed + skipped);
    return { total, passed, failed, skipped, failedTests };
  }

  // Pytest: "5 passed, 1 failed"
  const pytestPass = clean.match(/(\d+)\s+passed/i);
  const pytestFail = clean.match(/(\d+)\s+failed/i);
  if (pytestPass || pytestFail) {
    passed = Number(pytestPass?.[1] || 0);
    failed = Number(pytestFail?.[1] || 0);
    total = passed + failed;
    return { total, passed, failed, skipped: 0, failedTests };
  }

  // Fallback
  if (ok) {
    return { total: 1, passed: 1, failed: 0, skipped: 0, failedTests };
  }
  return {
    total: 1,
    passed: 0,
    failed: 1,
    skipped: 0,
    failedTests: [{ name: `${runner} suite failed`, message: clean.slice(-300).trim() }],
  };
}

export function runProjectTestSuiteAndCveAudit(
  workingDir: string,
  enableTestExecution: boolean,
  onLog: (msg: string) => void,
): TestAndCveOutput {
  const findings: Finding[] = [];
  const testCases: TestCaseResult[] = [];
  const cveAudits: CveAuditSummary[] = [];

  let testSuiteSummary: TestSuiteSummary = {
    detected: false,
    executed: false,
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    failedTests: [],
  };

  // 1. Detect & Execute Project Test Suite
  const hasArtisan = fs.existsSync(path.join(workingDir, 'artisan'));
  const hasPhpunit =
    fs.existsSync(path.join(workingDir, 'phpunit.xml')) ||
    fs.existsSync(path.join(workingDir, 'phpunit.xml.dist'));
  const pkgPath = path.join(workingDir, 'package.json');
  const hasPytest =
    fs.existsSync(path.join(workingDir, 'pytest.ini')) ||
    fs.existsSync(path.join(workingDir, 'pyproject.toml'));

  let detectedRunner: { name: string; cmd: string; args: string[] } | null = null;

  if (hasArtisan && hasPhpunit) {
    detectedRunner = { name: 'Laravel Artisan / PHPUnit', cmd: 'php', args: ['artisan', 'test', '--no-ansi'] };
  } else if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        name?: string;
        scripts?: Record<string, string>;
      };
      const testScript = pkg.scripts?.test || '';
      if (
        testScript &&
        !/no test specified/i.test(testScript) &&
        !/--watch\b/i.test(testScript) &&
        process.env.WEB_AUDITOR_SKIP_SELF_TEST !== '1'
      ) {
        detectedRunner = {
          name: /vitest/i.test(testScript)
            ? 'Vitest'
            : /jest/i.test(testScript)
              ? 'Jest'
              : 'NPM Test Suite',
          cmd: process.platform === 'win32' ? 'npm.cmd' : 'npm',
          args: ['test'],
        };
      }
    } catch {
      // ignore invalid package.json
    }
  } else if (hasPytest) {
    detectedRunner = { name: 'Pytest', cmd: 'pytest', args: ['-q'] };
  }

  if (detectedRunner) {
    testSuiteSummary.detected = true;
    testSuiteSummary.runner = detectedRunner.name;

    if (!enableTestExecution) {
      testSuiteSummary.blockedReason = 'Eksekusi test suite dinonaktifkan oleh konfigurasi audit.';
      testCases.push({
        id: 'TC-SUITE-01',
        group: 'test-suite',
        name: `Eksekusi Test Suite (${detectedRunner.name})`,
        steps: `Jalankan ${detectedRunner.cmd} ${detectedRunner.args.join(' ')}`,
        expected: 'Seluruh unit & feature test lulus (0 failed).',
        actual: 'Dilewati karena opsi Run Test Suite tidak diaktifkan.',
        status: 'NOT_TESTED',
      });
    } else {
      onLog(`Menjalankan automated test suite proyek (${detectedRunner.name})...`);
      const started = Date.now();
      const res = runCmdCapture(detectedRunner.cmd, detectedRunner.args, workingDir, 60000);
      const durationMs = Date.now() - started;
      const combined = `${res.stdout}\n${res.stderr}`.trim();

      if (/is not recognized|ENOENT|not found/i.test(res.stderr) && !res.stdout) {
        testSuiteSummary.executed = false;
        testSuiteSummary.blockedReason = `Runtime "${detectedRunner.cmd}" tidak tersedia di PATH sistem.`;
        testCases.push({
          id: 'TC-SUITE-01',
          group: 'test-suite',
          name: `Eksekusi Test Suite (${detectedRunner.name})`,
          steps: `Jalankan ${detectedRunner.cmd} ${detectedRunner.args.join(' ')}`,
          expected: 'Test suite dapat dijalankan dan semua test lulus.',
          actual: testSuiteSummary.blockedReason,
          status: 'BLOCKED',
        });
      } else {
        const parsed = parseTestOutput(detectedRunner.name, combined, res.ok);
        testSuiteSummary = {
          detected: true,
          runner: detectedRunner.name,
          executed: true,
          total: parsed.total,
          passed: parsed.passed,
          failed: parsed.failed,
          skipped: parsed.skipped,
          assertions: parsed.assertions,
          durationMs,
          failedTests: parsed.failedTests,
        };

        onLog(
          `Test suite selesai: ${parsed.passed}/${parsed.total} PASS, ${parsed.failed} FAIL (${(durationMs / 1000).toFixed(1)}s).`,
        );

        testCases.push({
          id: 'TC-SUITE-01',
          group: 'test-suite',
          name: `${detectedRunner.name} (${parsed.total} test cases${parsed.assertions ? `, ${parsed.assertions} assertions` : ''})`,
          steps: `Menjalankan perintah: ${detectedRunner.cmd} ${detectedRunner.args.join(' ')}`,
          expected: '100% test cases PASS (0 failed).',
          actual: `${parsed.passed} PASS, ${parsed.failed} FAIL, ${parsed.skipped} SKIPPED`,
          status: parsed.failed === 0 && res.ok ? 'PASS' : 'FAIL',
        });

        if (parsed.failed > 0 || !res.ok) {
          const failureList = parsed.failedTests.length
            ? parsed.failedTests.map((t) => `• ${t.name}`).join('\n')
            : combined.slice(-500);

          findings.push(
            createFinding({
              category: 'functional',
              severity: parsed.failed >= 3 ? 'critical' : 'high',
              verificationStatus: 'confirmed',
              title: `${parsed.failed || 1} Automated Test gagal pada ${detectedRunner.name}`,
              description: `Eksekusi test suite resmi proyek menghasilkan kegagalan (${parsed.passed}/${parsed.total} lulus, ${parsed.failed} gagal).`,
              location: workingDir,
              affectedRole: 'Semua Role / Developer',
              reproductionSteps: [
                `Buka terminal di direktori proyek: ${workingDir}`,
                `Jalankan perintah: ${detectedRunner.cmd} ${detectedRunner.args.join(' ')}`,
                'Periksa stack trace pada test case yang gagal.',
              ],
              rootCause: 'Implementasi saat ini tidak memenuhi ekspektasi atau terdapat regresi/dependensi lingkungan yang hilang.',
              expected: 'Seluruh automated test suite proyek berjalan lulus (100% PASS).',
              actual: `${parsed.failed} test case gagal saat dijalankan.`,
              impact: 'Menandakan fitur inti rusak atau tidak portabel di environment baru.',
              evidence: failureList,
              recommendation: 'Perbaiki kode/konfigurasi yang membuat test gagal lalu jalankan ulang test suite hingga 100% PASS.',
              source: 'test-suite',
            }),
          );
        }
      }
    }
  } else {
    testCases.push({
      id: 'TC-SUITE-01',
      group: 'test-suite',
      name: 'Automated Test Suite Proyek',
      steps: 'Memindai konfigurasi PHPUnit/Artisan, Vitest/Jest/NPM test, atau Pytest.',
      expected: 'Proyek memiliki automated test suite yang dapat dijalankan.',
      actual: 'Tidak ditemukan runner test suite yang terkonfigurasi.',
      status: 'NOT_TESTED',
    });
  }

  // 2. Composer Audit (PHP / Laravel CVE scan)
  if (fs.existsSync(path.join(workingDir, 'composer.lock'))) {
    onLog('Memindai kerentanan paket PHP/Laravel via composer audit...');
    const compRes = runCmdCapture('composer', ['audit', '--format=json', '--no-interaction'], workingDir, 25000);
    if (compRes.stdout.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(compRes.stdout) as {
          advisories?: Record<string, { title?: string; cve?: string; severity?: string }[]>;
        };
        const advEntries = Object.entries(parsed.advisories || {});
        let critical = 0;
        let high = 0;
        let moderate = 0;
        let low = 0;
        const advisories: string[] = [];

        for (const [pkg, items] of advEntries) {
          for (const item of items) {
            const sev = (item.severity || 'high').toLowerCase();
            if (sev === 'critical') critical++;
            else if (sev === 'high') high++;
            else if (sev === 'medium' || sev === 'moderate') moderate++;
            else low++;
            advisories.push(`${pkg}: ${item.cve || 'Advisory'} — ${item.title || 'Vulnerability'}`);
          }
        }

        cveAudits.push({ tool: 'composer', critical, high, moderate, low, advisories });

        const totalCve = critical + high + moderate + low;
        if (totalCve > 0) {
          findings.push(
            createFinding({
              category: 'security',
              severity: critical > 0 ? 'critical' : high > 0 ? 'high' : 'medium',
              verificationStatus: 'confirmed',
              title: `${totalCve} CVE / kerentanan paket terdeteksi di Composer (${critical} Critical, ${high} High)`,
              description: `Hasil \`composer audit\` menemukan kerentanan keamanan pada dependensi PHP/Laravel yang terpasang di composer.lock.`,
              location: 'composer.lock',
              affectedRole: 'Sistem / Semua Pengguna',
              reproductionSteps: ['Jalankan `composer audit` di direktori proyek.'],
              rootCause: 'Versi framework atau library pihak ketiga di composer.lock mengandung CVE yang sudah dipublikasikan.',
              expected: '0 kerentanan CVE aktif pada dependensi produksi.',
              actual: `Ditemukan ${totalCve} security advisories aktif.`,
              impact: 'Rentan terhadap eksploitasi bilinen (CVE) di sisi server.',
              evidence: advisories.slice(0, 8).join('\n'),
              recommendation: 'Jalankan `composer update` untuk memperbarui paket rentan ke versi patch terbaru lalu verifikasi ulang dengan `composer audit`.',
              source: 'test-suite',
            }),
          );
        }
      } catch {
        // ignore parse failure
      }
    }
  }

  // 3. NPM Audit (Node.js CVE scan)
  if (fs.existsSync(path.join(workingDir, 'package-lock.json'))) {
    onLog('Memindai kerentanan paket NPM via npm audit...');
    const npmRes = runCmdCapture(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['audit', '--json'],
      workingDir,
      20000,
    );
    if (npmRes.stdout.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(npmRes.stdout) as {
          metadata?: { vulnerabilities?: { critical?: number; high?: number; moderate?: number; low?: number } };
          vulnerabilities?: Record<string, { severity?: string; via?: (string | { title?: string })[] }>;
        };
        const v = parsed.metadata?.vulnerabilities;
        if (v) {
          const critical = v.critical ?? 0;
          const high = v.high ?? 0;
          const moderate = v.moderate ?? 0;
          const low = v.low ?? 0;
          const advisories: string[] = [];
          for (const [pkg, info] of Object.entries(parsed.vulnerabilities || {}).slice(0, 8)) {
            advisories.push(`${pkg} (${info.severity || 'unknown'})`);
          }
          cveAudits.push({ tool: 'npm', critical, high, moderate, low, advisories });

          if (critical > 0 || high > 0) {
            findings.push(
              createFinding({
                category: 'security',
                severity: critical > 0 ? 'critical' : 'high',
                verificationStatus: 'confirmed',
                title: `Kerentanan dependensi NPM (${critical} Critical, ${high} High, ${moderate} Moderate)`,
                description: 'Hasil `npm audit` mendeteksi kerentanan keamanan pada paket Node.js di package-lock.json.',
                location: 'package-lock.json',
                affectedRole: 'Sistem / Semua Pengguna',
                reproductionSteps: ['Jalankan `npm audit` di direktori proyek.'],
                rootCause: 'Versi dependensi di package-lock.json memiliki advisory keamanan aktif.',
                expected: 'Tidak ada kerentanan Critical/High di dependensi.',
                actual: `${critical} critical, ${high} high, ${moderate} moderate vulnerabilities.`,
                evidence: advisories.join(', '),
                recommendation: 'Jalankan `npm audit fix` atau upgrade paket rentan ke versi aman.',
                source: 'test-suite',
              }),
            );
          }
        }
      } catch {
        // ignore
      }
    }
  }

  return { testSuiteSummary, testCases, cveAudits, findings };
}
