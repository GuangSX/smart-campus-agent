import { Router } from 'express';
import { prisma } from '../db';
import { currentUser, requireAdmin } from '../auth';

const router = Router();

/**
 * BI 运营分析总览：给决策层看板用。
 * 数据源：Run / Step 的真实执行记录 + metrics 进程内快照的 DB 持久化版本。
 */
router.get('/analytics/overview', async (req, res) => {
  const user = currentUser(req);

  // 普通用户只看自己的活跃；管理员看全校
  const runWhere: any = user.role === 'admin' ? {} : { userId: user.id };
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

  // Step 模型通过 runId 关联 Run，不能直接用 Run 的 where（含 userId）。
  // 先拿到 runId 集合再过滤 Step。
  const runIds = (
    await prisma.run.findMany({
      where: runWhere,
      select: { id: true },
    })
  ).map((r) => r.id);

  const [totalRuns, completedRuns, failedRuns, runs7d, runs30d] = await Promise.all([
    prisma.run.count({ where: runWhere }),
    prisma.run.count({ where: { ...runWhere, status: 'completed' } }),
    prisma.run.count({ where: { ...runWhere, status: 'failed' } }),
    prisma.run.count({ where: { ...runWhere, createdAt: { gte: sevenDaysAgo } } }),
    prisma.run.count({ where: { ...runWhere, createdAt: { gte: thirtyDaysAgo } } }),
  ]);

  const stepRunFilter = runIds.length > 0 ? { runId: { in: runIds } } : { runId: '__none__' };

  const [avgDurationRow, totalTokensRow, stepStats] = await Promise.all([
    prisma.run
      .aggregate({
        where: { ...runWhere, status: { in: ['completed', 'failed'] } },
        _avg: { durationMs: true },
      }),
    prisma.run
      .aggregate({
        where: runWhere,
        _sum: { tokenUsage: true },
      }),
    prisma.step.groupBy({
      by: ['phase'],
      where: stepRunFilter,
      _count: true,
      _avg: { durationMs: true },
    }),
  ]);

  const completionRate = totalRuns > 0 ? Math.round((completedRuns / totalRuns) * 1000) / 10 : null;
  const avgDurationMs = avgDurationRow._avg.durationMs ? Math.round(avgDurationRow._avg.durationMs) : null;

  // 近 7 天趋势（按天）
  const trend = await dailyRunCounts(runWhere, 7);

  res.json({
    scope: user.role,
    summary: {
      totalRuns,
      completedRuns,
      failedRuns,
      completionRate,
      runs7d,
      runs30d,
      avgDurationMs,
      totalTokens: totalTokensRow._sum.tokenUsage ?? 0,
      estCostCny: estimateCost(totalTokensRow._sum.tokenUsage ?? 0),
    },
    trend,
    phaseStats: stepStats.map((s) => ({
      phase: s.phase,
      count: s._count,
      avgDurationMs: s._avg.durationMs ? Math.round(s._avg.durationMs) : null,
    })),
  });
});

/**
 * 热门意图 Top N：把 Run.input 按关键词聚类，看学生们最近都在问什么。
 */
