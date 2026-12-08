import {
  CheckCircle,
  CircleNotch,
  CloudArrowUp,
  FolderOpen,
  GitBranch,
  X,
} from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { api } from '../lib/api';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'vendor',
  'dist',
  'build',
  '.next',
  '.nuxt',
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

const ALLOWED_TEXT_EXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.php',
  '.py',
  '.go',
  '.vue',
  '.svelte',
  '.html',
  '.css',
  '.scss',
  '.json',
  '.sql',
  '.prisma',
  '.md',
  '.yml',
  '.yaml',
  '.xml',
  '.toml',
  '.txt',
  '.env',
  '.example',
  '.gitignore',
  '.htaccess',
]);

const SPECIAL_FILENAMES = new Set([
  'artisan',
  'dockerfile',
  'makefile',
  '.env',
  '.env.example',
  '.gitignore',
  'composer.json',
  'composer.lock',
  'package.json',
  'readme.md',
  'phpunit.xml',
  'phpunit.xml.dist',
]);

function shouldIncludeFile(relPath: string, size: number): boolean {
  if (size > 350 * 1024) return false;
  const parts = relPath.replace(/\\/g, '/').split('/');
  for (let i = 0; i < parts.length - 1; i++) {
    if (IGNORED_DIRS.has(parts[i])) return false;
  }
  const base = parts[parts.length - 1].toLowerCase();
  if (base.endsWith('.min.js') || base.endsWith('.min.css')) return false;
  if (base === 'package-lock.json' && size > 250 * 1024) return false;
  if (SPECIAL_FILENAMES.has(base)) return true;
  if (base.endsWith('.blade.php')) return true;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx === -1) return false;
  return ALLOWED_TEXT_EXT.has(base.slice(dotIdx));
}

interface FsEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: FsEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function readEntryRecursively(
  entry: FsEntryLike,
  prefix: string,
  out: { relPath: string; file: File }[],
  maxFiles = 1200,
): Promise<void> {
  if (out.length >= maxFiles) return;
  if (entry.isFile && entry.file) {
    const f = await new Promise<File | null>((resolve) => {
      entry.file!(
        (file) => resolve(file),
        () => resolve(null),
      );
    });
    if (f) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (shouldIncludeFile(rel, f.size)) {
        out.push({ relPath: rel, file: f });
      }
    }
    return;
  }

  if (entry.isDirectory && entry.createReader) {
    if (IGNORED_DIRS.has(entry.name)) return;
    const reader = entry.createReader();
    const readBatch = (): Promise<FsEntryLike[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });

    let batch = await readBatch();
    while (batch.length > 0 && out.length < maxFiles) {
      for (const child of batch) {
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        await readEntryRecursively(child, nextPrefix, out, maxFiles);
      }
      batch = await readBatch();
    }
  }
}

export interface FolderDropzoneProps {
  value: string;
  onChange: (repoPath: string) => void;
  onProjectNameHint?: (folderName: string) => void;
}

