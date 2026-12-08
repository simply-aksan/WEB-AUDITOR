export type AuditCategory =
  | 'functional'
  | 'features'
  | 'uiDesign'
  | 'ux'
  | 'security'
  | 'codeQuality'
  | 'responsive'
  | 'performance'
  | 'database'
  | 'businessLogic';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type Priority = 'P0' | 'P1' | 'P2' | 'P3';

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export type VerificationStatus = 'confirmed' | 'potential';

export type ReadinessStatus =
  | 'PRODUCTION-READY'
  | 'NEEDS POLISH'
  | 'NOT READY FOR PRODUCTION';

export type FeatureStatus =
  | 'WORKING'
  | 'PARTIAL'
  | 'BROKEN'
  | 'PLACEHOLDER'
  | 'NOT_VERIFIED';

export type TestCaseStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_TESTED';

export interface RoleAccount {
  roleName: string;
  isPrivileged?: boolean;
  loginUrl?: string;
  username?: string;
  password?: string;
  cookies?: string;
  authHeader?: string;
  allowedPaths?: string[];
  forbiddenPaths?: string[];
}

export interface AuthConfig {
  mode: 'none' | 'form' | 'cookie' | 'header';
  loginUrl?: string;
  username?: string;
  password?: string;
  usernameSelector?: string;
  passwordSelector?: string;
  submitSelector?: string;
  cookies?: string;
  authHeader?: string;
  protectedPaths?: string[];
  adminPaths?: string[];
  roles?: RoleAccount[];
}

export interface ScoringRubric {
  id: string;
  name: string;
  description: string;
  weights: Record<AuditCategory, number>;
}

export const ALL_AUDIT_CATEGORIES: AuditCategory[] = [
  'functional',
  'features',
  'uiDesign',
  'ux',
  'security',
  'codeQuality',
  'responsive',
  'performance',
  'database',
  'businessLogic',
];

export const CATEGORY_LABELS: Record<AuditCategory, string> = {
  functional: 'Functional Testing',
  features: 'Kelengkapan Fitur',
  uiDesign: 'UI Design',
  ux: 'UX & Usability',
  security: 'Security & Access Control',
  codeQuality: 'Code Quality',
  responsive: 'Responsive Design',
  performance: 'Performance & SEO',
  database: 'Database & Integrity',
  businessLogic: 'Business Logic & Flow',
};

export const SCORING_RUBRICS: ScoringRubric[] = [
  {
    id: 'trpl-deep',
    name: 'TRPL Finpro Deep Audit (10 Dimensi)',
    description:
      'Standar ketat 10 dimensi ala mentor QA: Functional 25%, Fitur 15%, UI 10%, UX 10%, Security 10%, Code 10%, Responsive 5%, Perf 5%, DB 5%, Business Logic 5%.',
    weights: {
      functional: 25,
      features: 15,
      uiDesign: 10,
      ux: 10,
      security: 10,
      codeQuality: 10,
      responsive: 5,
      performance: 5,
      database: 5,
      businessLogic: 5,
    },
  },
  {
    id: 'standard',
    name: 'Standard Web QA (Seimbang)',
    description: 'Distribusi bobot seimbang untuk audit kualitas aplikasi web modern end-to-end.',
    weights: {
      functional: 20,
      features: 10,
      uiDesign: 10,
      ux: 10,
      security: 15,
      codeQuality: 10,
      responsive: 5,
      performance: 10,
      database: 5,
      businessLogic: 5,
    },
  },
  {
    id: 'security',
    name: 'Security & Production Readiness',
    description: 'Menekankan keamanan aplikasi, kerentanan kode/CVE, integritas database, dan stabilitas.',
    weights: {
      security: 30,
      functional: 20,
      codeQuality: 15,
      database: 10,
      businessLogic: 10,
      performance: 5,
      features: 5,
      uiDesign: 2,
      ux: 2,
      responsive: 1,
    },
  },
  {
    id: 'ux',
    name: 'UI/UX & Frontend Craft',
    description: 'Fokus tinggi pada kualitas desain UI, aksesibilitas UX, responsivitas, dan performa.',
    weights: {
      uiDesign: 25,
      ux: 25,
      responsive: 15,
      performance: 15,
      functional: 10,
      features: 5,
      codeQuality: 3,
      security: 2,
      database: 0,
      businessLogic: 0,
    },
  },
];

