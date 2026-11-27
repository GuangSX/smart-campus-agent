import { prisma } from './db';
import { cacheGet, cacheSet, cacheDelPrefix } from './cache';
import { embed } from './rag';
import { config } from './config';
import { vectorSearch } from './vector';

export type KnowledgeHit = {
  id: string;
  title: string;
  category: string;
  content: string;
  version: number;
  score: number;
  hybridScore?: number;
  vectorScore?: number;
  keywordScore?: number;
  rerankScore?: number;
};

export type KnowledgeSearchMeta = {
  retriever: 'hybrid+rerank' | 'hybrid' | 'keyword';
  store: 'local' | 'milvus';
  degraded: boolean;
  error?: string;
  candidates: number;
};

const STOP_WORDS = new Set(['请问', '我想', '一下', '怎么', '如何', '什么', '可以', '是否', '学校', '校园']);

function buildTerms(query: string): string[] {
  const cleaned = query.replace(/[，。！？、,.!?;；:：\s]/g, '');
  const terms = new Set<string>();

  for (const word of cleaned.match(/[a-zA-Z0-9]{2,}/g) ?? []) terms.add(word.toLowerCase());

  for (let i = 0; i < cleaned.length - 1; i += 1) {
    const pair = cleaned.slice(i, i + 2);
    if (/[\u4e00-\u9fa5]{2}/.test(pair) && !STOP_WORDS.has(pair)) terms.add(pair);
  }

  if (cleaned.length >= 2) terms.add(cleaned);
  return [...terms];
}

function keywordScore(query: string, doc: { title: string; category: string; content: string }): number {
  const terms = buildTerms(query);
  if (terms.length === 0) return 0;
  let score = 0;
  const title = doc.title.toLowerCase();
  const content = doc.content.toLowerCase();
  const category = doc.category.toLowerCase();
  for (const term of terms) {
    if (title.includes(term)) score += 4;
    if (category.includes(term)) score += 2;
    if (content.includes(term)) score += 1;
  }
  return score;
}

const VECTOR_WEIGHT = 0.7;
const KEYWORD_WEIGHT = 0.3;

/** 规则版 Rerank：在混合分数上叠加标题命中与查询词覆盖率，抑制“正文偶现关键词”的噪声。 */
function rerank(query: string, hits: KnowledgeHit[], limit: number): KnowledgeHit[] {
  const terms = buildTerms(query);
  if (terms.length === 0) return hits.slice(0, limit);

  const reranked = hits.map((hit) => {
    const title = hit.title.toLowerCase();
    const text = `${hit.title} ${hit.category} ${hit.content}`.toLowerCase();
    const coverage = terms.filter((term) => text.includes(term)).length / terms.length;
    const titleHit = terms.some((term) => title.includes(term)) ? 1 : 0;
    const rerankScore = 0.6 * hit.score + 0.25 * coverage + 0.15 * titleHit;
    return { ...hit, rerankScore: Math.round(rerankScore * 10000) / 10000 };
  });

  return reranked.sort((a, b) => (b.rerankScore ?? 0) - (a.rerankScore ?? 0)).slice(0, limit);
}

export async function searchKnowledgeWithMeta(
  query: string,
  limit = 3,
): Promise<{ hits: KnowledgeHit[]; meta: KnowledgeSearchMeta }> {
  const cacheKey = `kb:${limit}:${query}`;
  const cached = await cacheGet<{ hits: KnowledgeHit[]; meta: KnowledgeSearchMeta }>(cacheKey);
  if (cached) return cached;

  const docs = await prisma.knowledge.findMany({ where: { enabled: true } });

  let queryVec: number[] | null = null;
  try {
    queryVec = await embed(query);
  } catch {
    queryVec = null;
  }

  let vectorScores = new Map<string, number>();
  let store: 'local' | 'milvus' = 'local';
  let degraded = false;
  let vectorError: string | undefined;

  if (queryVec) {
    const result = await vectorSearch(queryVec, Math.max(limit * 3, 8));
    store = result.store;
    degraded = result.degraded;
    vectorError = result.error;
    vectorScores = new Map(result.hits.map((hit) => [hit.id, hit.score]));
  }

  const candidates: KnowledgeHit[] = [];
  for (const doc of docs) {
    const kwScore = keywordScore(query, doc);
    const kwNorm = Math.min(kwScore / 20, 1);
    const vecRaw = vectorScores.get(doc.id);
    // Milvus COSINE 可能返回负数，统一裁剪到 [0,1] 便于与关键词分数融合
    const vecScore = vecRaw === undefined ? undefined : Math.min(Math.max(vecRaw, 0), 1);

    const hybrid = vecScore !== undefined ? VECTOR_WEIGHT * vecScore + KEYWORD_WEIGHT * kwNorm : kwNorm;

    if (hybrid <= 0 && kwScore <= 0) continue;
    candidates.push({
      id: doc.id,
      title: doc.title,
      category: doc.category,
      content: doc.content,
      version: doc.version,
      score: hybrid,
      hybridScore: Math.round(hybrid * 10000) / 10000,
      ...(vecScore !== undefined ? { vectorScore: Math.round(vecScore * 10000) / 10000 } : {}),
      ...(kwScore > 0 ? { keywordScore: Math.round(kwNorm * 10000) / 10000 } : {}),
    });
  }

  const useRerank = config.vector.rerank && candidates.length > 0;
  const hits = useRerank
    ? rerank(query, candidates, limit)
    : candidates.sort((a, b) => b.score - a.score).slice(0, limit);

  const meta: KnowledgeSearchMeta = {
    retriever: queryVec ? (useRerank ? 'hybrid+rerank' : 'hybrid') : 'keyword',
    store,
    degraded,
    error: vectorError,
    candidates: candidates.length,
  };

  const payload = { hits, meta };
  // 只缓存非降级结果，避免 Milvus 短暂故障把降级结果固化
  if (!degraded) await cacheSet(cacheKey, payload, 60);
  return payload;
}

export async function searchKnowledge(query: string, limit = 3): Promise<KnowledgeHit[]> {
  const { hits } = await searchKnowledgeWithMeta(query, limit);
  return hits;
}

/** 知识库变更后清理检索缓存。 */
export async function invalidateKnowledgeCache() {
  await cacheDelPrefix('kb:');
}

export function formatKnowledgeSource(hit: KnowledgeHit) {
  return `《${hit.title}》v${hit.version}`;
}