export function FolderDropzone({ value, onChange, onProjectNameHint }: FolderDropzoneProps) {
  const [mode, setMode] = useState<'drop' | 'manual'>('drop');
  const [isDragging, setIsDragging] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [error, setError] = useState('');
  const [attachedMeta, setAttachedMeta] = useState<{
    kind: 'uploaded' | 'native';
    folderName: string;
    filesCount?: number;
    totalSizeKb?: number;
    detectedStack: string[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadFileEntries = async (
    folderName: string,
    entries: { relPath: string; file: File }[],
  ) => {
    if (entries.length === 0) {
      setError('Tidak ditemukan file source code/konfigurasi yang valid dalam folder tersebut.');
      return;
    }

    setBusyText(`Membaca ${entries.length} file kode dari "${folderName}"...`);
    setError('');

    try {
      const filesPayload: { relPath: string; content: string }[] = [];
      let totalBytes = 0;
      const MAX_TOTAL_BYTES = 24 * 1024 * 1024;

      for (const item of entries) {
        if (totalBytes + item.file.size > MAX_TOTAL_BYTES) break;
        const text = await item.file.text();
        // Strip root folder name prefix if consistent
        const cleanRel = item.relPath.startsWith(`${folderName}/`)
          ? item.relPath.slice(folderName.length + 1)
          : item.relPath;
        filesPayload.push({ relPath: cleanRel || item.file.name, content: text });
        totalBytes += item.file.size;
      }

      setBusyText(`Mengunggah ${filesPayload.length} file ke workspace auditor lokal...`);
      const res = await api.uploadProjectFolder({ folderName, files: filesPayload });

      onChange(res.localPath);
      onProjectNameHint?.(res.folderName);
      setAttachedMeta({
        kind: 'uploaded',
        folderName: res.folderName,
        filesCount: res.filesCount,
        totalSizeKb: res.totalSizeKb,
        detectedStack: res.detectedStack,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses folder drag & drop.');
    } finally {
      setBusyText('');
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setError('');

    const items = Array.from(e.dataTransfer.items || []);
    if (items.length === 0) return;

    setBusyText('Memindai isi folder yang dijatuhkan...');
    try {
      const collected: { relPath: string; file: File }[] = [];
      let rootFolderName = 'project';

      for (const item of items) {
        const entry = (item as unknown as { webkitGetAsEntry?: () => FsEntryLike | null })
          .webkitGetAsEntry?.();
        if (entry) {
          if (entry.isDirectory) rootFolderName = entry.name;
          await readEntryRecursively(entry, '', collected, 1200);
        } else {
          const f = item.getAsFile();
          if (f && shouldIncludeFile(f.name, f.size)) {
            collected.push({ relPath: f.name, file: f });
          }
        }
      }

      await uploadFileEntries(rootFolderName, collected);
    } catch (err) {
      setBusyText('');
      setError(err instanceof Error ? err.message : 'Gagal membaca folder dari drag & drop.');
    }
  };

  const handleDirectoryInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    const firstRel = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const folderName = firstRel.split('/')[0] || 'project';

    const collected = fileList
      .map((f) => ({
        relPath: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
        file: f,
      }))
      .filter((x) => shouldIncludeFile(x.relPath, x.file.size))
      .slice(0, 1200);

    await uploadFileEntries(folderName, collected);
    e.target.value = '';
  };

  const handleNativeFolderPick = async () => {
    setError('');
    setBusyText('Membuka dialog Windows Explorer... (pilih folder proyekmu)');
    try {
      const res = await api.pickLocalFolder();
      if (!res.cancelled && res.path) {
        onChange(res.path);
        if (res.folderName) onProjectNameHint?.(res.folderName);
        setAttachedMeta({
          kind: 'native',
          folderName: res.folderName || 'project',
          detectedStack: res.detectedStack || [],
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka Windows Folder Picker.');
    } finally {
      setBusyText('');
    }
  };

  const clearSelection = () => {
    onChange('');
    setAttachedMeta(null);
    setError('');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[#141413]">
          Source Code Proyek (Drag &amp; Drop / Explorer / GitHub)
        </span>
        <div className="inline-flex rounded-md border border-[#E8E6E1] bg-[#F7F6F3] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode('drop')}
            className={`pressable rounded px-2.5 py-1 font-medium ${
              mode === 'drop' ? 'bg-white text-[#141413]' : 'text-[#6B6A66] hover:text-[#141413]'
            }`}
          >
            Drag &amp; Drop Folder
          </button>
          <button
            type="button"
            onClick={() => setMode('manual')}
            className={`pressable rounded px-2.5 py-1 font-medium ${
              mode === 'manual' ? 'bg-white text-[#141413]' : 'text-[#6B6A66] hover:text-[#141413]'
            }`}
          >
            GitHub URL / Path
          </button>
        </div>
      </div>

      {mode === 'drop' ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={(e) => void handleDrop(e)}
          className={`relative rounded-xl border-2 border-dashed p-6 transition-[border-color,background-color,transform] duration-150 ${
            isDragging
              ? 'border-[#141413] bg-[#EFECE6] scale-[0.995]'
              : value
                ? 'border-[#CEE3D1] bg-[#F7FAF7]'
                : 'border-[#D8D5CE] bg-[#FBFBFA] hover:border-[#B8B4AA]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            webkitdirectory=""
            className="hidden"
            onChange={(e) => void handleDirectoryInput(e)}
          />

          {busyText ? (
            <div className="flex flex-col items-center justify-center py-4 text-center">
              <CircleNotch size={26} className="animate-spin text-[#141413]" />
              <div className="mt-2.5 text-[13px] font-medium text-[#141413]">{busyText}</div>
              <div className="mt-1 text-[11px] text-[#6B6A66]">
                Otomatis melewati node_modules, vendor, .git, dan build artifacts.
              </div>
            </div>
          ) : value ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#CEE3D1] bg-[#EDF5EE] text-[#245A30]">
                  <CheckCircle size={20} weight="duotone" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold text-[#141413]">
                      {attachedMeta?.folderName || 'Folder Proyek Terhubung'}
                    </span>
                    <span className="rounded-full border border-[#CEE3D1] bg-[#EDF5EE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#245A30]">
                      {attachedMeta?.kind === 'native'
                        ? 'DIRECT LOCAL LINK'
                        : attachedMeta?.filesCount
                          ? `${attachedMeta.filesCount} FILE · ${attachedMeta.totalSizeKb} KB`
                          : 'TERHUBUNG'}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-[#6B6A66]" title={value}>
                    {value}
                  </div>
                  {attachedMeta?.detectedStack && attachedMeta.detectedStack.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {attachedMeta.detectedStack.map((s) => (
                        <span
                          key={s}
                          className="rounded border border-[#E8E6E1] bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-[#141413]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleNativeFolderPick()}
                  className="pressable rounded-md border border-[#E8E6E1] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#141413] hover:bg-[#F7F6F3]"
                >
                  Ganti Folder
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="pressable rounded-md border border-[#E8E6E1] bg-white p-1.5 text-[#6B6A66] hover:border-[#F3CECE] hover:bg-[#FCECEC] hover:text-[#9B2C2C]"
                  aria-label="Hapus folder"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-2 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E8E6E1] bg-white text-[#141413]">
                <CloudArrowUp size={22} weight="duotone" />
              </div>
              <p className="mt-3 text-[13px] font-semibold text-[#141413]">
                Tarik &amp; lepaskan folder proyekmu ke sini
              </p>
              <p className="mt-1 max-w-md text-[12px] text-[#6B6A66]">
                Otomatis membaca kode sumber, routes, migrations, &amp; konfigurasi tanpa perlu ketik path manual.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleNativeFolderPick()}
                  className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-3.5 py-2 text-[12px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
                >
                  <FolderOpen size={15} weight="duotone" />
                  Pilih Folder Explorer (Rekomendasi)
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#E8E6E1] bg-white px-3.5 py-2 text-[12px] font-medium text-[#141413] hover:bg-[#F2F0EB]"
                >
                  <CloudArrowUp size={15} weight="duotone" />
                  Upload Folder via Browser
                </button>
              </div>
              <p className="mt-2.5 text-[11px] text-[#5C5B57]">
                Tips: Pilih Folder Explorer menghubungkan direktori asli sehingga PHPUnit / Vitest / symlink &amp; CVE audit ikut berjalan penuh.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="relative">
          <GitBranch
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6B6A66]"
          />
          <input
            aria-label="GitHub URL atau path lokal proyek"
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              setAttachedMeta(null);
            }}
            placeholder="https://github.com/username/repo atau C:\Users\...\Project"
            className="w-full rounded-md border border-[#E8E6E1] bg-white py-2.5 pl-9 pr-3 font-mono text-[13px] text-[#141413] outline-none transition-[border-color] duration-150 focus:border-[#141413]"
          />
        </div>
      )}

      {error && (
        <div className="rounded-md border border-[#F3CECE] bg-[#FCECEC] px-3 py-2 text-[12px] text-[#9B2C2C]">
          {error}
        </div>
      )}
    </div>
  );
}
