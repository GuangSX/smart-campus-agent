import { createApp } from './app';
import { restoreInterruptedRuns } from './agent';
import { cacheInfo } from './cache';
import { config } from './config';
import { prisma } from './db';
import { getEmbedder } from './rag';
import { vectorStoreInfo } from './vector';

async function main() {
  await prisma.$connect();
  await restoreInterruptedRuns();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[api] 智慧校园智能体 API 已启动：http://localhost:${config.port}/api/v1`);
    console.log(
      `[api] 智能体模式：${config.agentMode}，LLM：${config.llm.provider}，向量库：${config.vector.store}`,
    );

    cacheInfo()
      .then((info) => console.log(`[cache] ${info.driver}：${info.note}`))
      .catch(() => undefined);

    vectorStoreInfo()
      .then((info) => {
        const state = info.reachable ? '可用' : `不可用（${info.error ?? '未知原因'}）`;
        console.log(`[vector] ${info.store} / ${info.collection}：${state}`);
      })
      .catch(() => undefined);

    // 后台预热 embedding 模型，不阻塞启动
    getEmbedder()
      .then(() => console.log('[rag] embedding 模型已加载（bge-small-zh-v1.5）'))
      .catch((err) => console.warn('[rag] embedding 模型加载失败，将降级为关键词检索：', err.message));
  });

  const shutdown = async () => {
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('[api] 启动失败', error);
  process.exit(1);
});
