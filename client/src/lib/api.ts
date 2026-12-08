import type {
  AppSettings,
  AuditProgressEvent,
  AuditRequestConfig,
  AuditRunDetail,
  AuditRunSummary,
  Project,
  ScoringRubric,
} from '../../../shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface UploadedFolderResponse {
  uploadId: string;
  localPath: string;
  folderName: string;
  filesCount: number;
  totalSizeKb: number;
  detectedStack: string[];
  sampleFiles: string[];
}

export interface PickLocalFolderResponse {
  cancelled: boolean;
  path?: string;
  folderName?: string;
  detectedStack?: string[];
}

export const api = {
  listProjects: () => request<Project[]>('/api/projects'),
  createProject: (payload: {
    name: string;
    description?: string;
    color?: string;
    targetUrl?: string;
    repoPath?: string;
  }) => request<Project>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  getProject: (id: string) =>
    request<{ project: Project; runs: AuditRunSummary[] }>(`/api/projects/${id}`),
  updateProject: (id: string, payload: Partial<Project>) =>
    request<Project>(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProject: (id: string) =>
    request<{ deleted: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  startAudit: (config: AuditRequestConfig) =>
    request<{ runId: string; run: AuditRunDetail }>('/api/audits', {
      method: 'POST',
      body: JSON.stringify(config),
    }),
  getAudit: (runId: string) =>
    request<{ run: AuditRunDetail; project: Project | null }>(`/api/audits/${runId}`),
  deleteAudit: (runId: string) =>
    request<{ deleted: boolean }>(`/api/audits/${runId}`, { method: 'DELETE' }),

  uploadProjectFolder: (payload: {
    folderName: string;
    files: { relPath: string; content: string }[];
  }) =>
    request<UploadedFolderResponse>('/api/uploads/project-folder', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  pickLocalFolder: () =>
    request<PickLocalFolderResponse>('/api/uploads/pick-local-folder', {
      method: 'POST',
    }),

  getSettings: () => request<{ settings: AppSettings; rubrics: ScoringRubric[] }>('/api/settings'),
  updateSettings: (payload: Partial<AppSettings> & { clearApiKey?: boolean }) =>
    request<{ settings: AppSettings; rubrics: ScoringRubric[] }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testAiConnection: () =>
    request<{ ok: boolean; provider?: string; model?: string; message: string }>(
      '/api/settings/test-ai',
      { method: 'POST' },
    ),

  screenshotUrl: (runId: string, filename: string) => `/api/audits/${runId}/screenshots/${filename}`,
  exportHtmlUrl: (runId: string, download = false) =>
    `/api/audits/${runId}/export/html${download ? '?download=1' : ''}`,

  subscribeAuditStream: (
    runId: string,
    onEvent: (event: AuditProgressEvent) => void,
    onError?: () => void,
  ): (() => void) => {
    const source = new EventSource(`/api/audits/${runId}/stream`);
    source.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as AuditProgressEvent;
        onEvent(parsed);
        if (parsed.type === 'complete' || parsed.type === 'error') {
          source.close();
        }
      } catch {
        // ignore
      }
    };
    source.onerror = () => {
      source.close();
      onError?.();
    };
    return () => source.close();
  },
};
