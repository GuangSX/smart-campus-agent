import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config';
import { authenticate } from './auth';
import { errorHandler, notFound } from './http';
import { metricsMiddleware } from './metrics';
import authRoutes from './routes/auth';
import agentRoutes from './routes/agent';
import analyticsRoutes from './routes/analytics';
import campusRoutes from './routes/campus';
import miscRoutes, { publicRouter } from './routes/misc';
import papersRoutes from './routes/papers';
import extendedRoutes from './routes/extended';
import evalRoutes from './routes/eval';
import lifeRoutes, { lifePublicRouter } from './routes/life';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: config.webOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());
  app.use(metricsMiddleware);

  // 公开接口：登录、健康检查、支付回调
  app.use('/api/v1', authRoutes);
  app.use('/api/v1', publicRouter);
  app.use('/api/v1', lifePublicRouter);

  // 其余接口统一要求登录
  const protectedApi = express.Router();
  protectedApi.use(authenticate);
  protectedApi.use(agentRoutes);
  protectedApi.use(campusRoutes);
  protectedApi.use(analyticsRoutes);
  protectedApi.use(papersRoutes);
  protectedApi.use(extendedRoutes);
  protectedApi.use(evalRoutes);
  protectedApi.use(lifeRoutes);
  protectedApi.use(miscRoutes);
  app.use('/api/v1', protectedApi);

  app.use('/api', notFound);
  app.use(errorHandler);

  return app;
}
