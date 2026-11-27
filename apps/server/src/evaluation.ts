import { runEvalSandbox } from './agent';
import { prisma } from './db';
import { ApiError } from './http';
import { routeIntent } from './intent';
import type { Role, SafeUser } from './types';

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function listEvalCases() {
  return prisma.evalCase.findMany({ orderBy: { createdAt: 'asc' } });
}

/** 规则回归：不调用大模型，验证意图路由与评测集是否一致，适合每次改动后快速自检。 */
export async function replayEval() {
  const cases = await prisma.evalCase.findMany({ where: { enabled: true }, orderBy: { createdAt: 'asc' } });

  const results = cases.map((item) => {
    const route = routeIntent(item.input);
    return {
      id: item.id,
      input: item.input,
      category: item.category,
      expectedTool: item.expectedTool,
      actualTool: route.tool,
      passed: route.tool === item.expectedTool,
      reason: route.reason,
    };
  });

  const passed = results.filter((item) => item.passed).length;
  const byCategory = new Map<string, { total: number; passed: number }>();
  for (const item of results) {
    const bucket = byCategory.get(item.category) ?? { total: 0, passed: 0 };
    bucket.total += 1;
    if (item.passed) bucket.passed += 1;
    byCategory.set(item.category, bucket);
  }

  return {
    total: results.length,
    passed,
    accuracy: results.length > 0 ? Math.round((passed / results.length) * 1000) / 10 : null,
    byCategory: [...byCategory.entries()].map(([category, stat]) => ({
      category,
      total: stat.total,
      passed: stat.passed,
      accuracy: stat.total > 0 ? Math.round((stat.passed / stat.total) * 1000) / 10 : null,
    })),
    mismatches: results.filter((item) => !item.passed),
    results,
  };
}

