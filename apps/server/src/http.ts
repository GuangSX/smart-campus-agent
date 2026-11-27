import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, issue?.message ?? '请求参数不合法');
  }
  return result.data;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    res.status(err.status).json({ statusCode: err.status, message: err.message, error: 'Request Error' });
    return;
  }
  const message = err instanceof Error ? err.message : '服务器内部错误';
  console.error('[api-error]', err);
  res.status(500).json({ statusCode: 500, message, error: 'Internal Server Error' });
}

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ statusCode: 404, message: '接口不存在', error: 'Not Found' });
}
