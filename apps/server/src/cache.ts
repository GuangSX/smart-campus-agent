import { config } from './config';
import { recordCacheHit, setCacheDriver } from './metrics';

type Entry = { value: string; expiresAt: number };

const memory = new Map<string, Entry>();
let redisPromise: Promise<any | null> | null = null;
let driver: 'memory' | 'redis' = 'memory';
let redisError = '';

/** 尝试连接 Redis（可选依赖 ioredis）。未安装或未配置时使用进程内 TTL 缓存。 */
async function getRedis(): Promise<any | null> {
  if (!config.redis.url) return null;
  if (redisPromise) return redisPromise;

  redisPromise = (async () => {
    try {
      const moduleName = 'ioredis';
      const mod: any = await import(moduleName);
      const RedisCtor = mod.default ?? mod.Redis;
      const client = new RedisCtor(config.redis.url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
      });
      await client.connect();
      driver = 'redis';
      setCacheDriver('redis');
      console.log('[cache] Redis 已连接');
      return client;
    } catch (error) {
      redisError = error instanceof Error ? error.message : 'Redis 连接失败';
      driver = 'memory';
      setCacheDriver('memory');
      console.warn(`[cache] Redis 不可用，使用进程内缓存：${redisError}`);
      return null;
    }
  })();

  return redisPromise;
}

function readMemory(key: string): string | null {
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    memory.delete(key);
    return null;
  }
  return entry.value;
}

function sweep() {
  if (memory.size < 500) return;
  const now = Date.now();
  for (const [key, entry] of memory) {
    if (entry.expiresAt < now) memory.delete(key);
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const client = await getRedis();
  let raw: string | null = null;
  if (client) {
    raw = await client.get(key).catch(() => null);
  } else {
    raw = readMemory(key);
  }
  recordCacheHit(raw !== null);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  const raw = JSON.stringify(value);
  const client = await getRedis();
  if (client) {
    await client.set(key, raw, 'EX', ttlSeconds).catch(() => undefined);
    return;
  }
  sweep();
  memory.set(key, { value: raw, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function cacheDelPrefix(prefix: string): Promise<void> {
  const client = await getRedis();
  if (client) {
    try {
      const keys: string[] = await client.keys(`${prefix}*`);
      if (keys.length > 0) await client.del(...keys);
      return;
    } catch {
      // 忽略 Redis 异常，继续清理本地缓存
    }
  }
  for (const key of [...memory.keys()]) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
}

export async function cacheInfo() {
  const client = await getRedis();
  if (client) {
    const pong = await client.ping().catch(() => null);
    return {
      driver: 'redis',
      connected: pong === 'PONG',
      url: config.redis.url.replace(/\/\/[^@]*@/, '//***@'),
      note: 'Redis TTL 缓存',
    };
  }
  return {
    driver: 'memory',
    connected: true,
    url: '',
    note: config.redis.url
      ? `未启用 Redis（${redisError || '未安装 ioredis'}），已降级为进程内缓存`
      : '进程内 TTL 缓存（设置 REDIS_URL 并安装 ioredis 可切换 Redis）',
  };
}

export function cacheDriver() {
  return driver;
}
