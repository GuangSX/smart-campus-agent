import { Router } from 'express';
import { writeFile, mkdir, readFile, unlink } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pdfParse from 'pdf-parse';
import { prisma } from '../db';
import { currentUser } from '../auth';
import { ApiError } from '../http';
import { runPlagiarismCheck, countChineseWords, splitIntoChunks } from '../plagiarism';

const router = Router();

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const STORAGE_DIR = join(__dirname, '..', 'storage', 'papers');
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB

async function ensureStorage() {
  await mkdir(STORAGE_DIR, { recursive: true });
}

async function extractText(buffer: Buffer, filename: string): Promise<string> {
  const ext = extname(filename).toLowerCase();
  if (ext === '.pdf') {
    const result = await pdfParse(buffer);
    return result.text;
  }
  if (ext === '.txt' || ext === '.md' || ext === '.json') {
    return buffer.toString('utf-8');
  }
  if (ext === '.docx') {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }
  if (ext === '.doc') {
    const { default: WordExtractor } = await import('word-extractor');
    const extractor = new WordExtractor();
    const document = await extractor.extract(buffer);
    return document.getBody();
  }
  throw new ApiError(
    400,
    `暂不支持的文件类型：${ext || '未知'}。请上传 PDF / Word（.doc/.docx）/ TXT / Markdown。`,
  );
}

// --- 论文列表 / 详情 / 删除 ---

