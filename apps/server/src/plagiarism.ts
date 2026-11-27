/**
 * 论文查重核心算法
 *
 * 三层策略：
 *   1) SimHash 精确近重复（n-gram 指纹，Jaccard 相似度）—— 捕获一字不差抄段落
 *   2) 向量语义相似度 —— 用 transformers.js 本地 embedding，捕获改写/同义替换
 *   3) n-gram 覆盖度 —— 补充对"改写但词序接近"场景的召回
 *
 * 三份结果融合为最终分数：
 *   duplicateRate = max(simHashTopK, vectorTopK, ngramTopK) 的加权平均
 *   topMatches    = 重复来源摘要（匹配到的其他论文 chunk）
 *   highlightRanges = 被标记为重复的片段位置列表
 */

import { embed, cosineSimilarity } from './rag';

export type Chunk = {
  text: string;
  start: number; // 在全文中的字节偏移
  end: number;
  embedding?: number[];
  simhash?: bigint;
};

export type Match = {
  text: string;
  score: number; // 0~1
  sourceTitle: string;
  sourcePaperId: string;
  sourceChunkIndex: number;
  sourceChunkText: string;
  range: { start: number; end: number };
};

export type CheckReport = {
  overallScore: number;     // 1 - duplicateRate，越高越好
  duplicateRate: number;    // 0~1
  topMatches: Match[];
  highlightRanges: Array<{ start: number; end: number; text: string; score: number }>;
  chunkCount: number;
};

// --- 文本切分 ---

export function splitIntoChunks(text: string, maxChars = 200, overlap = 40): Chunk[] {
  if (!text || text.trim().length === 0) return [];

  const normalized = text.replace(/\r\n?/g, '\n');
  // 优先按段落 → 段落太长按句子 → 句子太长硬切
  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: Chunk[] = [];
  let offset = 0;

  for (const para of paragraphs) {
    if (para.trim().length === 0) {
      offset += para.length + 2;
      continue;
    }
    if (para.length <= maxChars) {
      chunks.push({ text: para, start: offset, end: offset + para.length });
      offset += para.length + 2;
      continue;
    }
    // 段落太长 → 按句子切
    const sentences = para.match(/[^。！？!?\.\n]+[。！？!?\.]?/g) ?? [para];
    let buf = '';
    let bufStart = offset;
    for (const sent of sentences) {
      if ((buf + sent).length <= maxChars) {
        buf += sent;
      } else {
        if (buf.length > 0) {
          chunks.push({ text: buf, start: bufStart, end: bufStart + buf.length });
        }
        if (sent.length > maxChars) {
          // 句子太长硬切
          for (let i = 0; i < sent.length; i += maxChars - overlap) {
            const piece = sent.slice(i, i + maxChars);
            chunks.push({ text: piece, start: bufStart + i, end: bufStart + i + piece.length });
          }
          buf = '';
        } else {
          buf = sent;
          bufStart = offset + para.indexOf(sent);
        }
      }
    }
    if (buf.length > 0) {
      chunks.push({ text: buf, start: bufStart, end: bufStart + buf.length });
    }
    offset += para.length + 2;
  }

  // 去掉首尾空白导致的空 chunk
  return chunks.filter((c) => c.text.trim().length > 20);
}

// --- n-gram ---

function extractNGrams(text: string, n = 3): Set<string> {
  const grams = new Set<string>();
  const clean = text.replace(/\s+/g, '').replace(/[，。！？、；：""''（）\.,!?;:()]/g, '');
  for (let i = 0; i <= clean.length - n; i += 1) {
    grams.add(clean.slice(i, i + n));
  }
  return grams;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  // 遍历较小集合
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) inter += 1;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

// --- SimHash ---

function hashString(str: string, seed = 0): bigint {
  // FNV-1a 64-bit
  const FNV_OFFSET = 14695981039346656037n;
  const FNV_PRIME = 1099511628211n;
  const MOD = 1n << 64n;
  let hash = FNV_OFFSET + BigInt(seed);
  for (let i = 0; i < str.length; i += 1) {
    hash ^= BigInt(str.charCodeAt(i));
    hash = (hash * FNV_PRIME) % MOD;
  }
  return hash;
}

