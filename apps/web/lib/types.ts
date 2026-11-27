export type Role = "admin" | "teacher" | "student";

export type User = {
  id: string;
  username: string;
  name: string;
  role: Role;
  college: string;
  className: string;
  studentNo: string | null;
  teacherNo: string | null;
};

export const roleLabel: Record<Role, string> = {
  admin: "校园管理员",
  teacher: "教师",
  student: "学生",
};

export type Course = {
  id: string;
  code: string;
  name: string;
  teacherName: string;
  className: string;
  semester: string;
  weekday: number;
  startPeriod: number;
  endPeriod: number;
  location: string;
  credits: number;
};

export type GradeItem = {
  courseName: string;
  courseCode: string;
  credits: number;
  teacherName: string;
  score: number;
  gpa: number;
  term: string;
  studentName: string;
  className: string;
};

export type GradeSummary = {
  scope: Role;
  count: number;
  average: number | null;
  gpa: number | null;
  items: GradeItem[];
};

export type WarningLevel = "high" | "medium" | "low";

export type AcademicWarningRule = {
  code: string;
  label: string;
  detail: string;
  level: WarningLevel;
};

export type AcademicWarningItem = {
  studentId: string;
  studentName: string;
  studentNo: string;
  className: string;
  gpa: number | null;
  average: number | null;
  totalCredits: number;
  earnedCredits: number;
  level: WarningLevel;
  levelLabel: string;
  rules: AcademicWarningRule[];
  suggestions: string[];
  failedCourses: Array<{
    courseName: string;
    courseCode: string;
    score: number;
    credits: number;
    term: string;
    teacherName: string;
  }>;
};

export type AcademicWarningResult = {
  scope: Role;
  summary: { students: number; high: number; medium: number; low: number };
  matched: number;
  items: AcademicWarningItem[];
};

export type LeaveItem = {
  id: string;
  number: string;
  studentName: string;
  studentNo: string;
  className: string;
  courseName: string;
  type: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
  reviewComment: string;
  reviewerName: string;
  createdAt: string;
  updatedAt: string;
};