router.get('/papers', async (req, res) => {
  const user = currentUser(req);
  const where = user.role === 'admin' ? {} : { userId: user.id };
  const papers = await prisma.paper.findMany({
    where,
    include: {
      records: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({
    items: papers.map((p) => ({
      id: p.id,
      title: p.title,
      author: p.author,
      filename: p.filename,
      fileSize: p.fileSize,
      wordCount: p.wordCount,
      chunks: p.chunks,
      summary: p.summary,
      createdAt: p.createdAt,
      lastCheck: p.records[0]
        ? {
            id: p.records[0].id,
            status: p.records[0].status,
            duplicateRate: p.records[0].duplicateRate,
            overallScore: p.records[0].overallScore,
            createdAt: p.records[0].createdAt,
          }
        : null,
    })),
  });
});

router.get('/papers/:id', async (req, res) => {
  const user = currentUser(req);
  const paper = await prisma.paper.findUnique({ where: { id: String(req.params.id) } });
  if (!paper) throw new ApiError(404, '论文不存在');
  if (user.role !== 'admin' && paper.userId !== user.id) throw new ApiError(403, '无权访问');
  res.json({
    id: paper.id,
    title: paper.title,
    author: paper.author,
    filename: paper.filename,
    fileSize: paper.fileSize,
    wordCount: paper.wordCount,
    summary: paper.summary,
    chunks: paper.chunks,
    createdAt: paper.createdAt,
  });
});

router.delete('/papers/:id', async (req, res) => {
  const user = currentUser(req);
  const paper = await prisma.paper.findUnique({ where: { id: String(req.params.id) } });
  if (!paper) throw new ApiError(404, '论文不存在');
  if (user.role !== 'admin' && paper.userId !== user.id) throw new ApiError(403, '无权删除');

  await prisma.$transaction([
    prisma.plagiarismCheck.deleteMany({ where: { paperId: paper.id } }),
    prisma.paper.delete({ where: { id: paper.id } }),
  ]);
  try {
    await unlink(paper.filePath);
  } catch {
    // 文件可能已不存在
  }
  res.json({ ok: true });
});

// --- 上传论文（multipart） ---

router.post('/papers', async (req, res) => {
  const user = currentUser(req);

  // 手动解析 multipart：express 默认不处理，用原生 busboy 太重。
  // 这里约定前端用 text/plain body 发送 base64 内容 + 元数据 JSON。
  const body = req.body as any;
  const filename: string = body.filename ?? '';
  const title: string = body.title ?? filename.replace(/\.[^.]+$/, '');
  const author: string = body.author ?? user.name;
  const base64: string = body.base64 ?? body.content ?? '';
  const summary: string = body.summary ?? '';

  if (!filename || !base64) {
    throw new ApiError(400, '缺少 filename 或文件内容（base64）');
  }

  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length > MAX_FILE_SIZE) {
    throw new ApiError(400, `文件过大（${(buffer.length / 1024 / 1024).toFixed(1)} MB），上限 15 MB`);
  }

  const text = await extractText(buffer, filename);
  if (text.trim().length < 50) {
    throw new ApiError(400, '解析后的文本过少，可能文件为空或格式不支持');
  }

  await ensureStorage();
  const paperId = await (async () => {
    // 用 prisma 先生成 id
    const draft = await prisma.paper.create({
      data: {
        userId: user.id,
        title,
        author,
        filename,
        filePath: '/tmp/placeholder',
        fileSize: buffer.length,
        wordCount: countChineseWords(text),
        summary,
        chunks: splitIntoChunks(text).length,
      },
    });
    return draft.id;
  })();

  const savePath = join(STORAGE_DIR, `${paperId}${extname(filename)}`);
  await writeFile(savePath, buffer);

  await prisma.paper.update({
    where: { id: paperId },
    data: { filePath: savePath },
  });

  res.status(201).json({
    id: paperId,
    title,
    author,
    filename,
    wordCount: countChineseWords(text),
    chunks: splitIntoChunks(text).length,
  });
});

// --- 触发查重 ---

router.post('/papers/:id/check', async (req, res) => {
  const user = currentUser(req);
  const paper = await prisma.paper.findUnique({ where: { id: String(req.params.id) } });
  if (!paper) throw new ApiError(404, '论文不存在');
  if (user.role !== 'admin' && paper.userId !== user.id) throw new ApiError(403, '无权查重');

  const startedAt = Date.now();
  const record = await prisma.plagiarismCheck.create({
    data: { paperId: paper.id, userId: user.id, status: 'processing' },
  });

  // 异步执行查重，不阻塞响应
  void (async () => {
    try {
      const buffer = await readFile(paper.filePath);
      const text = await extractText(buffer, paper.filename);

      // 语料库 = 所有其他论文 + 所有知识文档
      const others = await prisma.paper.findMany({
        where: { id: { not: paper.id } },
        select: { id: true, title: true, filePath: true, filename: true },
      });
      const knowledgeDocs = await prisma.knowledge.findMany({
        where: { enabled: true },
        select: { id: true, title: true, content: true },
        take: 100,
      });

      const sourcePool: Array<{ paperId: string; title: string; text: string }> = [];
      // 其他论文
      for (const p of others) {
        try {
          const buf = await readFile(p.filePath);
          const t = await extractText(buf, p.filename);
          if (t.trim().length > 50) {
            sourcePool.push({ paperId: p.id, title: `其他论文：${p.title}`, text: t });
          }
        } catch {
          // 跳过损坏的文件
        }
      }
      // 知识库（作为通用语料）
      for (const k of knowledgeDocs) {
        if (k.content.trim().length > 20) {
          sourcePool.push({ paperId: k.id, title: `知识：${k.title}`, text: k.content });
        }
      }

      const report = await runPlagiarismCheck({
        targetText: text,
        sourcePool,
        topK: 10,
      });

      await prisma.plagiarismCheck.update({
        where: { id: record.id },
        data: {
          status: 'done',
          overallScore: report.overallScore,
          duplicateRate: report.duplicateRate,
          topMatches: JSON.stringify(report.topMatches),
          highlightRanges: JSON.stringify(report.highlightRanges),
          durationMs: Date.now() - startedAt,
        },
      });
    } catch (err) {
      await prisma.plagiarismCheck.update({
        where: { id: record.id },
        data: {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : '未知错误',
          durationMs: Date.now() - startedAt,
        },
      });
    }
  })();

  res.status(202).json({ id: record.id, status: 'processing' });
});

// --- 查重记录列表 & 详情 ---

router.get('/checks', async (req, res) => {
  const user = currentUser(req);
  const where = user.role === 'admin' ? {} : { userId: user.id };
  const records = await prisma.plagiarismCheck.findMany({
    where,
    include: { paper: true },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({
    items: records.map((r) => ({
      id: r.id,
      paperId: r.paperId,
      paperTitle: r.paper.title,
      status: r.status,
      overallScore: r.overallScore,
      duplicateRate: r.duplicateRate,
      durationMs: r.durationMs,
      createdAt: r.createdAt,
    })),
  });
});

router.get('/checks/:id', async (req, res) => {
  const user = currentUser(req);
  const record = await prisma.plagiarismCheck.findUnique({
    where: { id: String(req.params.id) },
    include: { paper: true },
  });
  if (!record) throw new ApiError(404, '查重记录不存在');
  if (user.role !== 'admin' && record.userId !== user.id) throw new ApiError(403, '无权访问');

  // 为前端渲染高亮，同时返回完整文本
  let fullText = '';
  try {
    const buf = await readFile(record.paper.filePath);
    fullText = await extractText(buf, record.paper.filename);
  } catch {
    fullText = '';
  }

  res.json({
    id: record.id,
    paper: {
      id: record.paper.id,
      title: record.paper.title,
      author: record.paper.author,
      filename: record.paper.filename,
      wordCount: record.paper.wordCount,
    },
    status: record.status,
    overallScore: record.overallScore,
    duplicateRate: record.duplicateRate,
    durationMs: record.durationMs,
    errorMessage: record.errorMessage,
    topMatches: safeParse(record.topMatches) ?? [],
    highlightRanges: safeParse(record.highlightRanges) ?? [],
    fullText,
    createdAt: record.createdAt,
  });
});

function safeParse(json: string) {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export default router;
