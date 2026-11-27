import 'dotenv/config';

function readMode(): 'deepseek' | 'demo' {
  return (process.env.AGENT_MODE ?? 'deepseek').toLowerCase() === 'demo' ? 'demo' : 'deepseek';
}

function readBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return !['0', 'false', 'off', 'no'].includes(value.toLowerCase());
}

function readInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

export type LlmProvider = 'deepseek' | 'ollama';
export type VectorStoreKind = 'local' | 'milvus';

function readLlmProvider(): LlmProvider {
  return (process.env.LLM_PROVIDER ?? 'deepseek').toLowerCase() === 'ollama' ? 'ollama' : 'deepseek';
}

function readVectorStore(): VectorStoreKind {
  return (process.env.VECTOR_STORE ?? 'local').toLowerCase() === 'milvus' ? 'milvus' : 'local';
}

export const config = {
  port: readInt(process.env.PORT, 3300, 1, 65535),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5180',
  jwtSecret: process.env.JWT_SECRET ?? 'campus-agent-dev-secret',
  cookieName: 'campus_session',
  sessionHours: 8,
  agentMode: readMode(),
  llm: {
    /** 实际调用的大模型提供方，ollama 失败时按 fallback 回退 DeepSeek。 */
    provider: readLlmProvider(),
    fallback: readBool(process.env.LLM_FALLBACK, true),
    review: readBool(process.env.AGENT_REVIEW, true),
    retries: readInt(process.env.AGENT_RETRIES, 2, 1, 5),
  },
  deepseek: {
    baseUrl: (process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').replace(/\/+$/, ''),
    apiKey: process.env.DEEPSEEK_API_KEY ?? '',
    model: process.env.DEEPSEEK_MODEL ?? 'deepseek-chat',
    timeoutMs: readInt(process.env.DEEPSEEK_TIMEOUT_MS, 60000, 5000, 180000),
  },
  ollama: {
    baseUrl: (process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434').replace(/\/+$/, ''),
    model: process.env.OLLAMA_MODEL ?? 'qwen2.5:3b',
    timeoutMs: readInt(process.env.OLLAMA_TIMEOUT_MS, 120000, 5000, 300000),
  },
  vector: {
    /** local 使用 SQLite JSON 向量；milvus 使用独立向量库，失败自动回退 local。 */
    store: readVectorStore(),
    dimension: readInt(process.env.VECTOR_DIMENSION, 512, 64, 4096),
    rerank: readBool(process.env.RAG_RERANK, true),
    milvus: {
      url: (process.env.MILVUS_URL ?? 'http://localhost:19530').replace(/\/+$/, ''),
      token: process.env.MILVUS_TOKEN ?? '',
      collection: process.env.MILVUS_COLLECTION ?? 'campus_knowledge',
      timeoutMs: readInt(process.env.MILVUS_TIMEOUT_MS, 5000, 500, 60000),
    },
  },
  redis: {
    url: process.env.REDIS_URL ?? '',
  },
  payment: {
    /** 模拟支付通道的签名密钥，生产环境替换为真实渠道密钥。 */
    secret: process.env.PAYMENT_SECRET ?? 'campus-payment-dev-secret',
    provider: (process.env.PAYMENT_PROVIDER ?? 'MOCK').toUpperCase(),
    /** 收银台链接有效期 */
    orderTtlMinutes: readInt(process.env.PAYMENT_ORDER_TTL_MINUTES, 15, 1, 120),
  },
  laundry: {
    openHour: readInt(process.env.LAUNDRY_OPEN_HOUR, 8, 0, 23),
    closeHour: readInt(process.env.LAUNDRY_CLOSE_HOUR, 22, 1, 24),
  },
  db: {
    provider: (process.env.DB_PROVIDER ?? 'sqlite').toLowerCase() === 'postgres' ? 'postgresql' : 'sqlite',
  },
  maxRounds: 6,
  maxToolCalls: 10,
  historyLimit: 12,
  memoryLimit: 30,
} as const;
