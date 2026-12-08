import type { Grade, ReadinessStatus, Severity } from '../../../shared/types';

export function scoreColorClasses(score: number): {
  text: string;
  bg: string;
  bar: string;
  border: string;
} {
  if (score >= 85) {
    return {
      text: 'text-[#245A30]',
      bg: 'bg-[#EDF5EE]',
      bar: 'bg-[#2E7D3F]',
      border: 'border-[#CEE3D1]',
    };
  }
  if (score >= 70) {
    return {
      text: 'text-[#8A5A00]',
      bg: 'bg-[#FCF4DF]',
      bar: 'bg-[#C4820A]',
      border: 'border-[#EFE0B6]',
    };
  }
  return {
    text: 'text-[#9B2C2C]',
    bg: 'bg-[#FCECEC]',
    bar: 'bg-[#C53030]',
    border: 'border-[#F3CECE]',
  };
}

export function ScorePill({ score, grade }: { score: number; grade: Grade }) {
  const c = scoreColorClasses(score);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${c.bg} ${c.text} ${c.border}`}
    >
      <span>{score}</span>
      <span className="opacity-40">/</span>
      <span>{grade}</span>
    </span>
  );
}

export function ReadinessBadge({
  status,
  darkSurface = false,
}: {
  status?: ReadinessStatus;
  darkSurface?: boolean;
}) {
  const resolved = status || 'NOT READY FOR PRODUCTION';
  let cls = '';
  if (darkSurface) {
    cls =
      resolved === 'PRODUCTION-READY'
        ? 'bg-[#245A30]/40 text-[#B8E6C1] border-[#4A8F58]/50'
        : resolved === 'NEEDS POLISH'
          ? 'bg-[#8A5A00]/40 text-[#F7DC94] border-[#C4820A]/50'
          : 'bg-[#9B2C2C]/45 text-[#F9C6C6] border-[#C53030]/50';
  } else {
    cls =
      resolved === 'PRODUCTION-READY'
        ? 'bg-[#EDF5EE] text-[#245A30] border-[#CEE3D1]'
        : resolved === 'NEEDS POLISH'
          ? 'bg-[#FCF4DF] text-[#8A5A00] border-[#EFE0B6]'
          : 'bg-[#FCECEC] text-[#9B2C2C] border-[#F3CECE]';
  }

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.06em] uppercase ${cls}`}
    >
      {resolved}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PASS: 'bg-[#EDF5EE] text-[#245A30] border-[#CEE3D1]',
    WORKING: 'bg-[#EDF5EE] text-[#245A30] border-[#CEE3D1]',
    SEMPURNA: 'bg-[#EDF5EE] text-[#245A30] border-[#CEE3D1]',
    KUAT: 'bg-[#EDF5EE] text-[#245A30] border-[#CEE3D1]',
    BAIK: 'bg-[#EBF3FB] text-[#1D5B8A] border-[#CAE0F3]',
    PARTIAL: 'bg-[#FCF4DF] text-[#8A5A00] border-[#EFE0B6]',
    PLACEHOLDER: 'bg-[#FCF1E6] text-[#9A4A10] border-[#F2D6BA]',
    CATATAN: 'bg-[#FCF4DF] text-[#8A5A00] border-[#EFE0B6]',
    BLOCKED: 'bg-[#F2F0EB] text-[#6B6A66] border-[#E8E6E1]',
    NOT_TESTED: 'bg-[#F2F0EB] text-[#6B6A66] border-[#E8E6E1]',
    NOT_VERIFIED: 'bg-[#F2F0EB] text-[#6B6A66] border-[#E8E6E1]',
    FAIL: 'bg-[#FCECEC] text-[#9B2C2C] border-[#F3CECE]',
    BROKEN: 'bg-[#FCECEC] text-[#9B2C2C] border-[#F3CECE]',
    BERMASALAH: 'bg-[#FCECEC] text-[#9B2C2C] border-[#F3CECE]',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.04em] ${
        styles[status] || 'bg-[#F2F0EB] text-[#6B6A66] border-[#E8E6E1]'
      }`}
    >
      {status}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    critical: 'bg-[#FCECEC] text-[#9B2C2C] border-[#F3CECE]',
    high: 'bg-[#FCF1E6] text-[#9A4A10] border-[#F2D6BA]',
    medium: 'bg-[#FCF4DF] text-[#8A5A00] border-[#EFE0B6]',
    low: 'bg-[#EBF3FB] text-[#1D5B8A] border-[#CAE0F3]',
    info: 'bg-[#F2F0EB] text-[#6B6A66] border-[#E8E6E1]',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${styles[severity]}`}
    >
      {severity}
    </span>
  );
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