function computeSimHash(text: string, n = 3, bits = 64): bigint {
  const weights = new Map<bigint, number>();
  const grams = extractNGrams(text, n);
  for (const gram of grams) {
    const h = hashString(gram);
    weights.set(h, (weights.get(h) ?? 0) + 1);
  }
  let fingerprint = 0n;
  const one = 1n;
  const zero = 0n;
  for (let i = 0; i < bits; i += 1) {
    let sum = 0;
    const mask = one << BigInt(i);
    for (const [h, w] of weights) {
      if ((h & mask) !== zero) sum += w;
      else sum -= w;
    }
    if (sum > 0) fingerprint |= one << BigInt(i);
  }
  return fingerprint;
}

function hammingDistance(a: bigint, b: bigint): number {
  let x = a ^ b;
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

function simHashSimilarity(a: bigint, b: bigint, bits = 64): number {
  const dist = hammingDistance(a, b);
  return 1 - dist / bits;
}

/**
 * 扣除基线后重新拉伸：无关文本的相似度会被压到 0 附近，
 * 真实重复仍保持接近 1，从而扩大两类样本的区分度。
 */
function rescale(value: number, baseline: number): number {
  if (value <= baseline) return 0;
  return Math.min(1, (value - baseline) / (1 - baseline));
}

/** SimHash 随机指纹的期望相似度约为 0.5，需扣除此基线。 */
const SIMHASH_BASELINE = 0.5;
/** bge-small-zh 对无关中文文本的余弦相似度基线约为 0.55，需扣除此基线。 */
const VECTOR_BASELINE = 0.55;
/** n-gram 重合度低于该值视为无实质重叠，SimHash 不计入。 */
const NGRAM_GATE = 0.05;

// --- 主查重流程 ---

export async function runPlagiarismCheck(params: {
  targetText: string;
  sourcePool: Array<{ paperId: string; title: string; text: string }>;
  topK?: number;
  vectorWeight?: number;
  simHashWeight?: number;
  ngramWeight?: number;
}): Promise<CheckReport> {
  const {
    targetText,
    sourcePool,
    topK = 5,
    vectorWeight = 0.5,
    simHashWeight = 0.3,
    ngramWeight = 0.2,
  } = params;

  const start = Date.now();
  const targetChunks = splitIntoChunks(targetText);
  const sourceChunks: Array<{ paperId: string; title: string; chunk: Chunk }> = [];
  for (const src of sourcePool) {
    const cs = splitIntoChunks(src.text);
    for (const c of cs) sourceChunks.push({ paperId: src.paperId, title: src.title, chunk: c });
  }

  // 1) SimHash & n-gram（无依赖，瞬间完成）
  for (const c of targetChunks) c.simhash = computeSimHash(c.text);
  for (const sc of sourceChunks) sc.chunk.simhash = computeSimHash(sc.chunk.text);

  const targetGrams = targetChunks.map((c) => extractNGrams(c.text));
  const sourceGrams = sourceChunks.map((sc) => extractNGrams(sc.chunk.text));

  // 2) Embedding（本地 transformers.js，首次调用会下载模型约 40MB）
  try {
    const allChunkTexts = [...targetChunks.map((c) => c.text), ...sourceChunks.map((sc) => sc.chunk.text)];
    const embeddings: number[][] = [];
    for (const text of allChunkTexts) {
      embeddings.push(await embed(text));
    }
    let idx = 0;
    for (const c of targetChunks) c.embedding = embeddings[idx++];
    for (const sc of sourceChunks) sc.chunk.embedding = embeddings[idx++];
  } catch (err) {
    // embedding 失败不阻塞，降级只用 simhash + ngram
    console.warn('[plagiarism] embedding failed, falling back:', err);
  }

  // 3) 每个 target chunk 找最相似的 source chunk
  const matches: Array<{
    targetIdx: number;
    sourceIdx: number;
    simHash: number;
    ngram: number;
    vector: number;
    final: number;
  }> = [];

  for (let ti = 0; ti < targetChunks.length; ti += 1) {
    const t = targetChunks[ti];
    let best = 0;
    let bestScore = -1;
    for (let si = 0; si < sourceChunks.length; si += 1) {
      const s = sourceChunks[si];
      const simH = simHashSimilarity(t.simhash!, s.chunk.simhash!);
      const ng = jaccard(targetGrams[ti], sourceGrams[si]);
      const vec =
        t.embedding && s.chunk.embedding
          ? cosineSimilarity(t.embedding, s.chunk.embedding)
          : 0;
      const hasVec = t.embedding && s.chunk.embedding;
      // 各分量先扣除随机/语义基线，再按可用权重归一化，避免无关文本被抬到 50% 以上
      const parts: Array<{ weight: number; value: number }> = [
        { weight: ngramWeight, value: ng },
        { weight: simHashWeight, value: ng >= NGRAM_GATE ? rescale(simH, SIMHASH_BASELINE) : 0 },
      ];
      if (hasVec) parts.push({ weight: vectorWeight, value: rescale(vec, VECTOR_BASELINE) });
      const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0);
      const final = totalWeight > 0 ? parts.reduce((sum, part) => sum + part.weight * part.value, 0) / totalWeight : 0;
      if (final > bestScore) {
        bestScore = final;
        best = si;
      }
    }
    matches.push({ targetIdx: ti, sourceIdx: best, simHash: 0, ngram: 0, vector: 0, final: bestScore });
  }

  // 4) 加权融合后取 topK 做报告
  const sorted = matches
    .map((m) => {
      const tChunk = targetChunks[m.targetIdx];
      const sChunk = sourceChunks[m.sourceIdx];
      return {
        ...m,
        targetText: tChunk.text,
        targetRange: { start: tChunk.start, end: tChunk.end },
        sourceText: sChunk.chunk.text,
        sourceTitle: sChunk.title,
        sourcePaperId: sChunk.paperId,
      };
    })
    .sort((a, b) => b.final - a.final);

  const highlightRanges = sorted
    .filter((m) => m.final >= 0.55) // 阈值：55% 以上认为"高度疑似重复"
    .map((m) => ({
      start: m.targetRange.start,
      end: m.targetRange.end,
      text: m.targetText,
      score: Math.round(m.final * 100) / 100,
    }));

  // 合并相邻/重叠的 highlight 区间
  const merged = mergeRanges(highlightRanges);

  // 5) 重复率 = 被标记为重复的字符数 / 总字符数
  const totalChars = targetChunks.reduce((s, c) => s + c.text.length, 0);
  const dupChars = merged.reduce((s, r) => s + (r.end - r.start), 0);
  const duplicateRate = totalChars > 0 ? Math.min(1, dupChars / totalChars) : 0;

  const topMatches = sorted.slice(0, topK).map((m) => ({
    text: m.targetText.length > 80 ? `${m.targetText.slice(0, 80)}…` : m.targetText,
    fullText: m.targetText,
    score: Math.round(m.final * 1000) / 1000,
    sourceTitle: m.sourceTitle,
    sourcePaperId: m.sourcePaperId,
    sourceChunkIndex: m.sourceIdx,
    sourceChunkText: m.sourceText,
    range: m.targetRange,
  }));

  return {
    overallScore: Math.round((1 - duplicateRate) * 1000) / 1000,
    duplicateRate: Math.round(duplicateRate * 1000) / 1000,
    topMatches,
    highlightRanges: merged,
    chunkCount: targetChunks.length,
  };
}

function mergeRanges(
  ranges: Array<{ start: number; end: number; text: string; score: number }>,
): Array<{ start: number; end: number; text: string; score: number }> {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: Array<{ start: number; end: number; text: string; score: number }> = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end + 10) {
      last.end = Math.max(last.end, cur.end);
      last.score = Math.max(last.score, cur.score);
    } else {
      out.push(cur);
    }
  }
  return out;
}

export function countChineseWords(text: string): number {
  // 简单估算：中文字符 + 英文单词
  const chinese = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const english = (text.match(/[A-Za-z]+/g) ?? []).length;
  return chinese + english;
}
