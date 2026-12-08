import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CodeAuditSummary,
  DatabaseAuditSummary,
  DatabaseTableInfo,
  FeatureItem,
  Finding,
  RouteItem,
  SecurityStrength,
} from '../../../shared/types.js';
import { createFinding } from './findingUtils.js';

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'vendor',
  'coverage',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  'storage',
  'data',
  '.idea',
  '.vscode',
]);

const CODE_EXTENSIONS: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.php': 'PHP',
  '.blade.php': 'Blade/PHP',
  '.py': 'Python',
  '.go': 'Go',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.css': 'CSS',
  '.scss': 'SCSS',
  '.html': 'HTML',
  '.sql': 'SQL',
  '.prisma': 'Prisma',
};

const SECRET_RULES: { name: string; regex: RegExp }[] = [
  { name: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/ },
  { name: 'Stripe Live Secret Key', regex: /sk_live_[0-9a-zA-Z]{24,}/ },
  { name: 'GitHub Token', regex: /ghp_[0-9a-zA-Z]{36}/ },
  { name: 'Private Key Material', regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  {
    name: 'Hardcoded OpenAI/Anthropic Key',
    regex: /\b(sk-[a-zA-Z0-9]{32,}|sk-ant-[a-zA-Z0-9_-]{32,})\b/,
  },
];

const SECURITY_CODE_RULES: {
  id: string;
  title: string;
  severity: 'high' | 'medium';
  regex: RegExp;
  rootCause: string;
  recommendation: string;
  extensions: string[];
}[] = [
  {
    id: 'eval-usage',
    title: 'Penggunaan eval() atau new Function()',
    severity: 'high',
    regex: /\b(eval\s*\(|new\s+Function\s*\()/,
    rootCause: 'Eksekusi string dinamis dengan eval()/new Function() membuka celah Remote/Client Code Injection.',
    recommendation: 'Hapus eval()/new Function() dan gunakan JSON.parse atau parser/dispatch map yang aman.',
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.mjs'],
  },
  {
    id: 'dangerous-html',
    title: 'Rendering HTML mentah tanpa sanitasi (dangerouslySetInnerHTML / innerHTML / {!! !!})',
    severity: 'medium',
    regex: /(dangerouslySetInnerHTML|\.innerHTML\s*=|\{!!\s*\$)/,
    rootCause: 'Menyisipkan variabel ke DOM/HTML tanpa escaping rentan terhadap serangan Cross-Site Scripting (XSS).',
    recommendation: 'Gunakan escaping default ({{ $var }}) atau sanitasi konten dengan DOMPurify / HTMLPurifier.',
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.php', '.blade.php', '.vue'],
  },
  {
    id: 'tls-disabled',
    title: 'Verifikasi sertifikat TLS/SSL dinonaktifkan (verify => false / rejectUnauthorized: false)',
    severity: 'high',
    regex: /rejectUnauthorized\s*:\s*false|['"]verify['"]\s*=>\s*false|CURLOPT_SSL_VERIFYPEER\s*,\s*false/i,
    rootCause: 'HTTP client mematikan verifikasi sertifikat TLS sehingga rentan terhadap serangan Man-in-the-Middle (MITM).',
    recommendation: 'Hapus disable TLS verification dan perbaiki CA bundle sertifikat lokal (cacert.pem) jika diperlukan saat dev.',
    extensions: ['.js', '.ts', '.php', '.py'],
  },
  {
    id: 'raw-sql-concat',
    title: 'Potensi SQL Injection dari interpolasi query mentah',
    severity: 'high',
    regex:
      /(SELECT|INSERT|UPDATE|DELETE)\s+[^`'"\n]{0,90}(\$\{|\.\s*\$_(GET|POST|REQUEST)|%\s*\()/i,
    rootCause: 'Variabel disambungkan langsung ke string SQL tanpa parameter binding.',
    recommendation: 'Selalu gunakan parameterized query / prepared statements atau ORM query builder.',
    extensions: ['.js', '.ts', '.php', '.py'],
  },
  {
    id: 'shell-exec-external',
    title: 'Eksekusi perintah shell/OS eksternal (@exec / shell_exec / python3)',
    severity: 'high',
    regex: /(@?exec|shell_exec|passthru|proc_open)\s*\([^)]*(python3?|wkhtmltopdf|\/usr\/|convert)/i,
    rootCause: 'Fitur bergantung pada eksekusi binary OS eksternal lewat shell yang rapuh lintas OS (Windows/serverless) dan berisiko Command Injection.',
    recommendation: 'Ganti dengan library native di bahasa utama (misal chillerlan/php-qrcode di PHP atau package npm native di Node.js).',
    extensions: ['.php', '.js', '.ts', '.py'],
  },
  {
    id: 'mass-assignment',
    title: 'Model menggunakan $guarded = [] (Potensi Mass Assignment)',
    severity: 'medium',
    regex: /protected\s+\$guarded\s*=\s*\[\s*\]\s*;/,
    rootCause: 'Mengosongkan $guarded mengizinkan semua kolom tabel (termasuk role/is_admin/status) diisi lewat ::create($request->all()).',
    recommendation: 'Definisikan $fillable secara eksplisit dan selalu gunakan $request->validated() saat menyimpan data.',
    extensions: ['.php'],
  },
];

export interface PreparedRepo {
  workingDir: string;
  sourceType: 'local' | 'github';
  sourceRef: string;
  cleanup: () => void;
}

export interface CodeAuditOutput {
  findings: Finding[];
  summary: CodeAuditSummary;
  databaseAudit?: DatabaseAuditSummary;
  securityStrengths: SecurityStrength[];
  codeFeatures: FeatureItem[];
  allRelativeFiles: string[];
}

export function isGitUrl(input: string): boolean {
  return (
    /^https?:\/\/(github\.com|gitlab\.com|bitbucket\.org)\//i.test(input) || /\.git$/i.test(input)
  );
}

export function prepareCodeWorkspace(
  repoPathOrUrl: string,
  onLog: (msg: string) => void,
): PreparedRepo {
  const trimmed = repoPathOrUrl.trim();
  const isRemote = isGitUrl(trimmed);

  if (isRemote) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webauditor-repo-'));
    onLog(`Melakukan shallow clone repository Git: ${trimmed}`);
    execFileSync('git', ['clone', '--depth', '1', trimmed, tempDir], {
      stdio: 'pipe',
      timeout: 45000,
    });
    return {
      workingDir: tempDir,
      sourceType: 'github',
      sourceRef: trimmed,
      cleanup: () => fs.rmSync(tempDir, { recursive: true, force: true }),
    };
  }

  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Direktori source code tidak ditemukan: ${resolved}`);
  }
  return {
    workingDir: resolved,
    sourceType: 'local',
    sourceRef: trimmed,
    cleanup: () => undefined,
  };
}

function detectStack(rootDir: string): string[] {
  const stack = new Set<string>();

  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    stack.add('Node.js');
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        workspaces?: unknown;
      };
      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (allDeps['next']) stack.add('Next.js');
      if (allDeps['react']) stack.add('React');
      if (allDeps['vue']) stack.add('Vue');
      if (allDeps['vite']) stack.add('Vite');
      if (allDeps['express']) stack.add('Express');
      if (allDeps['fastify']) stack.add('Fastify');
      if (allDeps['tailwindcss'] || allDeps['@tailwindcss/vite']) stack.add('Tailwind CSS');
      if (allDeps['typescript']) stack.add('TypeScript');
      if (allDeps['prisma'] || allDeps['@prisma/client']) stack.add('Prisma');
      if (allDeps['@supabase/supabase-js']) stack.add('Supabase');
      if (allDeps['playwright'] || allDeps['playwright-core']) stack.add('Playwright');
      if (pkg.workspaces) stack.add('Monorepo Workspaces');
    } catch {
      // ignore
    }
  }

  const composerPath = path.join(rootDir, 'composer.json');
  if (fs.existsSync(composerPath)) {
    stack.add('PHP');
    try {
      const comp = JSON.parse(fs.readFileSync(composerPath, 'utf-8')) as {
        require?: Record<string, string>;
      };
      const req = comp.require ?? {};
      if (req['laravel/framework']) stack.add('Laravel');
      if (req['livewire/livewire']) stack.add('Livewire');
      if (req['filament/filament']) stack.add('Filament');
      if (req['midtrans/midtrans-php']) stack.add('Midtrans');
    } catch {
      // ignore
    }
  }

  if (
    fs.existsSync(path.join(rootDir, 'requirements.txt')) ||
    fs.existsSync(path.join(rootDir, 'pyproject.toml'))
  ) {
    stack.add('Python');
  }
  if (fs.existsSync(path.join(rootDir, 'go.mod'))) stack.add('Go');
  if (
    fs.existsSync(path.join(rootDir, 'Dockerfile')) ||
    fs.existsSync(path.join(rootDir, 'docker-compose.yml'))
  ) {
    stack.add('Docker');
  }

  return Array.from(stack);
}

function walkFiles(rootDir: string, maxFiles = 900): string[] {
  const results: string[] = [];
  const stack: string[] = [rootDir];

  while (stack.length > 0 && results.length < maxFiles) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (IGNORE_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function extractRoutes(
  workingDir: string,
  allFiles: string[],
): { routes: RouteItem[]; findings: Finding[] } {
  const routes: RouteItem[] = [];
  const findings: Finding[] = [];

  for (const fullPath of allFiles) {
    const rel = path.relative(workingDir, fullPath).replace(/\\/g, '/');

    // Laravel routes/*.php
    if (/^routes\/(web|api)\.php$/i.test(rel)) {
      const content = fs.readFileSync(fullPath, 'utf-8');
      const lines = content.split('\n');
      let groupMiddleware: string[] = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const mwMatch = line.match(/middleware\s*\(\s*\[?([^\])]+)\]?\s*\)/i);
        if (mwMatch && /group\s*\(/i.test(line + (lines[i + 1] || ''))) {
          groupMiddleware = mwMatch[1]
            .split(',')
            .map((s) => s.replace(/['"\s]/g, ''))
            .filter(Boolean);
        }
        if (/^\s*\}\s*\)\s*;/.test(line)) {
          groupMiddleware = [];
        }

        const rMatch = line.match(
          /Route::(get|post|put|patch|delete|any)\s*\(\s*['"]([^'"]+)['"]\s*,\s*([^;)]+)/i,
        );
        if (rMatch) {
          const inlineMw = line.match(/->middleware\s*\(\s*\[?([^\])]+)\]?\s*\)/i);
          const mw = [
            ...groupMiddleware,
            ...(inlineMw
              ? inlineMw[1]
                  .split(',')
                  .map((s) => s.replace(/['"\s]/g, ''))
                  .filter(Boolean)
              : []),
          ];
          const authProtected = mw.some((m) => /auth|role|admin|sanctum|verified|can:/i.test(m));
          const routePath = rMatch[2];
          routes.push({
            method: rMatch[1].toUpperCase(),
            path: routePath,
            handler: rMatch[3].trim().slice(0, 80),
            middleware: mw,
            file: rel,
            line: i + 1,
            authProtected,
          });

          // Flag unprotected sensitive admin/staff routes
          if (
            /^\/?(admin|staff|mentor|dashboard|users|settings|delete|destroy)/i.test(routePath) &&
            !authProtected
          ) {
            findings.push(
              createFinding({
                category: 'security',
                severity: 'high',
                verificationStatus: 'potential',
                title: `Rute sensitif "${rMatch[1].toUpperCase()} ${routePath}" tanpa middleware auth/role eksplisit`,
                description: `Rute yang mengarah ke area sensitif tidak terlihat berada dalam grup middleware auth/role di ${rel}.`,
                location: `${rel}:${i + 1}`,
                affectedRole: 'Guest / Pengguna Tidak Berwenang',
                rootCause: 'Tidak ditemukan middleware `auth` atau `role` pada definisi route (kecuali diperiksa secara internal di dalam controller/Livewire).',
                expected: 'Seluruh rute admin/staff/dashboard wajib diproteksi middleware auth & role di level router.',
                actual: `Route ${routePath} terdeteksi dengan middleware: [${mw.join(', ') || 'none'}].`,
                impact: 'Berisiko Unauthorized Access atau Broken Access Control (OWASP A01).',
                recommendation: 'Bungkus rute sensitif dalam Route::middleware(["auth", "role:..."])->group(...).',
                source: 'static',
              }),
            );
          }
        }
      }
    }

    // Express / Fastify routes
    if (/\.(ts|js|mjs)$/i.test(rel) && /(routes|controllers|api|server\/src)/i.test(rel)) {
      const content = fs.readFileSync(fullPath, 'utf-8');
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(
          /\b(?:app|router|fastify)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/i,
        );
        if (m) {
          const hasAuth = /auth|verify|jwt|protect|requireAdmin|guard/i.test(lines[i]);
          routes.push({
            method: m[1].toUpperCase(),
            path: m[2],
            handler: path.basename(rel),
            middleware: hasAuth ? ['auth-middleware'] : [],
            file: rel,
            line: i + 1,
            authProtected: hasAuth,
          });
        }
      }
    }

    // Next.js App Router pages/API
    if (/^(src\/)?app\/.*\/(page|route)\.(tsx|ts|jsx|js)$/i.test(rel)) {
      const routePath =
        '/' +
        rel
          .replace(/^(src\/)?app\//i, '')
          .replace(/\/?(page|route)\.(tsx|ts|jsx|js)$/i, '');
      routes.push({
        method: /route\./i.test(rel) ? 'API' : 'GET',
        path: routePath || '/',
        handler: rel,
        middleware: [],
        file: rel,
        line: 1,
        authProtected: false,
      });
    }
  }

  return { routes: routes.slice(0, 120), findings };
}

function analyzeDatabaseIntegrity(
  workingDir: string,
  allFiles: string[],
): { databaseAudit?: DatabaseAuditSummary; findings: Finding[] } {
  const findings: Finding[] = [];
  const tables: DatabaseTableInfo[] = [];
  const softDeleteRisks: DatabaseAuditSummary['softDeleteRisks'] = [];
  const missingIndexWarnings: string[] = [];
  let engine = '';

  // 1. Laravel Migrations
  const migrationFiles = allFiles.filter((f) =>
    /database[\\/]migrations[\\/].*\.php$/i.test(f),
  );
  if (migrationFiles.length > 0) {
    engine = 'Laravel Migrations';
    for (const file of migrationFiles) {
      const rel = path.relative(workingDir, file).replace(/\\/g, '/');
      const content = fs.readFileSync(file, 'utf-8');
      const createRegex = /Schema::create\s*\(\s*['"]([^'"]+)['"]\s*,\s*function[\s\S]*?\}\s*\)\s*;/g;
      let match: RegExpExecArray | null;
      while ((match = createRegex.exec(content)) !== null) {
        const tableName = match[1];
        const block = match[0];
        const columnsCount = (block.match(/\$table->(id|string|text|longText|integer|bigInteger|unsignedBigInteger|boolean|decimal|float|double|date|dateTime|timestamp|enum|json|foreignId|uuid)\s*\(/g) || []).length;
        const foreignKeysCount = (block.match(/\$table->(foreignId|foreign)\s*\(/g) || []).length;
        const indexesCount = (block.match(/->(index|unique|primary)\s*\(|\$table->(index|unique)\s*\(/g) || []).length;
        const hasSoftDeletes = /\$table->softDeletes\s*\(/i.test(block);
        const hasTimestamps = /\$table->timestamps\s*\(/i.test(block);

        tables.push({
          name: tableName,
          sourceFile: rel,
          columnsCount,
          hasSoftDeletes,
          foreignKeysCount,
          indexesCount,
          hasTimestamps,
        });

        // Check foreignId without constrained() or onDelete
        const fkWithoutConstrained = (block.match(/\$table->foreignId\([^)]+\)\s*;/g) || []).length;
        if (fkWithoutConstrained > 0) {
          missingIndexWarnings.push(
            `Tabel "${tableName}" (${rel}) memiliki ${fkWithoutConstrained} foreignId() tanpa ->constrained() (tanpa FK constraint DB).`,
          );
          findings.push(
            createFinding({
              category: 'database',
              severity: 'medium',
              verificationStatus: 'confirmed',
              title: `Foreign key tanpa constraint pada tabel "${tableName}"`,
              description: `Kolom foreignId() pada migrasi ${rel} tidak memanggil ->constrained() sehingga referential integrity tidak dijaga di level database.`,
              location: rel,
              rootCause: 'Migrasi mendefinisikan foreignId() sebagai kolom integer biasa tanpa foreign key constraint.',
              expected: 'Gunakan ->constrained()->cascadeOnDelete() atau ->nullOnDelete() sesuai aturan bisnis.',
              actual: `${fkWithoutConstrained} kolom foreignId tanpa constrained().`,
              impact: 'Berisiko muncul data yatim (orphan records) ketika data induk dihapus.',
              recommendation: 'Tambahkan ->constrained() dan strategi onDelete yang eksplisit pada migration.',
              source: 'database',
            }),
          );
        }
      }
    }

    // Cross-check Eloquent SoftDeletes vs belongsTo without withTrashed() (SpeakUp BUG-01!)
    const modelFiles = allFiles.filter((f) => /app[\\/]Models[\\/].*\.php$/i.test(f));
    const softDeletedModels = new Set<string>();
    const modelContents = new Map<string, { rel: string; content: string; lines: string[] }>();

    for (const mf of modelFiles) {
      const rel = path.relative(workingDir, mf).replace(/\\/g, '/');
      const content = fs.readFileSync(mf, 'utf-8');
      const classMatch = content.match(/class\s+(\w+)\s+extends/);
      const modelName = classMatch ? classMatch[1] : path.basename(mf, '.php');
      modelContents.set(modelName, { rel, content, lines: content.split('\n') });
      if (/use\s+[^;]*SoftDeletes\b/.test(content)) {
        softDeletedModels.add(modelName);
      }
    }

    for (const [modelName, info] of modelContents.entries()) {
      for (const sdModel of softDeletedModels) {
        if (sdModel === modelName) continue;
        // Find belongsTo(TargetModel::class)
        const relRegex = new RegExp(
          `function\\s+(\\w+)\\s*\\([^)]*\\)[^{]*\\{[\\s\\S]{0,240}?belongsTo\\s*\\(\\s*${sdModel}::class[^;]*;`,
          'g',
        );
        let m: RegExpExecArray | null;
        while ((m = relRegex.exec(info.content)) !== null) {
          if (!/->withTrashed\s*\(/.test(m[0])) {
            const upToMatch = info.content.slice(0, m.index);
            const lineNum = upToMatch.split('\n').length;
            softDeleteRisks.push({
              model: modelName,
              relation: m[1],
              targetModel: sdModel,
              file: info.rel,
              line: lineNum,
            });
            findings.push(
              createFinding({
                category: 'database',
                severity: 'critical',
                verificationStatus: 'confirmed',
                title: `SoftDelete Null-Pointer Crash Risk: ${modelName}::${m[1]}() tanpa ->withTrashed()`,
                description: `Model "${sdModel}" menggunakan SoftDeletes, tetapi relasi ${modelName}::${m[1]}() memakai belongsTo(${sdModel}::class) tanpa ->withTrashed().`,
                location: `${info.rel}:${lineNum}`,
                affectedRole: 'Semua Role yang mengakses data historis',
                reproductionSteps: [
                  `Soft-delete salah satu record "${sdModel}" yang sudah berelasi dengan "${modelName}".`,
                  `Buka halaman yang menampilkan daftar/detail "${modelName}" dan mengakses properti $${m[1]}->...`,
                ],
                rootCause: `Eloquent mengembalikan null untuk relasi ${modelName}::${m[1]}() ketika record ${sdModel} sudah di-soft-delete karena ->withTrashed() tidak dipanggil.`,
                expected: `Relasi historis tetap dapat dibaca aman menggunakan ->withTrashed() dan null-safe operator (?->) di view.`,
                actual: `Potensi crash HTTP 500 ("Attempt to read property on null") di seluruh halaman yang mengakses relasi ${m[1]}.`,
                impact: 'Menghapus 1 data master dapat membuat seluruh halaman riwayat/dashboard pengguna error 500.',
                evidence: m[0].trim().slice(0, 220),
                recommendation: `Tambahkan ->withTrashed() pada ${modelName}::${m[1]}() di ${info.rel}:${lineNum} dan gunakan null-safe operator (?->) pada template.`,
                source: 'database',
              }),
            );
          }
        }
      }
    }
  }

  // 2. Prisma Schema
  const prismaFile = allFiles.find((f) => /schema\.prisma$/i.test(f));
  if (prismaFile) {
    engine = engine ? `${engine} + Prisma` : 'Prisma Schema';
    const rel = path.relative(workingDir, prismaFile).replace(/\\/g, '/');
    const content = fs.readFileSync(prismaFile, 'utf-8');
    const modelRegex = /model\s+(\w+)\s*\{([\s\S]*?)\}/g;
    let m: RegExpExecArray | null;
    while ((m = modelRegex.exec(content)) !== null) {
      const body = m[2];
      const fieldLines = body
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('//') && !l.startsWith('@@'));
      tables.push({
        name: m[1],
        sourceFile: rel,
        columnsCount: fieldLines.length,
        hasSoftDeletes: /deletedAt/i.test(body),
        foreignKeysCount: (body.match(/@relation\(/g) || []).length,
        indexesCount: (body.match(/@@index\(|@@unique\(|@unique/g) || []).length,
        hasTimestamps: /createdAt|updatedAt/i.test(body),
      });
    }
  }

  // 3. Raw SQL / SQLite CREATE TABLE fallback
  if (tables.length === 0) {
    const sqlLikeFiles = allFiles.filter((f) => /\.(sql|ts|js)$/i.test(f) && /(schema|database|migration|init)/i.test(f));
    for (const sf of sqlLikeFiles) {
      const rel = path.relative(workingDir, sf).replace(/\\/g, '/');
      const content = fs.readFileSync(sf, 'utf-8');
      const tblRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"']?(\w+)[`"']?\s*\(([\s\S]*?)\);/gi;
      let m: RegExpExecArray | null;
      while ((m = tblRegex.exec(content)) !== null) {
        engine = engine || 'SQL / SQLite DDL';
        const block = m[2];
        const colLines = block
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s && !/^(FOREIGN\s+KEY|PRIMARY\s+KEY|UNIQUE|CONSTRAINT)/i.test(s));
        tables.push({
          name: m[1],
          sourceFile: rel,
          columnsCount: colLines.length,
          hasSoftDeletes: /deleted_at/i.test(block),
          foreignKeysCount: (block.match(/FOREIGN\s+KEY|REFERENCES/gi) || []).length,
          indexesCount: (content.match(new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX[\\s\\S]{0,60}\\b${m[1]}\\b`, 'gi')) || []).length,
          hasTimestamps: /created_at|updated_at/i.test(block),
        });
      }
    }
  }

  if (!engine && tables.length === 0) {
    return { databaseAudit: undefined, findings };
  }

  return {
    databaseAudit: {
      engine,
      tables,
      softDeleteRisks,
      missingIndexWarnings,
    },
    findings,
  };
}

export async function runCodeAuditOnDir(
  repo: PreparedRepo,
  onLog: (msg: string) => void,
): Promise<CodeAuditOutput> {
  const { workingDir, sourceType, sourceRef } = repo;
  const findings: Finding[] = [];
  const securityStrengths: SecurityStrength[] = [];
  const codeFeatures: FeatureItem[] = [];

  onLog(`Memindai struktur, rute, database, dan kode sumber di ${workingDir}...`);
  const detectedStack = detectStack(workingDir);
  const allFiles = walkFiles(workingDir, 900);
  const allRelativeFiles = allFiles.map((f) => path.relative(workingDir, f).replace(/\\/g, '/'));

  const isLaravel = detectedStack.includes('Laravel') || fs.existsSync(path.join(workingDir, 'artisan'));

  // 1. Route extraction
  const routeRes = extractRoutes(workingDir, allFiles);
  findings.push(...routeRes.findings);

  // 2. Database schema & SoftDeletes integrity check
  const dbRes = analyzeDatabaseIntegrity(workingDir, allFiles);
  findings.push(...dbRes.findings);

  // 3. Top-level repository hygiene
  const hasReadme = allRelativeFiles.some((f) => path.basename(f).toLowerCase() === 'readme.md');
  const hasGitignore = fs.existsSync(path.join(workingDir, '.gitignore'));
  const hasTestFiles = allRelativeFiles.some((f) =>
    /(?:^|\/)(?:tests?\/.*|\S+\.(?:test|spec))\.(ts|tsx|js|jsx|php|py)$/i.test(f),
  );

  if (!hasReadme) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: 'Dokumentasi README.md tidak ditemukan',
        description: 'Repository tidak memiliki README.md yang menjelaskan arsitektur, instalasi, dan konfigurasi environment.',
        location: sourceRef,
        recommendation: 'Tambahkan README.md lengkap dengan panduan setup, tech stack, dan env variables.',
        source: 'static',
      }),
    );
  }

  if (!hasGitignore) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: 'File .gitignore tidak ditemukan',
        description: 'File sensitif (.env), dependensi, dan build artifacts berisiko ikut ter-commit ke Git.',
        location: sourceRef,
        recommendation: 'Tambahkan .gitignore standar sesuai framework proyek.',
        source: 'static',
      }),
    );
  }

  if (!hasTestFiles) {
    findings.push(
      createFinding({
        category: 'functional',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: 'Tidak ditemukan automated test files (Unit / Feature Test)',
        description: 'Proyek belum memiliki automated tests sehingga validasi regresi hanya mengandalkan pengecekan manual.',
        location: sourceRef,
        rootCause: 'Tidak ada file test di direktori tests/ maupun file *.test.* / *.spec.*.',
        expected: 'Minimal terdapat smoke/feature test untuk alur kritis (Auth, RBAC, CRUD utama).',
        actual: '0 file automated test ditemukan.',
        recommendation: 'Tambahkan automated feature/unit tests untuk autentikasi, otorisasi role, dan transaksi inti.',
        source: 'static',
      }),
    );
  }

  // 4. Check .env exposure & configuration traps (NEVER leak secret values!)
  const envPath = path.join(workingDir, '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    if (sourceType === 'github') {
      findings.push(
        createFinding({
          category: 'security',
          severity: 'critical',
          verificationStatus: 'confirmed',
          title: 'File .env ikut ter-commit di repository Git!',
          description: 'File .env ditemukan langsung di dalam repository remote yang di-clone.',
          location: '.env',
          affectedRole: 'Sistem / Publik',
          rootCause: 'File .env tidak diabaikan di .gitignore dan sudah masuk ke riwayat commit.',
          expected: 'Hanya .env.example yang boleh ada di Git repository.',
          actual: 'File .env nyata ikut ter-commit.',
          impact: 'Kebocoran penuh kredensial database, API key, dan APP_KEY.',
          recommendation: 'Jalankan `git rm --cached .env`, tambahkan ke .gitignore, dan rotasi semua secret.',
          source: 'static',
        }),
      );
    } else {
      const gitignoreContent = hasGitignore
        ? fs.readFileSync(path.join(workingDir, '.gitignore'), 'utf-8')
        : '';
      if (!/^\s*\.env\b/m.test(gitignoreContent)) {
        findings.push(
          createFinding({
            category: 'security',
            severity: 'high',
            verificationStatus: 'confirmed',
            title: 'File .env belum tercantum di .gitignore',
            description: 'File .env ada di direktori lokal tetapi tidak dilindungi .gitignore.',
            location: '.gitignore',
            recommendation: 'Tambahkan `.env` ke .gitignore agar tidak pernah ter-push ke repository.',
            source: 'static',
          }),
        );
      }
    }

    if (/^\s*APP_DEBUG\s*=\s*true\b/im.test(envContent)) {
      findings.push(
        createFinding({
          category: 'security',
          severity: 'medium',
          verificationStatus: 'confirmed',
          title: 'APP_DEBUG=true aktif pada konfigurasi .env',
          description: 'Mode debug aktif akan menampilkan stack trace, query SQL, dan variabel server jika terjadi exception.',
          location: '.env',
          rootCause: 'Variabel APP_DEBUG diset true.',
          expected: 'APP_DEBUG=false pada environment staging/produksi.',
          actual: 'APP_DEBUG=true.',
          recommendation: 'Pastikan APP_DEBUG=false sebelum deployment produksi.',
          source: 'static',
        }),
      );
    }

    if (/^\s*SESSION_ENCRYPT\s*=\s*false\b/im.test(envContent)) {
      findings.push(
        createFinding({
          category: 'security',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: 'SESSION_ENCRYPT=false pada .env',
          description: 'Payload session tidak dienkripsi secara eksplisit pada konfigurasi saat ini.',
          location: '.env',
          recommendation: 'Aktifkan SESSION_ENCRYPT=true untuk keamanan data sesi produksi.',
          source: 'static',
        }),
      );
    }

    // Detect empty critical API keys in .env
    const emptyKeyMatches = envContent.match(
      /^\s*([A-Z0-9_]*(?:API_KEY|SERVER_KEY|SECRET_KEY|CLIENT_SECRET|OPENAI_KEY|GEMINI_KEY))\s*=\s*$/gm,
    );
    if (emptyKeyMatches && emptyKeyMatches.length > 0) {
      const keyNames = emptyKeyMatches.map((l) => l.split('=')[0].trim());
      findings.push(
        createFinding({
          category: 'features',
          severity: 'high',
          verificationStatus: 'confirmed',
          title: `${keyNames.length} API Key integrasi eksternal masih kosong di .env (${keyNames.slice(0, 3).join(', ')})`,
          description: `Fitur yang bergantung pada layanan eksternal (${keyNames.join(', ')}) akan gagal bekerja atau hanya fallback error karena key di .env kosong.`,
          location: '.env',
          affectedRole: 'Pengguna fitur integrasi AI / Payment',
          rootCause: `Variabel environment ${keyNames.join(', ')} tidak memiliki nilai.`,
          expected: 'Seluruh key layanan aktif terisi (atau menyediakan mode mock/fallback yang jelas).',
          actual: `Nilai kosong di .env untuk: ${keyNames.join(', ')}.`,
          recommendation: 'Isi konfigurasi API key yang valid di .env dan dokumentasikan cara mendapatkannya di README.md.',
          source: 'static',
        }),
      );
    }
  }

  // 5. Walk all code files for deep checks
  let totalFiles = 0;
  let totalLines = 0;
  const languages: Record<string, number> = {};
  let debugCallsCount = 0;
  let anyTypeCount = 0;
  let todoCount = 0;
  const largeFiles: { rel: string; lines: number }[] = [];
  const securityRuleHits = new Map<
    string,
    { rule: (typeof SECURITY_CODE_RULES)[number]; locations: string[]; sample: string }
  >();

  let usesPublicStorage = false;
  let usesCsrfMetaInJs = false;
  let hasCsrfMetaInLayout = false;
  let hasEagerLoading = false;
  let hasRoleMiddleware = false;
  let hasTimingSafeCompare = false;
  const placeholderHits: string[] = [];
  const suspiciousAscTakeHits: string[] = [];
  const nPlusOneHits: string[] = [];
  const unvalidatedInputHits: string[] = [];
  const hardcodedLocalhostHits: string[] = [];
  const effectLeakHits: string[] = [];
  const referencedEnvKeys = new Set<string>();
  const duplicateBlockMap = new Map<string, { file: string; line: number }[]>();

  for (const fullPath of allFiles) {
    const rel = path.relative(workingDir, fullPath).replace(/\\/g, '/');
    const lowerRel = rel.toLowerCase();
    if (lowerRel.endsWith('.min.js') || lowerRel.endsWith('.min.css')) continue;

    const ext = lowerRel.endsWith('.blade.php') ? '.blade.php' : path.extname(lowerRel);
    const lang = CODE_EXTENSIONS[ext];
    if (!lang) continue;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (stat.size > 450 * 1024) continue;

    const content = fs.readFileSync(fullPath, 'utf-8');
    const lines = content.split('\n');
    totalFiles++;
    totalLines += lines.length;
    languages[lang] = (languages[lang] || 0) + 1;

    if (lines.length > 500) {
      largeFiles.push({ rel, lines: lines.length });
    }

    const isTestOrExample = /\.(test|spec)\.|^tests?\/|example|sample|mock|fixture/i.test(lowerRel);
    const isSelfScannerFile = /codeAudit\.ts|webSecurityAudit\.ts|testSuiteRunner\.ts|webCrawler\.ts/i.test(rel);

    // Positive security & quality signals
    if (/->with\s*\(\s*\[?['"]/.test(content)) hasEagerLoading = true;
    if (/RoleMiddleware|RequiresAdminRole|hasRole|authorize\s*\(|Gate::allows/i.test(content)) {
      hasRoleMiddleware = true;
    }
    if (/hash_equals\s*\(|timingSafeEqual\s*\(/.test(content)) hasTimingSafeCompare = true;

    // Cross-file Laravel traps
    if (/Storage::disk\s*\(\s*['"]public['"]\s*\)|asset\s*\(\s*['"]storage\//i.test(content)) {
      usesPublicStorage = true;
    }
    if (/meta\[name=["']csrf-token["']\]|X-CSRF-TOKEN/i.test(content)) {
      usesCsrfMetaInJs = true;
    }
    if (/layouts?[\\/].*\.blade\.php$/i.test(rel) && /<meta\s+name=["']csrf-token["']/i.test(content)) {
      hasCsrfMetaInLayout = true;
    }

    if (!isTestOrExample && !isSelfScannerFile) {
      // Secret checks
      for (const rule of SECRET_RULES) {
        const lineIdx = lines.findIndex((l) => rule.regex.test(l));
        if (lineIdx !== -1) {
          findings.push(
            createFinding({
              category: 'security',
              severity: 'critical',
              verificationStatus: 'confirmed',
              title: `Hardcoded Secret terdeteksi di source code (${rule.name})`,
              description: `Kredensial rahasia (${rule.name}) ditulis langsung (hardcoded) di dalam kode sumber.`,
              location: `${rel}:${lineIdx + 1}`,
              affectedRole: 'Sistem / Publik',
              rootCause: 'Secret/API key ditanam langsung dalam kode dan bukan dari environment variable.',
              expected: 'Semua secret dibaca dari process.env / config() / env().',
              actual: `Pola ${rule.name} ditemukan di ${rel}:${lineIdx + 1}.`,
              recommendation: 'Segera pindahkan ke .env dan rotasi kredensial yang terekspos.',
              source: 'static',
            }),
          );
        }
      }

      // Security antipattern checks
      for (const rule of SECURITY_CODE_RULES) {
        if (!rule.extensions.includes(ext)) continue;
        const matchLineIdx = lines.findIndex((l) => rule.regex.test(l));
        if (matchLineIdx !== -1) {
          const entry = securityRuleHits.get(rule.id) ?? {
            rule,
            locations: [],
            sample: lines[matchLineIdx].trim().slice(0, 160),
          };
          if (entry.locations.length < 6) {
            entry.locations.push(`${rel}:${matchLineIdx + 1}`);
          }
          securityRuleHits.set(rule.id, entry);
        }
      }

      // Suspicious ASC + take/limit near "terakhir/terbaru/recent/latest" (SpeakUp BUG-04!)
      const ascIdx = lines.findIndex((l) =>
        /orderBy\s*\(\s*['"](?:created_at|updated_at|id)['"]\s*,\s*['"]asc['"]\s*\).*?(?:take|limit)\s*\(/i.test(
          l,
        ),
      );
      if (ascIdx !== -1 && /terakhir|terbaru|recent|latest/i.test(content)) {
        suspiciousAscTakeHits.push(`${rel}:${ascIdx + 1}`);
      }

      // Hardcoded dummy / placeholder URLs (SpeakUp zoom.us/j/... or lorem ipsum)
      const dummyIdx = lines.findIndex((l) =>
        /(zoom\.us\/j\/[a-z0-9-]+|lorem ipsum|dummy\s*(qris|payment|data|link)|coming soon)/i.test(
          l,
        ),
      );
      if (dummyIdx !== -1 && placeholderHits.length < 6) {
        placeholderHits.push(`${rel}:${dummyIdx + 1} (${lines[dummyIdx].trim().slice(0, 80)})`);
      }

      // N+1 Query Detector (DB query inside loop)
      if (ext === '.php' || ext === '.blade.php' || ext === '.ts' || ext === '.js') {
        for (let li = 0; li < lines.length; li++) {
          if (/\b(@?foreach|for\s*\(|\.forEach\s*\()/i.test(lines[li])) {
            const windowText = lines.slice(li, li + 12).join('\n');
            if (
              /(::where\s*\(|::find\s*\(|->where\s*\([^)]+\)->(?:get|first|count)\s*\(|prisma\.\w+\.(?:findUnique|findFirst|findMany)\s*\()/i.test(
                windowText,
              ) &&
              nPlusOneHits.length < 6
            ) {
              nPlusOneHits.push(`${rel}:${li + 1}`);
              break;
            }
          }
        }
      }

      // Unvalidated Mass Input Detector ($request->all() straight into create/update)
      if (ext === '.php') {
        const massIdx = lines.findIndex((l) =>
          /(::create|->update|->fill)\s*\(\s*\$request->all\s*\(\s*\)\s*\)/i.test(l),
        );
        if (massIdx !== -1 && unvalidatedInputHits.length < 6) {
          unvalidatedInputHits.push(`${rel}:${massIdx + 1}`);
        }
      }

      // Hardcoded localhost API URLs inside frontend source code
      const isFrontendCode =
        /(client\/src|resources\/js|src\/(components|pages|app|views|hooks|lib))/i.test(rel) &&
        /\.(tsx?|jsx?|vue|svelte)$/i.test(rel) &&
        !/vite\.config|next\.config/i.test(rel);
      if (isFrontendCode) {
        const lhIdx = lines.findIndex(
          (l) =>
            /['"`]https?:\/\/(localhost|127\.0\.0\.1):\d+/i.test(l) &&
            !/placeholder\s*=/i.test(l),
        );
        if (lhIdx !== -1 && hardcodedLocalhostHits.length < 6) {
          hardcodedLocalhostHits.push(`${rel}:${lhIdx + 1}`);
        }
      }

      // React useEffect setInterval / addEventListener missing cleanup
      if (ext === '.tsx' || ext === '.jsx') {
        if (/useEffect\s*\([\s\S]{0,400}(setInterval|addEventListener)\s*\(/.test(content)) {
          if (!/return\s*\(\s*\)\s*=>[\s\S]{0,200}(clearInterval|removeEventListener)/.test(content)) {
            if (effectLeakHits.length < 5) effectLeakHits.push(rel);
          }
        }
      }

      // Collect referenced env keys for .env.example drift check
      const envRegex = /(?:process\.env\.([A-Z][A-Z0-9_]{2,})|\benv\s*\(\s*['"]([A-Z][A-Z0-9_]{2,})['"])/g;
      let em: RegExpExecArray | null;
      while ((em = envRegex.exec(content)) !== null) {
        const key = em[1] || em[2];
        if (key && !/^(NODE_ENV|PORT|CI|PATH|HOME|PWD|FORCE_COLOR|NO_COLOR|CHROME_PATH|WEB_AUDITOR_.*)$/.test(key)) {
          referencedEnvKeys.add(key);
        }
      }

      // Cross-file code duplication detector (8-line meaningful blocks)
      if (lines.length >= 25 && (ext === '.php' || ext === '.ts' || ext === '.tsx' || ext === '.js')) {
        const cleaned = lines
          .map((l, idx) => ({ norm: l.trim().replace(/\s+/g, ' '), line: idx + 1 }))
          .filter(
            (x) =>
              x.norm.length >= 16 &&
              !x.norm.startsWith('import ') &&
              !x.norm.startsWith('use ') &&
              !x.norm.startsWith('//') &&
              !x.norm.startsWith('*') &&
              !/^[\{\}\[\]\(\);,]+$/.test(x.norm),
          );
        for (let ci = 0; ci <= cleaned.length - 8; ci += 4) {
          const sig = cleaned
            .slice(ci, ci + 8)
            .map((x) => x.norm)
            .join('\n');
          if (sig.length < 220) continue;
          const bucket = duplicateBlockMap.get(sig) ?? [];
          if (!bucket.some((b) => b.file === rel)) {
            bucket.push({ file: rel, line: cleaned[ci].line });
            duplicateBlockMap.set(sig, bucket);
          }
        }
      }

      // Code quality counters
      const debugMatches = content.match(/\b(console\.log|dd|var_dump|dump)\s*\(/g);
      if (debugMatches) debugCallsCount += debugMatches.length;

      if (ext === '.ts' || ext === '.tsx') {
        const anyMatches = content.match(/:\s*any\b/g);
        if (anyMatches) anyTypeCount += anyMatches.length;
      }

      const todoMatches = content.match(/\b(TODO|FIXME|HACK)\b/g);
      if (todoMatches) todoCount += todoMatches.length;
    }
  }

  // Emit Laravel-specific confirmed bugs
  if (isLaravel && usesPublicStorage) {
    const storageLink = path.join(workingDir, 'public', 'storage');
    if (!fs.existsSync(storageLink)) {
      findings.push(
        createFinding({
          category: 'functional',
          severity: 'high',
          verificationStatus: 'confirmed',
          title: 'Symlink public/storage belum dibuat (storage:link hilang)',
          description:
            'Kode menggunakan Storage::disk("public") atau asset("storage/..."), tetapi symlink public/storage tidak ditemukan sehingga gambar/file upload mengembalikan HTTP 404.',
          location: 'public/storage',
          affectedRole: 'Semua pengguna yang melihat gambar/file upload',
          reproductionSteps: [
            'Periksa direktori public/storage pada proyek.',
            'Upload foto profil/gambar atau akses URL /storage/... di browser.',
          ],
          rootCause: 'Perintah `php artisan storage:link` belum dijalankan atau symlink tidak ikut ter-deploy.',
          expected: 'public/storage terhubung ke storage/app/public sehingga aset upload dapat diakses (HTTP 200).',
          actual: 'public/storage tidak ada — seluruh URL /storage/* berpotensi 404 Not Found.',
          impact: 'Foto profil, bukti pembayaran/QRIS, atau gambar produk tidak muncul di halaman.',
          recommendation: 'Jalankan `php artisan storage:link` dan tambahkan langkah ini ke panduan setup / script deploy.',
          source: 'static',
        }),
      );
    }
  }

  if (isLaravel && usesCsrfMetaInJs && !hasCsrfMetaInLayout) {
    findings.push(
      createFinding({
        category: 'functional',
        severity: 'high',
        verificationStatus: 'confirmed',
        title: 'Tag <meta name="csrf-token"> hilang di master layout Blade',
        description:
          'Kode JavaScript/AJAX membaca meta[name="csrf-token"] atau mengirim header X-CSRF-TOKEN, tetapi file layout utama tidak memiliki tag <meta name="csrf-token">.',
        location: 'resources/views/layouts/',
        affectedRole: 'Pengguna fitur AJAX / Fetch API',
        reproductionSteps: [
          'Buka halaman yang memicu request POST AJAX (fetch/axios).',
          'Periksa Network tab di DevTools — request ditolak dengan HTTP 419 Page Expired.',
        ],
        rootCause: 'Layout Blade tidak menyertakan `<meta name="csrf-token" content="{{ csrf_token() }}">` di dalam `<head>`.',
        expected: 'Request POST AJAX mengirim CSRF token valid dan mendapat respons 200.',
        actual: 'Token kosong sehingga Laravel middleware VerifyCsrfToken menolak dengan HTTP 419.',
        impact: 'Fitur interaktif berbasis fetch/AJAX (misal chat/widget) gagal total di browser.',
        recommendation: 'Tambahkan `<meta name="csrf-token" content="{{ csrf_token() }}">` di dalam `<head>` master layout Blade.',
        source: 'static',
      }),
    );
  }

  // Emit aggregated security code rule hits
  for (const { rule, locations, sample } of securityRuleHits.values()) {
    findings.push(
      createFinding({
        category: rule.id === 'shell-exec-external' ? 'functional' : 'security',
        severity: rule.severity,
        verificationStatus: 'confirmed',
        title: `[Code Audit] ${rule.title}`,
        description: `Pola kode berisiko terdeteksi pada ${locations.length} lokasi di source code.`,
        location: locations.join(', '),
        rootCause: rule.rootCause,
        evidence: sample,
        recommendation: rule.recommendation,
        source: 'static',
      }),
    );
  }

  if (suspiciousAscTakeHits.length > 0) {
    findings.push(
      createFinding({
        category: 'businessLogic',
        severity: 'high',
        verificationStatus: 'potential',
        title: 'Potensi bug urutan data "Terbaru": orderBy(..., "asc")->take()/limit()',
        description:
          'Query memakai urutan ascending (asc) dengan batas take/limit pada modul yang menampilkan data terakhir/terbaru, sehingga berisiko mengambil data PALING LAMA bukan paling baru.',
        location: suspiciousAscTakeHits.join(', '),
        rootCause: 'Penggunaan orderBy("created_at", "asc")->take(N) mengambil N record paling awal di tabel.',
        expected: 'Gunakan latest()->take(N)->get()->reverse() jika ingin N data terbaru lalu diurutkan kronologis untuk grafik.',
        actual: 'Mengambil N data terlama terlebih dahulu.',
        recommendation: 'Periksa query tersebut; ubah ke orderByDesc/latest()->take(N) lalu reverse() di koleksi.',
        source: 'static',
      }),
    );
  }

  if (placeholderHits.length > 0) {
    findings.push(
      createFinding({
        category: 'features',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: `${placeholderHits.length} elemen Placeholder / Dummy Link hardcoded terdeteksi`,
        description:
          'Ditemukan data dummy, teks placeholder ("Lorem ipsum" / "Coming soon"), atau link eksternal hardcoded di source code.',
        location: placeholderHits.slice(0, 4).join(' | '),
        rootCause: 'Fitur atau konten belum dihubungkan sepenuhnya ke data dinamis / database.',
        expected: 'Seluruh tautan, media, dan teks antarmuka bersumber dari data nyata atau konfigurasi admin.',
        actual: `Terdeteksi ${placeholderHits.length} lokasi placeholder/hardcoded.`,
        recommendation: 'Ganti seluruh placeholder dan hardcoded link dengan data dinamis dari database/konfigurasi.',
        source: 'static',
      }),
    );
    codeFeatures.push({
      id: 'feat-placeholder',
      module: 'Source Code',
      name: 'Konten & Tautan Dinamis',
      description: 'Ditemukan placeholder / hardcoded dummy link pada kode produksi.',
      role: 'Semua Role',
      status: 'PLACEHOLDER',
      notes: placeholderHits[0],
    });
  }

  if (largeFiles.length > 0) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: largeFiles.length >= 4 ? 'medium' : 'low',
        verificationStatus: 'confirmed',
        title: `${largeFiles.length} file source code terlalu panjang (> 500 baris)`,
        description: 'File monolitik berukuran besar menurunkan keterbacaan, testability, dan maintainability.',
        location: largeFiles
          .slice(0, 5)
          .map((f) => `${f.rel} (${f.lines} baris)`)
          .join(', '),
        recommendation: 'Refaktor menjadi service/komponen/helper terpisah dengan Single Responsibility.',
        source: 'static',
      }),
    );
  }

  if (debugCallsCount >= 10) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: `${debugCallsCount} statement debug (console.log / dd / var_dump) tertinggal`,
        description: 'Banyak log debug tertinggal di kode produksi.',
        location: sourceRef,
        recommendation: 'Hapus statement debug atau gunakan structured logger dengan level log.',
        source: 'static',
      }),
    );
  }

  if (anyTypeCount >= 8) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: `${anyTypeCount} penggunaan tipe ": any" di TypeScript`,
        description: 'Penggunaan any berlebihan menghilangkan jaminan type-safety TypeScript.',
        location: sourceRef,
        recommendation: 'Ganti tipe any dengan interface/type eksplisit atau unknown + type guard.',
        source: 'static',
      }),
    );
  }

  if (todoCount >= 8) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'info',
        verificationStatus: 'confirmed',
        title: `${todoCount} komentar TODO/FIXME/HACK tertinggal di kode`,
        description: 'Masih ada pekerjaan tertunda yang ditandai di dalam source code.',
        location: sourceRef,
        recommendation: 'Selesaikan pekerjaan tertunda atau catat di issue tracker proyek.',
        source: 'static',
      }),
    );
  }

  if (nPlusOneHits.length > 0) {
    findings.push(
      createFinding({
        category: 'performance',
        severity: 'high',
        verificationStatus: 'potential',
        title: `Potensi N+1 Database Query dalam loop (${nPlusOneHits.length} lokasi)`,
        description: 'Terdeteksi pemanggilan query database di dalam blok perulangan (foreach/for) yang memicu lonjakan query saat data membesar.',
        location: nPlusOneHits.join(', '),
        rootCause: 'Query relasi/lookup dijalankan berulang di dalam loop alih-alih di-eager-load sekali di luar loop.',
        expected: 'Gunakan Eager Loading (`->with(...)`, Prisma `include`) atau batch query `whereIn(...)`.',
        actual: `Pola query-in-loop ditemukan di ${nPlusOneHits.join(', ')}.`,
        recommendation: 'Refaktor query ke luar loop menggunakan eager loading (`with()`) atau `whereIn` + map.',
        source: 'static',
      }),
    );
  }

  if (unvalidatedInputHits.length > 0) {
    findings.push(
      createFinding({
        category: 'security',
        severity: 'high',
        verificationStatus: 'confirmed',
        title: `Input tidak tervalidasi langsung masuk DB ($request->all()) di ${unvalidatedInputHits.length} lokasi`,
        description: 'Penggunaan `$request->all()` langsung ke `::create()`/`->update()` membuka risiko manipulasi kolom sensitif.',
        location: unvalidatedInputHits.join(', '),
        rootCause: 'Controller meneruskan seluruh parameter HTTP mentah tanpa memfilter lewat `$request->validated()`.',
        recommendation: 'Ganti `$request->all()` dengan `$request->validated()` atau `$request->only([...])` disertai validasi ketat.',
        source: 'static',
      }),
    );
  }

  if (hardcodedLocalhostHits.length > 0) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'medium',
        verificationStatus: 'confirmed',
        title: `Hardcoded URL localhost di kode frontend (${hardcodedLocalhostHits.length} file)`,
        description: 'Kode frontend mengandung URL `http://localhost:...` / `127.0.0.1` langsung sehingga akan gagal saat deploy ke server produksi.',
        location: hardcodedLocalhostHits.join(', '),
        recommendation: 'Gunakan relative path (`/api/...`) atau environment variable (`import.meta.env.VITE_API_URL` / `NEXT_PUBLIC_API_URL`).',
        source: 'static',
      }),
    );
  }

  if (effectLeakHits.length > 0) {
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'low',
        verificationStatus: 'potential',
        title: `Potensi memory leak: useEffect dengan listener/interval tanpa cleanup (${effectLeakHits.length} file)`,
        description: 'Komponen React mendaftarkan setInterval/addEventListener di useEffect tanpa mengembalikan fungsi cleanup.',
        location: effectLeakHits.join(', '),
        recommendation: 'Tambahkan `return () => { clearInterval(...); removeEventListener(...); }` di dalam useEffect.',
        source: 'static',
      }),
    );
  }

  const duplicatedPairs = Array.from(duplicateBlockMap.values()).filter((list) => list.length >= 2);
  if (duplicatedPairs.length >= 2) {
    const samplePairs = duplicatedPairs
      .slice(0, 4)
      .map((pair) => pair.map((p) => `${p.file}:${p.line}`).join(' ↔ '))
      .join(' | ');
    findings.push(
      createFinding({
        category: 'codeQuality',
        severity: 'low',
        verificationStatus: 'confirmed',
        title: `Duplikasi blok kode lintas file terdeteksi (${duplicatedPairs.length} blok identik)`,
        description: 'Ditemukan beberapa blok logika identik (>= 8 baris) yang diduplikasi di file berbeda.',
        location: samplePairs,
        recommendation: 'Ekstrak logika yang berulang menjadi helper/service/trait bersama agar perbaikan bug cukup di satu tempat (DRY).',
        source: 'static',
      }),
    );
  }

  const envExamplePath = path.join(workingDir, '.env.example');
  if (fs.existsSync(envExamplePath) && referencedEnvKeys.size > 0) {
    const exampleContent = fs.readFileSync(envExamplePath, 'utf-8');
    const missingInExample = Array.from(referencedEnvKeys).filter(
      (k) => !new RegExp(`^\\s*${k}\\s*=`, 'm').test(exampleContent),
    );
    if (missingInExample.length > 0) {
      findings.push(
        createFinding({
          category: 'codeQuality',
          severity: 'low',
          verificationStatus: 'confirmed',
          title: `${missingInExample.length} variabel environment belum terdokumentasi di .env.example`,
          description: `Kode membaca variabel environment (${missingInExample.slice(0, 6).join(', ')}) yang tidak tercantum di .env.example.`,
          location: '.env.example',
          recommendation: 'Tambahkan seluruh key env yang dibutuhkan aplikasi (tanpa nilai rahasia) ke .env.example.',
          source: 'static',
        }),
      );
    }
  }

  // Record verified Security / Architecture Strengths
  if (hasRoleMiddleware) {
    securityStrengths.push({
      area: 'Role-Based Access Control (RBAC)',
      detail: 'Terdeteksi implementasi middleware/guard berbasis role atau otorisasi eksplisit di kode backend.',
      status: 'KUAT',
    });
  }
  if (hasTimingSafeCompare) {
    securityStrengths.push({
      area: 'Timing-Safe Cryptographic Comparison',
      detail: 'Kode menggunakan hash_equals() / timingSafeEqual() untuk verifikasi signature/token.',
      status: 'KUAT',
    });
  }
  if (hasEagerLoading) {
    securityStrengths.push({
      area: 'Database Query Efficiency (Eager Loading)',
      detail: 'Terdeteksi penggunaan eager loading (`with(...)`) untuk meminimalkan risiko query N+1.',
      status: 'BAIK',
    });
  }

  return {
    findings,
    summary: {
      sourceType,
      sourceRef,
      detectedStack,
      totalFiles,
      totalLines,
      languages,
      routesCount: routeRes.routes.length,
      routes: routeRes.routes,
    },
    databaseAudit: dbRes.databaseAudit,
    securityStrengths,
    codeFeatures,
    allRelativeFiles,
  };
}
