/**
 * 切换 Prisma 数据库提供方。
 *
 * 用法：
 *   node scripts/set-db-provider.mjs sqlite
 *   node scripts/set-db-provider.mjs postgres
 *   node scripts/set-db-provider.mjs postgres --keep-url   # 只改 schema，不改 .env
 *
 * 说明：
 * - schema.prisma 由 schema.template.prisma 生成，模板中占位符为 __DB_PROVIDER__。
 * - 默认 SQLite，保证 npm run dev 零依赖可跑；切换 PostgreSQL 前请先启动 docker compose up -d postgres。
 * - 切换后需要重新生成客户端并推送表结构：
 *     npm run db:push -w server && npm run db:seed -w server
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TARGETS = {
  sqlite: {
    provider: 'sqlite',
    url: 'file:./dev.db',
    label: 'SQLite（零依赖默认）',
  },
  postgres: {
    provider: 'postgresql',
    url: process.env.POSTGRES_URL ?? 'postgresql://campus:campus123@localhost:55432/campus?schema=public',
    label: 'PostgreSQL 16',
  },
  postgresql: {
    provider: 'postgresql',
    url: process.env.POSTGRES_URL ?? 'postgresql://campus:campus123@localhost:55432/campus?schema=public',
    label: 'PostgreSQL 16',
  },
};

const args = process.argv.slice(2);
const keepUrl = args.includes('--keep-url');
const requested = (args.find((arg) => !arg.startsWith('--')) ?? process.env.DB_PROVIDER ?? 'sqlite').toLowerCase();
const target = TARGETS[requested];

if (!target) {
  console.error(`[db] 不支持的数据库：${requested}，可选 sqlite | postgres`);
  process.exit(1);
}

const templatePath = resolve(serverRoot, 'prisma/schema.template.prisma');
if (!existsSync(templatePath)) {
  console.error(`[db] 缺少模板文件：${templatePath}`);
  process.exit(1);
}

const template = readFileSync(templatePath, 'utf8');
const schema = template.replaceAll('__DB_PROVIDER__', target.provider);
writeFileSync(resolve(serverRoot, 'prisma/schema.prisma'), schema, 'utf8');
console.log(`[db] 已生成 prisma/schema.prisma → provider = ${target.provider}`);

if (!keepUrl) {
  const envPath = resolve(serverRoot, '.env');
  const providerKey = target.provider === 'postgresql' ? 'postgres' : 'sqlite';
  const setLine = (env, key, value) => {
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    return pattern.test(env) ? env.replace(pattern, `${key}=${value}`) : `${env.trimEnd()}\n${key}=${value}\n`;
  };

  if (existsSync(envPath)) {
    let env = readFileSync(envPath, 'utf8');
    env = setLine(env, 'DATABASE_URL', `"${target.url}"`);
    env = setLine(env, 'DB_PROVIDER', providerKey);
    writeFileSync(envPath, env, 'utf8');
    console.log(`[db] 已更新 .env：DATABASE_URL=${target.url}，DB_PROVIDER=${providerKey}`);
  } else {
    console.log(`[db] 未找到 .env，请手动设置 DATABASE_URL="${target.url}" 和 DB_PROVIDER=${providerKey}`);
  }
}

console.log(`[db] 当前数据库：${target.label}`);
console.log('[db] 下一步：npm run db:push -w server && npm run db:seed -w server');
