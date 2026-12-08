import crypto from 'node:crypto';
import type {
  AuditCategory,
  Finding,
  Priority,
  Severity,
  VerificationStatus,
} from '../../../shared/types.js';

export function severityToPriority(severity: Severity): Priority {
  switch (severity) {
    case 'critical':
      return 'P0';
    case 'high':
      return 'P1';
    case 'medium':
      return 'P2';
    default:
      return 'P3';
  }
}

export function createFinding(input: {
  category: AuditCategory;
  severity: Severity;
  verificationStatus?: VerificationStatus;
  title: string;
  description: string;
  location?: string;
  affectedRole?: string;
  reproductionSteps?: string[];
  rootCause?: string;
  expected?: string;
  actual?: string;
  impact?: string;
  evidence?: string;
  recommendation: string;
  source?: Finding['source'];
}): Finding {
  return {
    id: `fnd_${crypto.randomBytes(4).toString('hex')}`,
    category: input.category,
    severity: input.severity,
    verificationStatus: input.verificationStatus ?? 'confirmed',
    priority: severityToPriority(input.severity),
    title: input.title,
    description: input.description,
    location: input.location,
    affectedRole: input.affectedRole,
    reproductionSteps: input.reproductionSteps,
    rootCause: input.rootCause,
    expected: input.expected,
    actual: input.actual,
    impact: input.impact,
    evidence: input.evidence,
    recommendation: input.recommendation,
    source: input.source,
  };
}

export function deduplicateFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const unique: Finding[] = [];
  for (const f of findings) {
    const key = `${f.category}|${f.severity}|${f.title.toLowerCase()}|${(f.location ?? '').toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(f);
    }
  }
  return unique;
}

export function assignStructuredFindingIds(findings: Finding[]): Finding[] {
  const counters: Record<string, number> = {};
  return findings.map((f) => {
    const prefix =
      f.category === 'security'
        ? 'SEC'
        : f.category === 'database'
          ? 'DB'
          : f.category === 'performance'
            ? 'PERF'
            : f.category === 'uiDesign' || f.category === 'ux' || f.category === 'responsive'
              ? 'UX'
              : 'BUG';
    counters[prefix] = (counters[prefix] || 0) + 1;
    return {
      ...f,
      id: `${prefix}-${String(counters[prefix]).padStart(2, '0')}`,
    };
  });
}