router.get('/analytics/intents', async (req, res) => {
  const user = currentUser(req);
  const limit = Math.min(parseInt(String(req.query.limit ?? '10'), 10) || 10, 30);

  const runWhere: any = user.role === 'admin' ? {} : { userId: user.id };
  const days = Math.min(parseInt(String(req.query.days ?? '7'), 10) || 7, 90);
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);

  const recent = await prisma.run.findMany({
    where: { ...runWhere, createdAt: { gte: since } },
    select: { input: true },
    take: 500,
  });

  const counts: Record<string, number> = {};
  const buckets = [
    { key: '课表', patterns: ['课表', '课程表', '时间表', '上课时间', '星期几'] },
    { key: '成绩', patterns: ['成绩', '分数', '挂科', 'GPA', '绩点', '及格'] },
    { key: '请假', patterns: ['请假', '病假', '事假', '公假', '缺勤'] },
    { key: '报修', patterns: ['报修', '坏了', '水龙头', '灯泡', '空调', '宿舍网'] },
    { key: '考试', patterns: ['考试', '期末', '期中', '安排', '考场'] },
    { key: '毕业', patterns: ['毕业', '论文', '答辩', '实习', '就业', '找工作'] },
    { key: '奖学金', patterns: ['奖学金', '助学金', '贷款', '补助'] },
    { key: '食堂', patterns: ['食堂', '吃饭', '菜单', '外卖'] },
    { key: '图书馆', patterns: ['图书馆', '借书', '自习', '阅览室'] },
    { key: '校园卡', patterns: ['校园卡', '一卡通', '补办', '充值'] },
    { key: '宿舍', patterns: ['宿舍', '寝室', '停水', '停电', '网断了'] },
  ];

  for (const run of recent) {
    const text = run.input ?? '';
    for (const bucket of buckets) {
      if (bucket.patterns.some((p) => text.includes(p))) {
        counts[bucket.key] = (counts[bucket.key] ?? 0) + 1;
      }
    }
  }

  const items = Object.entries(counts)
    .map(([intent, count]) => ({ intent, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);

  res.json({ totalAnalyzed: recent.length, items, days });
});

/**
 * 工具调用分布：每个工具被调用多少次、失败多少次、平均耗时。
 */
router.get('/analytics/tools', requireAdmin, async (_req, res) => {
  const steps = await prisma.step.findMany({
    where: { phase: 'tool', tool: { not: null } },
    select: { tool: true, durationMs: true, detail: true },
    take: 5000,
  });

  const agg: Record<string, { calls: number; failures: number; totalMs: number }> = {};
  for (const step of steps) {
    const name = step.tool ?? 'unknown';
    const bucket = agg[name] ?? { calls: 0, failures: 0, totalMs: 0 };
    bucket.calls += 1;
    bucket.totalMs += step.durationMs;
    if (/失败|error|Error|fail/i.test(step.detail)) bucket.failures += 1;
    agg[name] = bucket;
  }

  const items = Object.entries(agg)
    .map(([name, v]) => ({
      name,
      calls: v.calls,
      failures: v.failures,
      failureRate: v.calls > 0 ? Math.round((v.failures / v.calls) * 1000) / 10 : 0,
      avgDurationMs: v.calls > 0 ? Math.round(v.totalMs / v.calls) : 0,
    }))
    .sort((a, b) => b.calls - a.calls);

  res.json({ items });
});

/**
 * 知识库覆盖度：检索过哪些 category、哪些 category 的检索结果为空（需要补充）。
 */
router.get('/analytics/knowledge-coverage', requireAdmin, async (_req, res) => {
  const [knowledge, notices] = await Promise.all([
    prisma.knowledge.groupBy({ by: ['category'], _count: true, where: { enabled: true } }),
    prisma.notice.groupBy({ by: ['category'], _count: true }),
  ]);

  const items: Array<{ category: string; knowledgeCount: number; noticeCount: number }> = [];
  const categories = new Set<string>();
  knowledge.forEach((k) => categories.add(k.category));
  notices.forEach((n) => categories.add(n.category));

  for (const cat of categories) {
    const kc = knowledge.find((k) => k.category === cat);
    const nc = notices.find((n) => n.category === cat);
    items.push({
      category: cat,
      knowledgeCount: kc?._count ?? 0,
      noticeCount: nc?._count ?? 0,
    });
  }

  items.sort((a, b) => b.knowledgeCount + b.noticeCount - (a.knowledgeCount + a.noticeCount));

  res.json({ items });
});

/**
 * Token 消耗与成本趋势（按天）。
 */
router.get('/analytics/cost', requireAdmin, async (req, res) => {
  const days = Math.min(parseInt(String(req.query.days ?? '30'), 10) || 30, 90);
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);

  const runs = await prisma.run.findMany({
    where: { createdAt: { gte: since } },
    select: { tokenUsage: true, createdAt: true, provider: true, status: true },
  });

  const daily: Record<string, { tokens: number; costCny: number; runs: number }> = {};
  for (const run of runs) {
    const date = run.createdAt.toISOString().slice(0, 10);
    const bucket = daily[date] ?? { tokens: 0, costCny: 0, runs: 0 };
    bucket.tokens += run.tokenUsage;
    bucket.costCny += estimateCost(run.tokenUsage);
    bucket.runs += 1;
    daily[date] = bucket;
  }

  const items = Object.entries(daily)
    .map(([date, v]) => ({ date, ...v }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const totalTokens = items.reduce((s, i) => s + i.tokens, 0);
  const totalCost = items.reduce((s, i) => s + i.costCny, 0);

  res.json({
    days,
    totalTokens,
    totalCostCny: Math.round(totalCost * 100) / 100,
    dailyAvgTokens: items.length > 0 ? Math.round(totalTokens / items.length) : 0,
    items,
  });
});

async function dailyRunCounts(where: any, days: number) {
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);
  const runs = await prisma.run.findMany({
    where: { ...where, createdAt: { gte: since } },
    select: { createdAt: true, status: true },
  });

  const map: Record<string, { total: number; completed: number; failed: number }> = {};
  for (const run of runs) {
    const date = run.createdAt.toISOString().slice(0, 10);
    const bucket = map[date] ?? { total: 0, completed: 0, failed: 0 };
    bucket.total += 1;
    if (run.status === 'completed') bucket.completed += 1;
    else if (run.status === 'failed') bucket.failed += 1;
    map[date] = bucket;
  }

  // 填充缺失日期
  const items: Array<{ date: string; total: number; completed: number; failed: number }> = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    items.push({ date: key, ...(map[key] ?? { total: 0, completed: 0, failed: 0 }) });
  }
  return items;
}

/** DeepSeek 计费：输入 ¥2/M tokens，输出 ¥8/M tokens；这里粗略按统一 ¥5/M tokens 估算。 */
function estimateCost(tokens: number) {
  return Math.round((tokens / 1_000_000) * 5 * 100) / 100;
}

export default router;