export interface AuditModulesConfig {
  functional: boolean;
  uiux: boolean;
  accessibility: boolean;
  performance: boolean;
  security: boolean;
  codeQuality: boolean;
  runTestSuite: boolean;
  databaseAudit: boolean;
}

export interface AuditRequestConfig {
  projectId: string;
  targetUrl?: string;
  repoPath?: string;
  maxPages: number;
  modules: AuditModulesConfig;
  auth: AuthConfig;
  rubricId: string;
  customWeights?: Record<AuditCategory, number>;
  useAi: boolean;
}

export interface Finding {
  id: string;
  category: AuditCategory;
  severity: Severity;
  verificationStatus: VerificationStatus;
  priority: Priority;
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
  source?: 'static' | 'runtime' | 'test-suite' | 'rbac' | 'database' | 'ai';
}

export interface ScreenshotArtifact {
  viewport: 'desktop-xl' | 'laptop' | 'tablet' | 'mobile' | 'mobile-sm' | 'desktop';
  label?: string;
  width: number;
  height: number;
  url: string;
  filename: string;
  overflowPx: number;
}

export interface ResponsiveViewportResult {
  viewport: 'desktop-xl' | 'laptop' | 'tablet' | 'mobile' | 'mobile-sm';
  label: string;
  deviceTarget: string;
  width: number;
  height: number;
  overflowPx: number;
  status: 'SEMPURNA' | 'BAIK' | 'CATATAN' | 'BERMASALAH';
  notes: string;
  screenshotFilename?: string;
}

export interface CrawledPageInfo {
  url: string;
  title: string;
  status: number;
  loadTimeMs: number;
  formsCount: number;
  linksCount: number;
  buttonsCount: number;
  headingsCount: number;
  consoleErrors: number;
  failedRequests: number;
}

export interface FeatureItem {
  id: string;
  module: string;
  name: string;
  description: string;
  role: string;
  status: FeatureStatus;
  notes?: string;
}

export interface FeatureInventory {
  pages: CrawledPageInfo[];
  detectedFeatures: string[];
  items: FeatureItem[];
  authStatus: 'not_configured' | 'authenticated' | 'failed';
  authNote?: string;
}

export interface TestCaseResult {
  id: string;
  group: 'auth' | 'rbac' | 'functional' | 'validation' | 'responsive' | 'test-suite' | 'security';
  name: string;
  steps: string;
  expected: string;
  actual: string;
  status: TestCaseStatus;
}

export interface TestSuiteSummary {
  detected: boolean;
  runner?: string;
  executed: boolean;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  assertions?: number;
  durationMs?: number;
  failedTests: { name: string; message: string }[];
  blockedReason?: string;
}

export interface PerformanceMetrics {
  ttfbMs?: number;
  fcpMs?: number;
  lcpMs?: number;
  cls?: number;
  domContentLoadedMs?: number;
  loadEventMs?: number;
  totalRequests: number;
  totalTransferKb: number;
  largeAssetsCount: number;
}

export interface RouteItem {
  method: string;
  path: string;
  handler: string;
  middleware: string[];
  file: string;
  line: number;
  authProtected: boolean;
}

export interface DatabaseTableInfo {
  name: string;
  sourceFile: string;
  columnsCount: number;
  hasSoftDeletes: boolean;
  foreignKeysCount: number;
  indexesCount: number;
  hasTimestamps: boolean;
}

export interface DatabaseAuditSummary {
  engine: string;
  tables: DatabaseTableInfo[];
  softDeleteRisks: {
    model: string;
    relation: string;
    targetModel: string;
    file: string;
    line: number;
  }[];
  missingIndexWarnings: string[];
}

