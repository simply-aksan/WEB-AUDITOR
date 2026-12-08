import {
  ArrowRight,
  CheckCircle,
  CircleNotch,
  TerminalWindow,
  XCircle,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AuditProgressEvent } from '../../../shared/types';
import { api } from '../lib/api';

const PIPELINE_STEPS = [
  { key: 'init', label: 'Init Engine' },
  { key: 'code', label: 'Code & DB' },
  { key: 'testsuite', label: 'Test & CVE' },
  { key: 'auth', label: 'Auth Sesi' },
  { key: 'crawl', label: 'Crawl & Links' },
  { key: 'rbac', label: 'Multi-Role RBAC' },
  { key: 'responsive', label: '5-Viewport' },
  { key: 'a11y', label: 'WCAG Multi-Page' },
  { key: 'perf', label: 'Perf & SEO' },
  { key: 'security', label: 'Security Probes' },
  { key: 'ai-code', label: 'AI Code Review' },
  { key: 'scoring', label: 'Skoring 10D' },
];

export function AuditLivePage() {
  const { runId } = useParams<{ runId: string }>();
  const navigate = useNavigate();

  const [percent, setPercent] = useState(5);
  const [currentLabel, setCurrentLabel] = useState('Menghubungkan ke stream Deep Audit...');
  const [activeStep, setActiveStep] = useState('init');
  const [completedSteps, setCompletedSteps] = useState<string[]>([]);
  const [logs, setLogs] = useState<{ ts: string; msg: string }[]>([]);
  const [status, setStatus] = useState<'running' | 'completed' | 'failed'>('running');
  const [finalMessage, setFinalMessage] = useState('');
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  useEffect(() => {
    if (!runId) return;
    const unsub = api.subscribeAuditStream(
      runId,
      (evt: AuditProgressEvent) => {
        if (evt.type === 'step') {
          if (evt.percent !== undefined) setPercent(evt.percent);
          if (evt.label) setCurrentLabel(evt.label);
          if (evt.step) {
            setActiveStep((prev) => {
              if (prev && prev !== evt.step) {
                setCompletedSteps((list) => (list.includes(prev) ? list : [...list, prev]));
              }
              return evt.step!;
            });
          }
          if (evt.label) {
            setLogs((prev) => [...prev, { ts: evt.timestamp, msg: `[STEP] ${evt.label}` }]);
          }
        } else if (evt.type === 'log' && evt.message) {
          setLogs((prev) => [...prev, { ts: evt.timestamp, msg: evt.message! }]);
        } else if (evt.type === 'complete') {
          setPercent(100);
          setStatus('completed');
          setCurrentLabel('Deep Audit selesai');
          setFinalMessage(evt.message || 'Audit berhasil diselesaikan.');
          setLogs((prev) => [...prev, { ts: evt.timestamp, msg: `[DONE] ${evt.message || 'Selesai'}` }]);
        } else if (evt.type === 'error') {
          setStatus('failed');
          setCurrentLabel('Audit gagal');
          setFinalMessage(evt.message || 'Terjadi kesalahan saat menjalankan audit.');
          setLogs((prev) => [...prev, { ts: evt.timestamp, msg: `[ERROR] ${evt.message || 'Error'}` }]);
        }
      },
      () => {
        api
          .getAudit(runId)
          .then(({ run }) => {
            if (run.status === 'completed') {
              setStatus('completed');
              setPercent(100);
              setFinalMessage('Deep Audit selesai.');
            } else if (run.status === 'failed') {
              setStatus('failed');
              setFinalMessage(run.errorMessage || 'Audit gagal.');
            }
          })
          .catch(() => undefined);
      },
    );

    return unsub;
  }, [runId]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="surface-card p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {status === 'running' && (
              <CircleNotch size={24} className="animate-spin text-[#141413]" />
            )}
            {status === 'completed' && (
              <CheckCircle size={24} weight="duotone" className="text-[#245A30]" />
            )}
            {status === 'failed' && (
              <XCircle size={24} weight="duotone" className="text-[#9B2C2C]" />
            )}
            <div>
              <h1 className="text-[17px] font-semibold tracking-[-0.015em] text-[#141413]">
                {currentLabel}
              </h1>
              <p className="font-mono text-[11px] text-[#6B6A66]">Run ID: {runId}</p>
            </div>
          </div>
          <div className="font-mono text-[22px] font-semibold tabular-nums text-[#141413]">
            {percent}%
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE6]">
          <div
            className={`h-full rounded-full transition-[width] duration-300 ease-out ${
              status === 'failed'
                ? 'bg-[#C53030]'
                : status === 'completed'
                  ? 'bg-[#2E7D3F]'
                  : 'bg-[#141413]'
            }`}
            style={{ width: `${percent}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PIPELINE_STEPS.map((st) => {
            const done = status === 'completed' || completedSteps.includes(st.key);
            const active = status === 'running' && activeStep === st.key;
            return (
              <div
                key={st.key}
                className={`rounded-md border px-2.5 py-2 font-mono text-[11px] font-medium transition-colors duration-150 ${
                  done
                    ? 'border-[#CEE3D1] bg-[#EDF5EE] text-[#245A30]'
                    : active
                      ? 'border-[#141413] bg-[#141413] text-[#F7F6F3]'
                      : 'border-[#E8E6E1] bg-[#FBFBFA] text-[#9A9893]'
                }`}
              >
                {st.label}
              </div>
            );
          })}
        </div>

        {finalMessage && (
          <div
            className={`flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between ${
              status === 'completed'
                ? 'border-[#CEE3D1] bg-[#EDF5EE] text-[#245A30]'
                : 'border-[#F3CECE] bg-[#FCECEC] text-[#9B2C2C]'
            }`}
          >
            <span className="text-[13px] font-medium">{finalMessage}</span>
            {status === 'completed' ? (
              <button
                onClick={() => navigate(`/audits/${runId}`)}
                className="pressable inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#141413] px-4 py-2 text-[12px] font-medium text-[#F7F6F3] hover:bg-[#2C2B29]"
              >
                Buka Laporan Lengkap
                <ArrowRight size={14} />
              </button>
            ) : (
              <Link
                to="/audit/new"
                className="pressable inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#9B2C2C] px-4 py-2 text-[12px] font-medium text-white"
              >
                Coba Ulang
              </Link>
            )}
          </div>
        )}
      </section>

      {/* Faux-OS Minimalist Terminal Chrome */}
      <section className="overflow-hidden rounded-xl border border-[#2C2B29] bg-[#141413] text-[#E8E6E1]">
        <div className="flex items-center justify-between border-b border-[#2C2B29] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#3A3936]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#3A3936]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#3A3936]" />
            <span className="ml-2 inline-flex items-center gap-1.5 font-mono text-[11px] text-[#9A9893]">
              <TerminalWindow size={13} />
              engine-stream.log
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#6B6A66]">
            {logs.length} events
          </span>
        </div>
        <div className="h-72 overflow-y-auto p-4 font-mono text-[12px] leading-relaxed space-y-1.5">
          {logs.length === 0 ? (
            <div className="text-[#6B6A66]">Menunggu aktivitas engine...</div>
          ) : (
            logs.map((entry, idx) => (
              <div key={idx} className="flex gap-3">
                <span className="shrink-0 text-[#6B6A66]">
                  {new Date(entry.ts).toLocaleTimeString('id-ID')}
                </span>
                <span className="break-all text-[#E8E6E1]">{entry.msg}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </section>
    </div>
  );
}