/** 从执行记录中汇总真实运行指标（任务成功率、工具准确率、RAG 命中率、审核通过率等）。 */
export async function buildEvaluation() {
  const [runs, cases] = await Promise.all([
    prisma.run.findMany({
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: { steps: { orderBy: { createdAt: 'asc' } } },
    }),
    prisma.evalCase.findMany({ where: { enabled: true } }),
  ]);

  const finished = runs.filter((run) => run.status !== 'running');
  const completed = finished.filter((run) => run.status === 'completed');
  const failed = finished.filter((run) => run.status === 'failed');
  const cancelled = finished.filter((run) => run.status === 'cancelled');

  const durations = finished.map((run) => run.durationMs).filter((value) => value > 0);
  const tokenRuns = finished.filter((run) => run.tokenUsage > 0);
  const avgTokens =
    tokenRuns.length > 0 ? Math.round(tokenRuns.reduce((sum, run) => sum + run.tokenUsage, 0) / tokenRuns.length) : null;

  let toolCallTotal = 0;
  let ragQueries = 0;
  let ragHits = 0;
  let ragDegraded = 0;
  let reviewChecked = 0;
  let reviewPassed = 0;
  let reviewScoreTotal = 0;
  const reviewIssues = new Map<string, number>();
  const lastToolByRun = new Map<string, string>();

  for (const run of runs) {
    const toolSteps = run.steps.filter((step) => step.phase === 'tool');
    toolCallTotal += toolSteps.length;
    if (toolSteps.length > 0) lastToolByRun.set(run.id, toolSteps[toolSteps.length - 1].tool ?? '');

    for (const step of toolSteps) {
      if (step.tool !== 'search_campus_knowledge') continue;
      ragQueries += 1;
      const detail = parseJson(step.detail);
      const documents = detail?.result?.data?.documents;
      if (Array.isArray(documents) && documents.length > 0) ragHits += 1;
      if (detail?.result?.data?.degraded) ragDegraded += 1;
    }

    for (const step of run.steps.filter((item) => item.phase === 'review')) {
      const review = parseJson(step.detail);
      if (!review) continue;
      reviewChecked += 1;
      if (review.passed) reviewPassed += 1;
      if (typeof review.score === 'number') reviewScoreTotal += review.score;
      for (const issue of (review.issues ?? []) as string[]) {
        reviewIssues.set(issue, (reviewIssues.get(issue) ?? 0) + 1);
      }
    }
  }

  // 工具准确率：把评测集问句与真实执行记录匹配，比较最后一次工具调用是否正确
  const normalized = (text: string) => text.replace(/[\s，。！？、,.!?;；:：]/g, '');
  const caseByInput = new Map(cases.map((item) => [normalized(item.input), item]));
  const toolChecks: Array<{
    input: string;
    expectedTool: string;
    actualTool: string;
    passed: boolean;
  }> = [];

  for (const run of runs) {
    const matched = caseByInput.get(normalized(run.input));
    if (!matched) continue;
    const actualTool = lastToolByRun.get(run.id);
    if (!actualTool) continue;
    toolChecks.push({
      input: run.input,
      expectedTool: matched.expectedTool,
      actualTool,
      passed: matched.expectedTool === actualTool,
    });
  }

  const toolPassed = toolChecks.filter((item) => item.passed).length;

  const replayChecks = cases.map((item) => {
    const route = routeIntent(item.input);
    return {
      input: item.input,
      category: item.category,
      expectedTool: item.expectedTool,
      actualTool: route.tool,
      passed: route.tool === item.expectedTool,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    runs: {
      total: runs.length,
      finished: finished.length,
      completed: completed.length,
      failed: failed.length,
      cancelled: cancelled.length,
      successRate: finished.length > 0 ? Math.round((completed.length / finished.length) * 1000) / 10 : null,
      avgDurationMs:
        durations.length > 0 ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : null,
      p95DurationMs: percentile(durations, 95),
      avgTokens,
      avgToolCalls:
        finished.length > 0 ? Math.round((toolCallTotal / finished.length) * 100) / 100 : null,
      friendlyFailureRate:
        failed.length > 0
          ? Math.round((failed.filter((run) => run.output.startsWith('处理失败：')).length / failed.length) * 1000) / 10
          : null,
    },
    rag: {
      queries: ragQueries,
      hits: ragHits,
      hitRate: ragQueries > 0 ? Math.round((ragHits / ragQueries) * 1000) / 10 : null,
      degradedSearches: ragDegraded,
    },
    tools: {
      evaluated: toolChecks.length,
      passed: toolPassed,
      accuracy: toolChecks.length > 0 ? Math.round((toolPassed / toolChecks.length) * 1000) / 10 : null,
      checks: toolChecks.slice(0, 20),
    },
    review: {
      checked: reviewChecked,
      passed: reviewPassed,
      passRate: reviewChecked > 0 ? Math.round((reviewPassed / reviewChecked) * 1000) / 10 : null,
      avgScore: reviewChecked > 0 ? Math.round(reviewScoreTotal / reviewChecked) : null,
      commonIssues: [...reviewIssues.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([issue, count]) => ({ issue, count })),
    },
    replay: {
      total: replayChecks.length,
      passed: replayChecks.filter((item) => item.passed).length,
      accuracy:
        replayChecks.length > 0
          ? Math.round(
              (replayChecks.filter((item) => item.passed).length / replayChecks.length) * 1000,
            ) / 10
          : null,
      mismatches: replayChecks.filter((item) => !item.passed),
    },
  };
}

/** 优先选用演示账号，保证评测身份稳定可复现。 */
const PREFERRED_USERNAME: Record<string, string> = {
  student: 'student',
  teacher: 'teacher1',
  admin: 'admin',
};

async function loadEvalUsers(): Promise<Map<string, SafeUser>> {
  const users = await prisma.user.findMany();
  const byRole = new Map<string, SafeUser>();
  const pick = (role: string) => {
    const preferred = users.find((item) => item.username === PREFERRED_USERNAME[role]);
    return preferred ?? users.find((item) => item.role === role);
  };

  for (const role of ['student', 'teacher', 'admin']) {
    const user = pick(role);
    if (!user) continue;
    byRole.set(role, {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role as Role,
      college: user.college,
      className: user.className,
      studentNo: user.studentNo,
      teacherNo: user.teacherNo,
    });
  }
  return byRole;
}

export type EvalMode = 'llm' | 'rule';

/** 创建并异步执行一次评测。llm = 全链路真实执行；rule = 规则回放快检。 */
export async function startEvalRun(params: { mode: EvalMode; triggeredBy: string }) {
  const cases = await prisma.evalCase.findMany({ where: { enabled: true }, orderBy: { createdAt: 'asc' } });
  const run = await prisma.evalRun.create({
    data: {
      mode: params.mode,
      status: 'running',
      total: cases.length,
      triggeredBy: params.triggeredBy,
    },
  });

  // 后台执行，前端轮询进度
  void executeEvalRun(run.id, cases, params.mode);
  return run;
}

async function executeEvalRun(
  runId: string,
  cases: Array<{
    id: string;
    name: string;
    input: string;
    expectedTool: string;
    expectedKeywords: string;
    category: string;
    role: string;
  }>,
  mode: EvalMode,
) {
  const started = Date.now();
  try {
    const users = mode === 'llm' ? await loadEvalUsers() : new Map<string, SafeUser>();
    const rows: Array<{
      evalRunId: string;
      caseId: string;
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
    }> = [];

    let passedCount = 0;
    let durationTotal = 0;

    for (const item of cases) {
      const caseStarted = Date.now();
      let tools: string[] = [];
      let output = '';
      let reason = '';

      try {
        if (mode === 'rule') {
          const route = routeIntent(item.input);
          tools = [route.tool];
          output = `[规则回放] ${route.reason}`;
        } else {
          const user = users.get(item.role) ?? users.get('student');
          if (!user) throw new Error(`缺少角色为「${item.role}」的评测账号`);
          const result = await runEvalSandbox({ user, input: item.input });
          tools = result.tools;
          output = result.output;
        }
      } catch (error) {
        reason = `执行异常：${error instanceof Error ? error.message : '未知错误'}`;
      }

      const expectedKeywords = item.expectedKeywords
        .split(/[,，]/)
        .map((text) => text.trim())
        .filter(Boolean);
      // 关键词针对模型真实答复，规则快检只验证意图路由，不校验答复内容。
      const missedKeywords = mode === 'llm' ? expectedKeywords.filter((keyword) => !output.includes(keyword)) : [];
      const toolOk = !item.expectedTool || tools.includes(item.expectedTool);

      if (!reason) {
        if (!toolOk) {
          reason = `未调用期望工具「${item.expectedTool}」（实际：${tools.join('、') || '无'}）`;
        } else if (missedKeywords.length > 0) {
          reason = `输出缺少关键词：${missedKeywords.join('、')}`;
        } else {
          reason = '通过';
        }
      }

      const passed = !reason.startsWith('执行异常') && toolOk && missedKeywords.length === 0;
      if (passed) passedCount += 1;
      const cost = Date.now() - caseStarted;
      durationTotal += cost;

      rows.push({
        evalRunId: runId,
        caseId: item.id,
        caseName: item.name || item.input.slice(0, 24),
        input: item.input,
        category: item.category,
        expectedTool: item.expectedTool,
        expectedKeywords: item.expectedKeywords,
        actualTools: tools.join(','),
        output: output.slice(0, 6000),
        passed,
        reason,
        durationMs: cost,
      });
    }

    await prisma.evalResult.createMany({ data: rows });
    await prisma.evalRun.update({
      where: { id: runId },
      data: {
        status: 'completed',
        total: rows.length,
        passed: passedCount,
        failed: rows.length - passedCount,
        accuracy: rows.length > 0 ? Math.round((passedCount / rows.length) * 1000) / 10 : 0,
        avgDurationMs: rows.length > 0 ? Math.round(durationTotal / rows.length) : 0,
        errorMessage: '',
      },
    });
    console.log(`[eval] 评测完成：${passedCount}/${rows.length}，耗时 ${Date.now() - started}ms`);
  } catch (error) {
    await prisma.evalRun
      .update({
        where: { id: runId },
        data: {
          status: 'failed',
          errorMessage: error instanceof Error ? error.message : '评测执行失败',
        },
      })
      .catch(() => {});
  }
}

export async function listEvalRuns(take = 20) {
  return prisma.evalRun.findMany({
    orderBy: { createdAt: 'desc' },
    take,
    include: { _count: { select: { results: true } } },
  });
}

export async function getEvalRunDetail(runId: string) {
  const run = await prisma.evalRun.findUnique({
    where: { id: runId },
    include: { results: { orderBy: [{ passed: 'asc' }, { durationMs: 'desc' }] } },
  });
  if (!run) throw new ApiError(404, '评测记录不存在');
  return run;
}

/** 把失败用例一键转成回归用例，形成 badcase → 用例集的闭环。 */
export async function promoteEvalResult(resultId: string) {
  const result = await prisma.evalResult.findUnique({ where: { id: resultId } });
  if (!result) throw new ApiError(404, '评测结果不存在');

  const exists = await prisma.evalCase.findFirst({ where: { input: result.input } });
  if (exists) return { created: false, caseId: exists.id };

  const created = await prisma.evalCase.create({
    data: {
      name: result.caseName || result.input.slice(0, 24),
      input: result.input,
      expectedTool: result.expectedTool,
      expectedKeywords: result.expectedKeywords,
      category: result.category || '未分类',
      role: 'student',
      enabled: true,
    },
  });
  return { created: true, caseId: created.id };
}
