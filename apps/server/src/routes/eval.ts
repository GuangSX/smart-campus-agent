import { Router } from 'express';
import { prisma } from '../db';
import { currentUser, requireAdmin } from '../auth';
import { ApiError } from '../http';
import {
  getEvalRunDetail,
  listEvalCases,
  listEvalRuns,
  promoteEvalResult,
  replayEval,
  startEvalRun,
} from '../evaluation';

const router = Router();

const ROLES = ['student', 'teacher', 'admin'];

/** 用例列表：所有登录用户可查看，便于了解覆盖面。 */
router.get('/eval/cases', async (_req, res) => {
  res.json({ items: await listEvalCases() });
});

router.post('/eval/cases', requireAdmin, async (req, res) => {
  const body = req.body ?? {};
  const input = typeof body.input === 'string' ? body.input.trim() : '';
  if (!input) throw new ApiError(400, '用例问句不能为空');

  const item = await prisma.evalCase.create({
    data: {
      name: typeof body.name === 'string' ? body.name : '',
      input,
      expectedTool: typeof body.expectedTool === 'string' ? body.expectedTool : '',
      expectedKeywords: typeof body.expectedKeywords === 'string' ? body.expectedKeywords : '',
      category: typeof body.category === 'string' && body.category ? body.category : '未分类',
      role: ROLES.includes(body.role) ? body.role : 'student',
      enabled: body.enabled !== false,
    },
  });
  res.status(201).json({ item });
});

router.patch('/eval/cases/:id', requireAdmin, async (req, res) => {
  const body = req.body ?? {};
  const data: Record<string, unknown> = {};
  if (typeof body.name === 'string') data.name = body.name;
  if (typeof body.input === 'string' && body.input.trim()) data.input = body.input.trim();
  if (typeof body.expectedTool === 'string') data.expectedTool = body.expectedTool;
  if (typeof body.expectedKeywords === 'string') data.expectedKeywords = body.expectedKeywords;
  if (typeof body.category === 'string' && body.category) data.category = body.category;
  if (ROLES.includes(body.role)) data.role = body.role;
  if (typeof body.enabled === 'boolean') data.enabled = body.enabled;

  const exists = await prisma.evalCase.findUnique({ where: { id: String(req.params.id) } });
  if (!exists) throw new ApiError(404, '用例不存在');

  const item = await prisma.evalCase.update({ where: { id: exists.id }, data });
  res.json({ item });
});

router.delete('/eval/cases/:id', requireAdmin, async (req, res) => {
  const exists = await prisma.evalCase.findUnique({ where: { id: String(req.params.id) } });
  if (!exists) throw new ApiError(404, '用例不存在');
  // 保留历史评测结果，仅解绑用例
  await prisma.evalResult.updateMany({ where: { caseId: exists.id }, data: { caseId: null } });
  await prisma.evalCase.delete({ where: { id: exists.id } });
  res.json({ ok: true });
});

/** 评测概览 + 最近记录 */
router.get('/eval/overview', async (_req, res) => {
  const [caseTotal, caseEnabled, running, latest] = await Promise.all([
    prisma.evalCase.count(),
    prisma.evalCase.count({ where: { enabled: true } }),
    prisma.evalRun.findFirst({ where: { status: 'running' }, orderBy: { createdAt: 'desc' } }),
    prisma.evalRun.findFirst({ where: { status: 'completed' }, orderBy: { createdAt: 'desc' } }),
  ]);
  res.json({
    caseTotal,
    caseEnabled,
    runningRunId: running?.id ?? null,
    latest: latest
      ? {
          id: latest.id,
          mode: latest.mode,
          total: latest.total,
          passed: latest.passed,
          failed: latest.failed,
          accuracy: latest.accuracy,
          avgDurationMs: latest.avgDurationMs,
          createdAt: latest.createdAt,
        }
      : null,
  });
});

router.get('/eval/runs', async (_req, res) => {
  res.json({ items: await listEvalRuns() });
});

/** 规则回归：不调用模型，快速校验意图路由（系统状态页「运行回归」使用）。 */
router.post('/eval/replay', requireAdmin, async (_req, res) => {
  res.json(await replayEval());
});

/** 触发一次评测：llm 全链路真实执行，rule 规则回放快检 */
router.post('/eval/runs', requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const running = await prisma.evalRun.findFirst({ where: { status: 'running' } });
  if (running) throw new ApiError(409, '已有评测正在执行，请等待完成后再试');

  const mode = req.body?.mode === 'rule' ? 'rule' : 'llm';
  const run = await startEvalRun({ mode, triggeredBy: `${user.name}（${user.username}）` });
  res.status(202).json({ run });
});

router.get('/eval/runs/:id', async (req, res) => {
  res.json({ run: await getEvalRunDetail(String(req.params.id)) });
});

/** badcase 一键转回归用例 */
router.post('/eval/results/:id/promote', requireAdmin, async (req, res) => {
  res.json(await promoteEvalResult(String(req.params.id)));
});

export default router;
