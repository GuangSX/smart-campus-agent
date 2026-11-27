/**
 * 查看 LangGraph 状态图。
 *
 *   npm run graph
 *
 * 1. 打印 Mermaid 源码（可粘贴到 mermaid.live 或支持 Mermaid 的 Markdown 预览中查看）；
 * 2. 尝试通过 mermaid.ink 渲染并输出 PNG 到仓库根目录 agent-graph.png（需要联网）。
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { agentGraphTopology } from '../src/agent';

const graph = agentGraphTopology().getGraph();
console.log(graph.drawMermaid({ withStyles: true }));

const pngPath = resolve(process.cwd(), '../../agent-graph.png');
try {
  const png = await graph.drawMermaidPng({ withStyles: true, backgroundColor: 'white' });
  await writeFile(pngPath, Buffer.from(await png.arrayBuffer()));
  console.log(`\nPNG 已输出：${pngPath}`);
} catch (error) {
  console.warn(`\nPNG 渲染失败（需联网访问 mermaid.ink）：${(error as Error).message}`);
}