export type RepairItem = {
  id: string;
  number: string;
  reporterName: string;
  location: string;
  category: string;
  description: string;
  status: string;
  handlerComment: string;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeItem = {
  id: string;
  title: string;
  category: string;
  content: string;
  version: number;
  enabled: boolean;
  updatedAt?: string;
  score?: number;
};

export type NoticeItem = {
  id: string;
  title: string;
  category: string;
  content?: string;
  publisher?: string;
  targetRole?: string;
  publishedAt: string;
  read?: boolean;
  readAt?: string | null;
};

export type MemoryItem = {
  id: string;
  key: string;
  value: string;
  source?: string;
  expiresAt?: string | null;
  updatedAt: string;
};

export type ToolItem = {
  name: string;
  label: string;
  description: string;
  write: boolean;
  enabled: boolean;
};

export type RunStep = {
  id: string;
  phase: string;
  tool: string | null;
  detail: string;
  durationMs: number;
  createdAt: string;
};

export type PendingConfirmCall = {
  id: string;
  name: string;
  label: string;
  write: boolean;
  args: Record<string, unknown>;
};

export type AgentRun = {
  id: string;
  input: string;
  output: string;
  status: string;
  model: string;
  provider?: string;
  routeReason: string;
  tokenUsage: number;
  durationMs: number;
  createdAt: string;
  conversationTitle?: string;
  pendingConfirm?: PendingConfirmCall[] | null;
  steps: RunStep[];
};

export type Conversation = {
  id: string;
  title: string;
  busy: boolean;
  messageCount?: number;
  updatedAt: string;
};

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type ConversationDetail = {
  conversation: Conversation;
  messages: Message[];
  runs: AgentRun[];
};

export type Overview = {
  stats: {
    totalRuns: number;
    completedRuns: number;
    completionRate: number | null;
    avgDurationMs: number | null;
    pendingLeaves: number;
    openTickets: number;
    pendingTasks: number;
    unreadNotices: number;
    todayRuns: number;
  };
  trend: Array<{ date: string; count: number }>;
  notices: NoticeItem[];
  upcomingExams?: Array<{
    id: string;
    courseName: string;
    name: string;
    examDate: string;
    startTime: string;
    room: string;
  }>;
  recentRuns: Array<{
    id: string;
    input: string;
    status: string;
    model: string;
    durationMs: number;
    createdAt: string;
  }>;
};

export type EvalCaseItem = {
  id: string;
  name: string;
  input: string;
  expectedTool: string;
  expectedKeywords: string;
  category: string;
  role: string;
  enabled: boolean;
  createdAt: string;
};

export type EvalRunItem = {
  id: string;
  mode: string;
  status: string;
  total: number;
  passed: number;
  failed: number;
  accuracy: number;
  avgDurationMs: number;
  errorMessage: string;
  triggeredBy: string;
  createdAt: string;
  _count?: { results: number };
};

export type EvalResultItem = {
  id: string;
  evalRunId: string;
  caseId: string | null;
  caseName: string;
  input: string;
  category: string;
  expectedTool: string;
  expectedKeywords: string;
  actualTools: string;
  output: string;
  passed: boolean;
  reason: string;
  durationMs: number;
};

export type EvalRunDetail = EvalRunItem & { results: EvalResultItem[] };

export type EvalOverview = {
  caseTotal: number;
  caseEnabled: number;
  runningRunId: string | null;
  latest: {
    id: string;
    mode: string;
    total: number;
    passed: number;
    failed: number;
    accuracy: number;
    avgDurationMs: number;
    createdAt: string;
  } | null;
};

export type ModelInfo = {
  mode: "deepseek" | "demo";
  model: string;
  provider: string;
  llmProvider?: "deepseek" | "ollama";
  baseHost: string;
  keyConfigured: boolean;
  fallback?: boolean;
  review?: boolean;
  vectorStore?: "local" | "milvus";
  cacheDriver?: string;
  maxRounds: number;
  maxToolCalls: number;
  historyLimit: number;
  toolCount: number;
  totalTools: number;
};

export type SystemStatus = {
  database: {
    provider: string;
    ok: boolean;
    latencyMs: number;
    url: string;
  };
  llm: {
    provider: string;
    model: string;
    baseHost: string;
    baseUrl?: string;
    keyConfigured: boolean;
    fallback: boolean;
    review: boolean;
    retries: number;
    timeoutMs: number;
    reachable: boolean;
    latencyMs: number;
    models: string[];
    error?: string;
    ollamaModel: string;
    deepseekModel: string;
  };
  vector: {
    store: "local" | "milvus";
    collection: string;
    dimension: number;
    reachable: boolean;
    collectionExists: boolean;
    documents: number;
    embedded: number;
    degraded: boolean;
    note: string;
    error?: string;
  };
  cache: {
    driver: string;
    connected: boolean;
    url: string;
    note: string;
  };
  counts: Record<string, number>;
  features: {
    agentMode: string;
    review: boolean;
    rerank: boolean;
    milvus: boolean;
    ollama: boolean;
    redis: boolean;
  };
  metrics: MetricSnapshot;
};

export type MetricSnapshot = {
  uptimeSec: number;
  requests: {
    total: number;
    errors: number;
    routes: Array<{ route: string; count: number; errors: number; avgMs: number }>;
  };
  llm: Record<"deepseek" | "ollama", { calls: number; failures: number; tokens: number }>;
  tools: {
    calls: number;
    failures: number;
    byName: Array<{ name: string; calls: number; failures: number }>;
  };
  cache: { hits: number; misses: number; driver: string };
  runs: { started: number; completed: number; failed: number; cancelled: number };
  memory: { rssMb: number; heapUsedMb: number };
};

export type EvalSummary = {
  generatedAt: string;
  runs: {
    total: number;
    finished: number;
    completed: number;
    failed: number;
    cancelled: number;
    successRate: number | null;
    avgDurationMs: number | null;
    p95DurationMs: number | null;
    avgTokens: number | null;
    avgToolCalls: number | null;
    friendlyFailureRate: number | null;
  };
  rag: {
    queries: number;
    hits: number;
    hitRate: number | null;
    degradedSearches: number;
  };
  tools: {
    evaluated: number;
    passed: number;
    accuracy: number | null;
    checks: Array<{ input: string; expectedTool: string; actualTool: string; passed: boolean }>;
  };
  review: {
    checked: number;
    passed: number;
    passRate: number | null;
    avgScore: number | null;
    commonIssues: Array<{ issue: string; count: number }>;
  };
  replay: {
    total: number;
    accuracy: number | null;
  };
};

export type EvalReplay = {
  total: number;
  passed: number;
  accuracy: number | null;
  byCategory: Array<{ category: string; total: number; passed: number; accuracy: number | null }>;
  mismatches: Array<{
    id: string;
    input: string;
    category: string;
    expectedTool: string;
    actualTool: string;
    passed: boolean;
    reason: string;
  }>;
};

export type AnalyticsOverview = {
  scope: Role;
  summary: {
    totalRuns: number;
    completedRuns: number;
    failedRuns: number;
    completionRate: number | null;
    runs7d: number;
    runs30d: number;
    avgDurationMs: number | null;
    totalTokens: number;
    estCostCny: number;
  };
  trend: Array<{ date: string; total: number; completed: number; failed: number }>;
  phaseStats: Array<{ phase: string; count: number; avgDurationMs: number | null }>;
};

export type AnalyticsIntent = {
  totalAnalyzed: number;
  days: number;
  items: Array<{ intent: string; count: number }>;
};

export type AnalyticsToolUsage = {
  items: Array<{
    name: string;
    calls: number;
    failures: number;
    failureRate: number;
    avgDurationMs: number;
  }>;
};

export type AnalyticsKnowledgeCoverage = {
  items: Array<{ category: string; knowledgeCount: number; noticeCount: number }>;
};

export type AnalyticsCost = {
  days: number;
  totalTokens: number;
  totalCostCny: number;
  dailyAvgTokens: number;
  items: Array<{ date: string; tokens: number; costCny: number; runs: number }>;
};

export type PaperListItem = {
  id: string;
  title: string;
  author: string;
  filename: string;
  fileSize: number;
  wordCount: number;
  chunks: number;
  summary: string;
  createdAt: string;
  lastCheck: {
    id: string;
    status: string;
    duplicateRate: number;
    overallScore: number;
    createdAt: string;
  } | null;
};

export type PlagiarismCheckRecord = {
  id: string;
  paper: {
    id: string;
    title: string;
    author: string;
    filename: string;
    wordCount: number;
  };
  status: string;
  overallScore: number;
  duplicateRate: number;
  durationMs: number;
  errorMessage: string;
  topMatches: Array<{
    text: string;
    fullText: string;
    score: number;
    sourceTitle: string;
    sourcePaperId: string;
    sourceChunkIndex: number;
    sourceChunkText: string;
    range: { start: number; end: number };
  }>;
  highlightRanges: Array<{ start: number; end: number; text: string; score: number }>;
  fullText: string;
  createdAt: string;
};

export type OpenCourse = {
  id: string;
  code: string;
  name: string;
  teacher: string;
  semester: string;
  weekday: number;
  startPeriod: number;
  endPeriod: number;
  location: string;
  credits: number;
  capacity: number;
  enrolled: number;
  mine: boolean;
};

export type MyEnrollment = {
  id: string;
  courseId: string;
  code: string;
  name: string;
  teacher: string;
  weekday: number;
  startPeriod: number;
  endPeriod: number;
  location: string;
  credits: number;
  elective: boolean;
};

export type ExamItem = {
  id: string;
  name: string;
  courseName: string;
  courseCode: string;
  credits: number;
  examDate: string;
  startTime: string;
  endTime: string;
  room: string;
  semester: string;
  daysLeft: number;
};

export type VenueItem = {
  id: string;
  name: string;
  type: string;
  capacity: number;
  location: string;
  openFrom: string;
  openTo: string;
  activeBookings: number;
};

export type VenueBookingItem = {
  id: string;
  venueName: string;
  venueType: string;
  date: string;
  startTime: string;
  endTime: string;
  purpose: string;
  status: string;
  createdAt: string;
};

export type CardTransactionItem = {
  id: string;
  amountCents: number;
  amountYuan: string;
  type: string;
  memo: string;
  balanceAfter: number;
  createdAt: string;
};

export type CampusCardInfo = {
  id: string;
  balanceCents: number;
  balanceYuan: string;
  status: string;
  transactions: CardTransactionItem[];
};

export type PaymentOrderInfo = {
  orderNo: string;
  amountCents: number;
  amountYuan: string;
  subject: string;
  status: string;
  channel: string;
  paidAt: string | null;
  createdAt: string;
};

export type LaundryMachineInfo = {
  id: string;
  code: string;
  type: string;
  priceCents: number;
  priceYuan: string;
  status: string;
};

export type LaundryRoomInfo = {
  id: string;
  name: string;
  building: string;
  machines: LaundryMachineInfo[];
};

export type LaundrySlot = {
  startHour: number;
  endHour: number;
  available: boolean;
  mine: boolean;
  bookingId: string | null;
};

export type LaundryBookingInfo = {
  id: string;
  roomName: string;
  building: string;
  machineCode: string;
  machineType: string;
  date: string;
  startHour: number;
  endHour: number;
  priceCents: number;
  priceYuan: string;
  status: string;
  createdAt: string;
};

export type FoodMerchantInfo = {
  id: string;
  name: string;
  location: string;
  openHour: number;
  closeHour: number;
  status: string;
  openNow: boolean;
  dishCount: number;
  minPriceYuan: string | null;
};

export type FoodDishInfo = {
  id: string;
  name: string;
  priceCents: number;
  priceYuan: string;
  category: string;
  stock: number;
  available: boolean;
  tags: string;
};

export type FoodOrderItemInfo = {
  name: string;
  priceCents: number;
  priceYuan: string;
  quantity: number;
};

export type FoodOrderInfo = {
  id: string;
  orderNo: string;
  merchantId: string;
  merchantName: string;
  merchantLocation: string;
  items: FoodOrderItemInfo[];
  totalCents: number;
  totalYuan: string;
  deliveryMode: "PICKUP" | "DELIVERY" | string;
  deliveryModeLabel: string;
  address: string;
  remark: string;
  pickupCode: string;
  etaMinutes: number;
  status: string;
  statusLabel: string;
  canCancel: boolean;
  createdAt: string;
};
