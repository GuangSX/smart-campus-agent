import type { NextFunction, Request, Response } from 'express';

type RequestStat = { count: number; errors: number; totalMs: number };

const startedAt = Date.now();

const state = {
  requests: { total: 0, errors: 0, byRoute: new Map<string, RequestStat>() },
  llm: { deepseek: { calls: 0, failures: 0, tokens: 0 }, ollama: { calls: 0, failures: 0, tokens: 0 } },
  tools: { calls: 0, failures: 0, byName: new Map<string, { calls: number; failures: number }>() },
  cache: { hits: 0, misses: 0, driver: 'memory' },
  runs: { started: 0, completed: 0, failed: 0, cancelled: 0 },
};

function routeKey(method: string, path: string): string {
  const normalized = path
    .replace(/\/[0-9a-f]{20,}/gi, '/:id')
    .replace(/\/\d+/g, '/:id')
    .replace(/\/+$/, '');
  return `${method} ${normalized || '/'}`;
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction) {
  const started = Date.now();
  res.on('finish', () => {
    const key = routeKey(req.method, req.path);
    const duration = Date.now() - started;
    const stat = state.requests.byRoute.get(key) ?? { count: 0, errors: 0, totalMs: 0 };
    stat.count += 1;
    stat.totalMs += duration;
    if (res.statusCode >= 400) {
      stat.errors += 1;
      state.requests.errors += 1;
    }
    state.requests.byRoute.set(key, stat);
    state.requests.total += 1;
  });
  next();
}

export function recordLlmCall(params: { provider: 'deepseek' | 'ollama'; ok: boolean; tokens: number }) {
  const bucket = state.llm[params.provider];
  bucket.calls += 1;
  bucket.tokens += params.tokens;
  if (!params.ok) bucket.failures += 1;
}

export function recordToolCall(name: string, ok: boolean) {
  state.tools.calls += 1;
  if (!ok) state.tools.failures += 1;
  const item = state.tools.byName.get(name) ?? { calls: 0, failures: 0 };
  item.calls += 1;
  if (!ok) item.failures += 1;
  state.tools.byName.set(name, item);
}

export function recordCacheHit(hit: boolean) {
  if (hit) state.cache.hits += 1;
  else state.cache.misses += 1;
}

export function recordRun(status: 'started' | 'completed' | 'failed' | 'cancelled') {
  state.runs[status] += 1;
}

export function setCacheDriver(driver: string) {
  state.cache.driver = driver;
}

export function snapshot() {
  const routes = [...state.requests.byRoute.entries()]
    .map(([route, stat]) => ({
      route,
      count: stat.count,
      errors: stat.errors,
      avgMs: stat.count > 0 ? Math.round(stat.totalMs / stat.count) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);

  return {
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    requests: { total: state.requests.total, errors: state.requests.errors, routes },
    llm: state.llm,
    tools: {
      calls: state.tools.calls,
      failures: state.tools.failures,
      byName: [...state.tools.byName.entries()].map(([name, stat]) => ({ name, ...stat })),
    },
    cache: { ...state.cache },
    runs: { ...state.runs },
    memory: {
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    },
  };
}

export function prometheusText(): string {
  const snap = snapshot();
  const lines = [
    '# HELP campus_api_requests_total Total HTTP requests',
    '# TYPE campus_api_requests_total counter',
    `campus_api_requests_total ${snap.requests.total}`,
    '# HELP campus_api_request_errors_total Total HTTP error responses',
    '# TYPE campus_api_request_errors_total counter',
    `campus_api_request_errors_total ${snap.requests.errors}`,
    '# HELP campus_llm_calls_total LLM calls by provider',
    '# TYPE campus_llm_calls_total counter',
    `campus_llm_calls_total{provider="deepseek"} ${snap.llm.deepseek.calls}`,
    `campus_llm_calls_total{provider="ollama"} ${snap.llm.ollama.calls}`,
    '# HELP campus_llm_tokens_total Tokens consumed by provider',
    '# TYPE campus_llm_tokens_total counter',
    `campus_llm_tokens_total{provider="deepseek"} ${snap.llm.deepseek.tokens}`,
    `campus_llm_tokens_total{provider="ollama"} ${snap.llm.ollama.tokens}`,
    '# HELP campus_tool_calls_total Tool calls',
    '# TYPE campus_tool_calls_total counter',
    `campus_tool_calls_total ${snap.tools.calls}`,
    '# HELP campus_tool_failures_total Tool failures',
    '# TYPE campus_tool_failures_total counter',
    `campus_tool_failures_total ${snap.tools.failures}`,
    '# HELP campus_cache_hits_total Cache hits',
    '# TYPE campus_cache_hits_total counter',
    `campus_cache_hits_total ${snap.cache.hits}`,
    '# HELP campus_cache_misses_total Cache misses',
    '# TYPE campus_cache_misses_total counter',
    `campus_cache_misses_total ${snap.cache.misses}`,
    '# HELP campus_runs_total Agent runs by result',
    '# TYPE campus_runs_total counter',
    `campus_runs_total{status="started"} ${snap.runs.started}`,
    `campus_runs_total{status="completed"} ${snap.runs.completed}`,
    `campus_runs_total{status="failed"} ${snap.runs.failed}`,
    `campus_runs_total{status="cancelled"} ${snap.runs.cancelled}`,
  ];
  return `${lines.join('\n')}\n`;
}
