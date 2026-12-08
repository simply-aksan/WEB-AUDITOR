import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { DATA_DIR } from '../db/database.js';

export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const uploadsRouter = Router();

interface UploadedFilePayload {
  relPath: string;
  content: string;
}

function quickDetectStack(dir: string): string[] {
  const stack: string[] = [];
  const pkgPath = path.join(dir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    stack.push('Node.js');
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps.next) stack.push('Next.js');
      if (deps.react) stack.push('React');
      if (deps.vue) stack.push('Vue');
      if (deps.vite) stack.push('Vite');
      if (deps.express) stack.push('Express');
      if (deps.typescript) stack.push('TypeScript');
      if (deps.tailwindcss || deps['@tailwindcss/vite']) stack.push('Tailwind CSS');
      if (deps.prisma || deps['@prisma/client']) stack.push('Prisma');
    } catch {
      // ignore
    }
  }
  const compPath = path.join(dir, 'composer.json');
  if (fs.existsSync(compPath)) {
    stack.push('PHP');
    try {
      const comp = JSON.parse(fs.readFileSync(compPath, 'utf-8')) as {
        require?: Record<string, string>;
      };
      if (comp.require?.['laravel/framework']) stack.push('Laravel');
      if (comp.require?.['livewire/livewire']) stack.push('Livewire');
    } catch {
      // ignore
    }
  }
  if (fs.existsSync(path.join(dir, 'requirements.txt')) || fs.existsSync(path.join(dir, 'pyproject.toml'))) {
    stack.push('Python');
  }
  if (fs.existsSync(path.join(dir, 'go.mod'))) stack.push('Go');
  return stack;
}

function pruneOldUploads(): void {
  try {
    const now = Date.now();
    const maxAgeMs = 24 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(UPLOADS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(UPLOADS_DIR, entry.name);
      const stat = fs.statSync(full);
      if (now - stat.mtimeMs > maxAgeMs) {
        fs.rmSync(full, { recursive: true, force: true });
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

uploadsRouter.post('/project-folder', (req, res) => {
  const { folderName, files } = (req.body ?? {}) as {
    folderName?: string;
    files?: UploadedFilePayload[];
  };

  if (!Array.isArray(files) || files.length === 0) {
    res.status(400).json({ error: 'Tidak ada file proyek yang dapat diproses dari folder tersebut.' });
    return;
  }

  if (files.length > 2000) {
    res.status(400).json({ error: 'Maksimal 2.000 file source code per upload drag & drop.' });
    return;
  }

  pruneOldUploads();

  const uploadId = `upl_${crypto.randomBytes(6).toString('base64url')}`;
  const safeFolder =
    path
      .basename((folderName || 'project').replace(/[^a-zA-Z0-9_-]/g, '_'))
      .replace(/^_+$/, '')
      .slice(0, 60) || 'project';

  const uploadRoot = path.resolve(UPLOADS_DIR, uploadId);
  const targetRoot = path.resolve(uploadRoot, safeFolder);
  if (!targetRoot.startsWith(uploadRoot + path.sep)) {
    res.status(400).json({ error: 'Nama folder tidak valid.' });
    return;
  }
  fs.mkdirSync(targetRoot, { recursive: true });

  let savedCount = 0;
  let totalBytes = 0;
  const sampleFiles: string[] = [];

  for (const file of files) {
    if (!file || typeof file.relPath !== 'string' || typeof file.content !== 'string') continue;
    const normalized = file.relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('..') || path.isAbsolute(normalized)) continue;

    const destPath = path.resolve(targetRoot, normalized);
    if (!destPath.startsWith(path.resolve(targetRoot) + path.sep)) continue;

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, file.content, 'utf-8');
    savedCount++;
    totalBytes += Buffer.byteLength(file.content, 'utf-8');
    if (sampleFiles.length < 8) sampleFiles.push(normalized);
  }

  if (savedCount === 0) {
    fs.rmSync(path.join(UPLOADS_DIR, uploadId), { recursive: true, force: true });
    res.status(400).json({ error: 'Tidak ada file kode valid yang tersimpan.' });
    return;
  }

  const detectedStack = quickDetectStack(targetRoot);

  res.status(201).json({
    uploadId,
    localPath: targetRoot,
    folderName: safeFolder,
    filesCount: savedCount,
    totalSizeKb: Math.max(1, Math.round(totalBytes / 1024)),
    detectedStack,
    sampleFiles,
  });
});

uploadsRouter.post('/pick-local-folder', (_req, res) => {
  if (process.platform !== 'win32') {
    res.status(501).json({
      error: 'Native folder picker otomatis saat ini mendukung Windows. Gunakan Drag & Drop folder di atas.',
    });
    return;
  }

  const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'CenterScreen'
$owner.Opacity = 0
$owner.ShowInTaskbar = $false
$owner.Show()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Pilih Folder Proyek untuk Diaudit oleh Web Auditor'
$dialog.ShowNewFolderButton = $false
$result = $dialog.ShowDialog($owner)
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.SelectedPath
}
`;

  execFile(
    'powershell.exe',
    ['-NoProfile', '-STA', '-Command', psScript],
    { timeout: 120000, encoding: 'utf-8' },
    (err, stdout) => {
      if (err) {
        res.status(500).json({ error: 'Gagal membuka dialog folder Windows.' });
        return;
      }
      const picked = (stdout || '').trim();
      if (!picked) {
        res.json({ cancelled: true });
        return;
      }
      const folderName = path.basename(picked);
      const detectedStack = quickDetectStack(picked);
      res.json({
        cancelled: false,
        path: picked,
        folderName,
        detectedStack,
      });
    },
  );
});
