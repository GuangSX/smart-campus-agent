/**
 * 重新索引：为所有知识文档生成（或重新生成）embedding 向量，并同步到当前向量库。
 * 用法：npx tsx src/reindex.ts
 */
import { prisma } from './db';
import { invalidateKnowledgeCache } from './knowledge';
import { embed, vectorToJson } from './rag';
import { syncVectorsFromDb } from './vector';

async function main() {
  const docs = await prisma.knowledge.findMany();
  console.log(`共 ${docs.length} 篇知识，开始生成 embedding...`);

  let ok = 0;
  let fail = 0;
  for (const doc of docs) {
    try {
      const vec = await embed(`${doc.title} ${doc.category} ${doc.content}`);
      await prisma.knowledge.update({
        where: { id: doc.id },
        data: { embedding: vectorToJson(vec) },
      });
      ok += 1;
      console.log(`  ✓ ${doc.title} (${vec.length} 维)`);
    } catch (err) {
      fail += 1;
      console.error(`  ✗ ${doc.title}: ${(err as Error).message}`);
    }
  }

  console.log(`embedding 完成：成功 ${ok}，失败 ${fail}`);
  await invalidateKnowledgeCache();

  const sync = await syncVectorsFromDb();
  console.log(
    `向量同步：${sync.store} 写入 ${sync.synced} 条，跳过 ${sync.skipped} 条${sync.error ? `，错误：${sync.error}` : ''}`,
  );

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
