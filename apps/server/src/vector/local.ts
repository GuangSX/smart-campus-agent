import { prisma } from '../db';
import { cosineSimilarity, jsonToVector } from '../rag';

export type VectorHit = { id: string; score: number };

/** 本地向量检索：从 Knowledge.embedding 读取向量并在内存计算余弦相似度。 */
export async function searchLocal(queryVec: number[], limit: number): Promise<VectorHit[]> {
  const docs = await prisma.knowledge.findMany({
    where: { enabled: true, embedding: { not: null } },
    select: { id: true, embedding: true },
  });

  return docs
    .map((doc) => ({ id: doc.id, score: cosineSimilarity(queryVec, jsonToVector(doc.embedding ?? '')) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function localStats() {
  const [total, embedded] = await Promise.all([
    prisma.knowledge.count({ where: { enabled: true } }),
    prisma.knowledge.count({ where: { enabled: true, embedding: { not: null } } }),
  ]);
  return { total, embedded };
}
