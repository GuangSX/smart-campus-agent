/**
 * 本地向量 RAG：使用 @xenova/transformers 跑 bge-small-zh-v1.5 中文 embedding 模型。
 * - 模型首次运行自动下载到本地缓存（约 100MB），后续走缓存。
 * - 向量存 SQLite（JSON 字符串），检索时在内存算余弦相似度。
 * - 提供 embed(text) 和 cosineSimilarity(a, b)。
 */

let embedderPromise: Promise<(text: string) => Promise<number[]>> | null = null;

async function loadEmbedder(): Promise<(text: string) => Promise<number[]>> {
  const { pipeline, env } = await import('@xenova/transformers');
  // 使用国内镜像加速模型下载（HuggingFace 直连可能超时）
  env.remoteHost = 'https://hf-mirror.com';
  // feature-extraction 对应 sentence-transformers 的 embedding 模式
  const extractor = await pipeline('feature-extraction', 'Xenova/bge-small-zh-v1.5', {
    quantized: true,
  });

  return async (text: string): Promise<number[]> => {
    // pooling: mean，输出 512 维向量
    const output = await extractor(text, { pooling: 'mean', normalize: true });
    const arr = output.tolist()[0] as number[];
    return arr;
  };
}

/** 获取 embedding 生成器（单例，首次调用加载模型）。 */
export function getEmbedder(): Promise<(text: string) => Promise<number[]>> {
  if (!embedderPromise) {
    embedderPromise = loadEmbedder();
  }
  return embedderPromise;
}

/** 生成单段文本的 embedding 向量。 */
export async function embed(text: string): Promise<number[]> {
  const embedder = await getEmbedder();
  return embedder(text);
}

/** 余弦相似度（输入已 normalize 时等同于点积）。 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** 把向量序列化为 JSON 字符串存数据库。 */
export function vectorToJson(vec: number[]): string {
  return JSON.stringify(vec);
}

/** 从 JSON 字符串解析向量。 */
export function jsonToVector(json: string): number[] {
  try {
    return JSON.parse(json) as number[];
  } catch {
    return [];
  }
}
