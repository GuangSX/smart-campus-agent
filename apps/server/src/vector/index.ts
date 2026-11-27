import { config } from '../config';
import { prisma } from '../db';
import { embed, jsonToVector } from '../rag';
import { localStats, searchLocal, type VectorHit } from './local';
import { milvusStatus, searchMilvus, upsertMilvus, type MilvusDoc } from './milvus';

export type { VectorHit };

export type VectorSearchResult = {
  hits: VectorHit[];
  store: 'local' | 'milvus';
  degraded: boolean;
  error?: string;
};

/**
 * 向量检索统一入口：
 * - VECTOR_STORE=local：SQLite 内嵌向量；
 * - VECTOR_STORE=milvus：Milvus 优先，异常时自动回退本地索引并标记 degraded。
 */
export async function vectorSearch(queryVec: number[], limit: number): Promise<VectorSearchResult> {
  if (config.vector.store === 'milvus') {
    try {
      const hits = await searchMilvus(queryVec, limit);
      return { hits, store: 'milvus', degraded: false };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Milvus 检索失败';
      console.warn(`[vector] Milvus 检索失败，回退本地向量：${message}`);
      return { hits: await searchLocal(queryVec, limit), store: 'local', degraded: true, error: message };
    }
  }
  return { hits: await searchLocal(queryVec, limit), store: 'local', degraded: false };
}

export async function vectorStoreInfo() {
  const local = await localStats();

  if (config.vector.store === 'local') {
    return {
      store: 'local' as const,
      collection: 'SQLite(Knowledge.embedding)',
      dimension: config.vector.dimension,
      reachable: true,
      collectionExists: true,
      documents: local.total,
      embedded: local.embedded,
      degraded: false,
      note: 'SQLite 内嵌向量 + 内存余弦相似度',
      error: undefined as string | undefined,
    };
  }

  const status = await milvusStatus();
  return {
    store: 'milvus' as const,
    collection: config.vector.milvus.collection,
    dimension: config.vector.dimension,
    reachable: status.reachable,
    collectionExists: status.collectionExists,
    documents: local.total,
    embedded: local.embedded,
    degraded: !status.reachable,
    note: status.reachable ? 'Milvus 独立向量库' : 'Milvus 不可用，检索自动回退本地索引',
    error: status.error,
  };
}

/** 把数据库中的知识向量同步到 Milvus（本地模式仅返回统计）。 */
export async function syncVectorsFromDb(): Promise<{
  store: 'local' | 'milvus';
  synced: number;
  skipped: number;
  error?: string;
}> {
  if (config.vector.store === 'local') {
    const local = await localStats();
    return { store: 'local', synced: local.embedded, skipped: local.total - local.embedded };
  }

  const docs = await prisma.knowledge.findMany({ where: { enabled: true } });
  const payload: MilvusDoc[] = [];
  let skipped = 0;

  for (const doc of docs) {
    let vector = jsonToVector(doc.embedding ?? '');
    if (vector.length === 0) {
      try {
        vector = await embed(`${doc.title} ${doc.category} ${doc.content}`);
        await prisma.knowledge.update({
          where: { id: doc.id },
          data: { embedding: JSON.stringify(vector) },
        });
      } catch {
        skipped += 1;
        continue;
      }
    }
    if (vector.length !== config.vector.dimension) {
      skipped += 1;
      continue;
    }
    payload.push({
      id: doc.id,
      vector,
      title: doc.title,
      category: doc.category,
      content: doc.content,
      version: doc.version,
      enabled: doc.enabled,
    });
  }

  try {
    const synced = await upsertMilvus(payload);
    return { store: 'milvus', synced, skipped };
  } catch (error) {
    return {
      store: 'milvus',
      synced: 0,
      skipped,
      error: error instanceof Error ? error.message : 'Milvus 同步失败',
    };
  }
}
