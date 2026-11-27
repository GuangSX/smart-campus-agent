import { config } from '../config';
import type { VectorHit } from './local';

/**
 * Milvus REST v2 轻量客户端（不引入 SDK，避免额外依赖）。
 * 文档：https://milvus.io/api-reference/restful/v2.4.x/About.md
 */
type MilvusEnvelope<T> = { code?: number; message?: string; data?: T };

let collectionReady = false;

async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.vector.milvus.token) headers.Authorization = `Bearer ${config.vector.milvus.token}`;

  const response = await fetch(`${config.vector.milvus.url}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(config.vector.milvus.timeoutMs),
  });

  const text = await response.text();
  let payload: MilvusEnvelope<T> = {};
  try {
    payload = text ? (JSON.parse(text) as MilvusEnvelope<T>) : {};
  } catch {
    throw new Error(`Milvus 返回非 JSON 响应（HTTP ${response.status}）`);
  }

  if (!response.ok || (payload.code !== undefined && payload.code !== 0)) {
    throw new Error(`Milvus ${path} 失败：${payload.message ?? `HTTP ${response.status}`}`);
  }
  return payload.data as T;
}

async function hasCollection(): Promise<boolean> {
  const data = await call<{ has?: boolean }>('/v2/vectordb/collections/has', {
    collectionName: config.vector.milvus.collection,
  });
  return Boolean(data?.has);
}

async function createCollection() {
  // REST v2 的 quick setup：自动建索引（COSINE）并开启动态字段
  await call('/v2/vectordb/collections/create', {
    collectionName: config.vector.milvus.collection,
    dimension: config.vector.dimension,
    metricType: 'COSINE',
    primaryFieldName: 'id',
    vectorFieldName: 'vector',
    idType: 'VarChar',
    autoID: false,
    enableDynamicField: true,
    params: { max_length: '64' },
  });
}

async function loadCollection() {
  await call('/v2/vectordb/collections/load', { collectionName: config.vector.milvus.collection }).catch(
    () => undefined,
  );
}

export async function ensureCollection(): Promise<void> {
  if (collectionReady) return;
  if (!(await hasCollection())) {
    await createCollection();
    await loadCollection();
    console.log(`[vector] 已创建 Milvus collection：${config.vector.milvus.collection}`);
  } else {
    await loadCollection();
  }
  collectionReady = true;
}

export type MilvusDoc = {
  id: string;
  vector: number[];
  title: string;
  category: string;
  content: string;
  version: number;
  enabled: boolean;
};

/** 覆盖写入：先按 id 删除，再批量插入，保证重复同步不产生重复实体。 */
export async function upsertMilvus(docs: MilvusDoc[]): Promise<number> {
  if (docs.length === 0) return 0;
  await ensureCollection();

  for (let index = 0; index < docs.length; index += 50) {
    const batch = docs.slice(index, index + 50);
    const ids = batch.map((doc) => `"${doc.id}"`).join(', ');
    await call('/v2/vectordb/entities/delete', {
      collectionName: config.vector.milvus.collection,
      filter: `id in [${ids}]`,
    }).catch(() => undefined);

    await call('/v2/vectordb/entities/insert', {
      collectionName: config.vector.milvus.collection,
      data: batch.map((doc) => ({
        id: doc.id,
        vector: doc.vector,
        title: doc.title,
        category: doc.category,
        content: doc.content.slice(0, 2000),
        version: doc.version,
        enabled: doc.enabled,
      })),
    });
  }

  return docs.length;
}

export async function deleteMilvus(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await ensureCollection();
  const quoted = ids.map((id) => `"${id}"`).join(', ');
  await call('/v2/vectordb/entities/delete', {
    collectionName: config.vector.milvus.collection,
    filter: `id in [${quoted}]`,
  });
}

type MilvusSearchItem = {
  id?: string | number;
  distance?: number;
  score?: number;
  entity?: Record<string, unknown>;
};

export async function searchMilvus(queryVec: number[], limit: number): Promise<VectorHit[]> {
  await ensureCollection();
  const data = await call<MilvusSearchItem[] | MilvusSearchItem[][]>('/v2/vectordb/entities/search', {
    collectionName: config.vector.milvus.collection,
    data: [queryVec],
    annsField: 'vector',
    limit,
    outputFields: ['id', 'title', 'category', 'version'],
  });

  const items: MilvusSearchItem[] = Array.isArray(data?.[0]) ? (data as MilvusSearchItem[][])[0] : ((data ?? []) as MilvusSearchItem[]);

  return items
    .map((item) => ({
      id: String(item.id ?? item.entity?.id ?? ''),
      score: Number(item.distance ?? item.score ?? 0),
    }))
    .filter((hit) => hit.id && hit.score > 0);
}

export async function milvusStatus() {
  try {
    const exists = await hasCollection();
    return { reachable: true, collectionExists: exists, error: undefined as string | undefined };
  } catch (error) {
    return {
      reachable: false,
      collectionExists: false,
      error: error instanceof Error ? error.message : 'Milvus 连接失败',
    };
  }
}
