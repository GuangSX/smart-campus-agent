import type { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { prisma } from './db';
import { ApiError } from './http';
import { toSafeUser, type SafeUser } from './types';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SafeUser;
    }
  }
}

export function hashPassword(plain: string) {
  return bcrypt.hash(plain, 10);
}

export function verifyPassword(plain: string, hash: string) {
  return bcrypt.compare(plain, hash);
}

export function signSession(userId: string) {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: '8h' });
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionHours * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(config.cookieName, { path: '/' });
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization ?? '';
    const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
    const token = req.cookies?.[config.cookieName] || bearer;
    if (!token) throw new ApiError(401, '请先登录');

    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    const user = await prisma.user.findUnique({ where: { id: String(payload.sub) } });
    if (!user) throw new ApiError(401, '登录状态已失效，请重新登录');

    req.user = toSafeUser(user);
    next();
  } catch (err) {
    next(err instanceof ApiError ? err : new ApiError(401, '登录状态已失效，请重新登录'));
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') {
    next(new ApiError(403, '仅校园管理员可以执行此操作'));
    return;
  }
  next();
}

export function currentUser(req: Request): SafeUser {
  if (!req.user) throw new ApiError(401, '请先登录');
  return req.user;
}

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const failures = new Map<string, number[]>();

export function checkLoginRate(username: string) {
  const now = Date.now();
  const recent = (failures.get(username) ?? []).filter((t) => now - t < WINDOW_MS);
  failures.set(username, recent);
  if (recent.length >= MAX_FAILURES) {
    throw new ApiError(429, '登录失败次数过多，请 15 分钟后再试');
  }
}

export function recordLoginFailure(username: string) {
  const now = Date.now();
  const recent = (failures.get(username) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  if (failures.size > 1000) failures.clear();
  failures.set(username, recent);
}

export function clearLoginFailures(username: string) {
  failures.delete(username);
}
