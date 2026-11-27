import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAdmin } from '../auth';
import { config } from '../config';
import { prisma } from '../db';
import { ApiError, parseBody } from '../http';
import { activeLlmInfo, probeLlm } from '../llm';
import { buildEvaluation } from '../evaluation';
import { cacheInfo, cacheDriver } from '../cache';
import { prometheusText, snapshot } from '../metrics';
import { getToolPolicies, invalidateToolPolicyCache } from '../tools';
import { vectorStoreInfo } from '../vector';

const router = Router();

export const publicRouter = Router();

publicRouter.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      database: 'connected',
      mode: config.agentMode,
      llm: config.llm.provider,
      vector: config.vector.store,
    });
  } catch {
    res.status(503).json({
      status: 'degraded',
      database: 'unavailable',
      mode: config.agentMode,
      llm: config.llm.provider,
      vector: config.vector.store,
    });
  }
});

router.get('/memories', async (req, res) => {
  const user = currentUser(req);
  const items = await prisma.memory.findMany({
    where: {
      userId: user.id,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    orderBy: { updatedAt: 'desc' },
  });
  res.json({ items, limit: config.memoryLimit });
});

router.post('/memories', async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(
    z.object({
      key: z.string().trim().min(1, '请填写键名').max(20),
      value: z.string().trim().min(1, '请填写内容').max(200),
      ttlDays: z.number().int().min(1).max(3650).optional(),
    }),
    req.body,
  );

  const count = await prisma.memory.count({ where: { userId: user.id } });
  const existing = await prisma.memory.findUnique({
    where: { userId_key: { userId: user.id, key: body.key } },
  });
  if (!existing && count >= config.memoryLimit) {
    throw new ApiError(400, `每个账号最多保存 ${config.memoryLimit} 条偏好`);
  }

  const expiresAt = body.ttlDays ? new Date(Date.now() + body.ttlDays * 24 * 60 * 60 * 1000) : null;

  const item = await prisma.memory.upsert({
    where: { userId_key: { userId: user.id, key: body.key } },
    create: { userId: user.id, key: body.key, value: body.value, expiresAt, source: 'user' },
    update: { value: body.value, expiresAt, source: 'user' },
  });

  res.status(201).json({ item });
});

/**
 * 记忆压缩：超过上限时，把最旧的偏好合并成一条摘要，保留最近 20 条明细。
 * 避免长期记忆无限增长拖垮上下文预算。
 */
router.post('/memories/compress', async (req, res) => {
  const user = currentUser(req);
  const keep = 20;
  const items = await prisma.memory.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: 'desc' },
  });

  if (items.length <= keep) {
    res.json({ compressed: false, count: items.length, kept: items.length });
    return;
  }

  const older = items.slice(keep);
  const summaryValue = older
    .filter((item) => item.key !== '历史偏好摘要')
    .map((item) => `${item.key}：${item.value}`)
    .join('；')
    .slice(0, 500);

  await prisma.$transaction([
    prisma.memory.deleteMany({ where: { id: { in: older.map((item) => item.id) } } }),
    prisma.memory.upsert({
      where: { userId_key: { userId: user.id, key: '历史偏好摘要' } },
      create: {
        userId: user.id,
        key: '历史偏好摘要',
        value: summaryValue || '（无可摘要内容）',
        source: 'compress',
      },
      update: { value: summaryValue || '（无可摘要内容）', source: 'compress' },
    }),
  ]);

  res.json({ compressed: true, merged: older.length, kept: keep + 1 });
});

router.delete('/memories/:id', async (req, res) => {
  const user = currentUser(req);
  const memory = await prisma.memory.findFirst({
    where: { id: String(req.params.id), userId: user.id },
  });
  if (!memory) throw new ApiError(404, '偏好不存在或无权删除');
  await prisma.memory.delete({ where: { id: memory.id } });
  res.json({ ok: true });
});

router.get('/tools', async (_req, res) => {
  const items = await getToolPolicies();
  res.json({ items });
});

router.patch('/tools/:name', requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(z.object({ enabled: z.boolean() }), req.body);
  const toolName = String(req.params.name);
  const exists = await getToolPolicies();
  if (!exists.some((tool) => tool.name === toolName)) throw new ApiError(404, '工具不存在');

  const policy = await prisma.toolPolicy.upsert({
    where: { name: toolName },
    create: { name: toolName, enabled: body.enabled },
    update: { enabled: body.enabled },
  });
  await invalidateToolPolicyCache();

  await prisma.audit.create({
    data: {
      userId: user.id,
      action: 'tool.toggle',
      target: policy.name,
      detail: policy.enabled ? '启用' : '停用',
    },
  });

  res.json({ name: policy.name, enabled: policy.enabled });
});

router.get('/models', async (_req, res) => {
  const info = activeLlmInfo();
  const tools = await getToolPolicies();

  res.json({
    mode: config.agentMode,
    model: config.agentMode === 'demo' ? '规则演示' : info.model,
    provider: info.provider === 'ollama' ? 'Ollama（本地）' : 'DeepSeek',
    llmProvider: info.provider,
    baseHost: info.baseHost,
    keyConfigured: info.keyConfigured,
    fallback: info.fallback,
    review: info.review,
    vectorStore: config.vector.store,
    cacheDriver: cacheDriver(),
    maxRounds: config.maxRounds,
    maxToolCalls: config.maxToolCalls,
    historyLimit: config.historyLimit,
    toolCount: tools.filter((tool) => tool.enabled).length,
    totalTools: tools.length,
  });
});

/** 系统状态：数据库 / 大模型 / 向量库 / 缓存 的健康度与关键配置。 */
router.get('/system/status', async (_req, res) => {
  const dbStarted = Date.now();
  let dbOk = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbOk = false;
  }
  const dbLatencyMs = Date.now() - dbStarted;

  const [llm, vector, cache, counts] = await Promise.all([
    probeLlm(),
    vectorStoreInfo(),
    cacheInfo(),
    (async () => {
      const [users, courses, grades, leaves, repairs, knowledge, notices, evalCases, runs] = await Promise.all([
        prisma.user.count(),
        prisma.course.count(),
        prisma.grade.count(),
        prisma.leaveRequest.count(),
        prisma.repairTicket.count(),
        prisma.knowledge.count(),
        prisma.notice.count(),
        prisma.evalCase.count(),
        prisma.run.count(),
      ]);
      return { users, courses, grades, leaves, repairs, knowledge, notices, evalCases, runs };
    })(),
  ]);

  res.json({
    database: {
      provider: config.db.provider,
      ok: dbOk,
      latencyMs: dbLatencyMs,
      url: maskDatabaseUrl(process.env.DATABASE_URL ?? ''),
    },
    llm,
    vector,
    cache,
    counts,
    features: {
      agentMode: config.agentMode,
      review: config.llm.review,
      rerank: config.vector.rerank,
      milvus: config.vector.store === 'milvus',
      ollama: config.llm.provider === 'ollama',
      redis: cache.driver === 'redis',
    },
    metrics: snapshot(),
  });
});

router.get('/metrics', requireAdmin, async (_req, res) => {
  res.json(snapshot());
});

router.get('/metrics/prometheus', requireAdmin, async (_req, res) => {
  res.type('text/plain; version=0.0.4');
  res.send(prometheusText());
});

router.get('/eval/summary', async (_req, res) => {
  const summary = await buildEvaluation();
  res.json(summary);
});

function maskDatabaseUrl(url: string): string {
  return url.replace(/\/\/([^:/@]+):([^@]+)@/, '//$1:***@');
}

export default router;