export interface SecurityStrength {
  area: string;
  detail: string;
  status: 'KUAT' | 'BAIK';
}

export interface CveAuditSummary {
  tool: 'npm' | 'composer';
  critical: number;
  high: number;
  moderate: number;
  low: number;
  advisories: string[];
}

export interface CodeAuditSummary {
  sourceType: 'local' | 'github';
  sourceRef: string;
  detectedStack: string[];
  totalFiles: number;
  totalLines: number;
  languages: Record<string, number>;
  routesCount?: number;
  routes?: RouteItem[];
  npmAuditSummary?: {
    critical: number;
    high: number;
    moderate: number;
    low: number;
  };
  cveAudits?: CveAuditSummary[];
}

export interface CategoryScore {
  category: AuditCategory;
  label: string;
  score: number;
  weightedScore: number;
  grade: Grade;
  weight: number;
  enabled: boolean;
  status: 'SCORED' | 'N/A';
  rationale: string;
  counts: Record<Severity, number>;
}

export interface RoadmapItem {
  priority: Priority;
  title: string;
  category: AuditCategory;
  impact: string;
  action: string;
  relatedCount: number;
}

export interface MissingFeatureItem {
  tier: 'WAJIB' | 'REKOMENDASI' | 'OPSIONAL';
  title: string;
  reason: string;
}

export interface ConclusionQA {
  question: string;
  verdict: string;
  detail: string;
}

export interface AiSynthesis {
  provider: string;
  model: string;
  inspectedFiles?: string[];
  executiveSummary: string;
  uxCritique: string[];
  missingFeatures: string[];
  missingFeaturesTiered?: MissingFeatureItem[];
  businessLogicNotes?: string[];
  roadmapNarrative: string;
  conclusion: string;
  conclusionQA?: ConclusionQA[];
}

export type AuditStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface AuditRunSummary {
  id: string;
  projectId: string;
  status: AuditStatus;
  targetUrl?: string;
  repoPath?: string;
  rubricId: string;
  rubricName: string;
  overallScore: number;
  overallGrade: Grade;
  readinessStatus: ReadinessStatus;
  findingsCount: Record<Severity, number>;
  confirmedBugsCount: number;
  potentialBugsCount: number;
  durationMs: number;
  createdAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface AuditRunDetail extends AuditRunSummary {
  config: AuditRequestConfig;
  rawWeightedScore?: number;
  scoredWeightTotal?: number;
  categoryScores: CategoryScore[];
  findings: Finding[];
  screenshots: ScreenshotArtifact[];
  responsiveMatrix: ResponsiveViewportResult[];
  featureInventory?: FeatureInventory;
  testCases: TestCaseResult[];
  testSuiteSummary?: TestSuiteSummary;
  performanceMetrics?: PerformanceMetrics;
  codeSummary?: CodeAuditSummary;
  databaseAudit?: DatabaseAuditSummary;
  securityStrengths: SecurityStrength[];
  missingFeatures: MissingFeatureItem[];
  auditLimitations: string[];
  conclusionQA: ConclusionQA[];
  executiveSummary: string;
  roadmap: RoadmapItem[];
  aiSynthesis?: AiSynthesis;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  color: string;
  targetUrl: string;
  repoPath: string;
  createdAt: string;
  updatedAt: string;
  runsCount: number;
  latestRun?: AuditRunSummary;
}

export interface AuditProgressEvent {
  type: 'step' | 'log' | 'complete' | 'error';
  runId: string;
  timestamp: string;
  step?: string;
  label?: string;
  percent?: number;
  message?: string;
  status?: AuditStatus;
}

export interface AppSettings {
  aiProvider: 'none' | 'gemini' | 'openai';
  aiApiKey: string;
  aiApiKeyConfigured?: boolean;
  aiModel: string;
  aiBaseUrl: string;
  defaultRubricId: string;
  defaultMaxPages: number;
}
