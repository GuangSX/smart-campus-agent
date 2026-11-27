import { Router } from 'express';
import { z } from 'zod';
import {
  checkLoginRate,
  clearLoginFailures,
  clearSessionCookie,
  currentUser,
  authenticate,
  recordLoginFailure,
  setSessionCookie,
  signSession,
  verifyPassword,
} from '../auth';
import { prisma } from '../db';
import { ApiError, parseBody } from '../http';
import { toSafeUser } from '../types';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名'),
  password: z.string().min(1, '请输入密码'),
});

router.post('/auth/login', async (req, res) => {
  const { username, password } = parseBody(loginSchema, req.body);
  checkLoginRate(username);

  const user = await prisma.user.findUnique({ where: { username } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    recordLoginFailure(username);
    throw new ApiError(401, '用户名或密码错误');
  }

  clearLoginFailures(username);
  setSessionCookie(res, signSession(user.id));
  res.json({ user: toSafeUser(user) });
});

router.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/auth/me', authenticate, (req, res) => {
  res.json({ user: currentUser(req) });
});

export default router;
