import { ChatOllama } from '@langchain/ollama';
import { config } from '../config';
import { ApiError } from '../http';
import { recordLlmCall } from '../metrics';
import { buildLangChainTools, fromAIMessage, toLangChainMessages } from './bridge';
import type { ChatMessage, ChatProviderResult } from './types';

function createModel() {
  return new ChatOllama({
    baseUrl: config.ollama.baseUrl,
    model: config.ollama.model,
    temperature: 0.2,
  });
}

export async function chatOllama(
  messages: ChatMessage[],
  toolNames: string[],
): Promise<ChatProviderResult> {
  try {
    const model = createModel();
    const tools = buildLangChainTools(toolNames);
    const runnable = tools.length > 0 ? model.bindTools(tools) : model;
    const ai = await runnable.invoke(toLangChainMessages(messages));
    const result = fromAIMessage(ai, 'ollama', config.ollama.model);
    recordLlmCall({ provider: 'ollama', ok: true, tokens: result.usageTokens });
    return result;
  } catch (error) {
    recordLlmCall({ provider: 'ollama', ok: false, tokens: 0 });
    if (error instanceof ApiError) throw error;
    const message = error instanceof Error ? error.message : '网络错误';
    if (/404|not found/i.test(message)) {
      throw new ApiError(
        502,
        `Ollama 中未找到模型「${config.ollama.model}」，请先执行 ollama pull ${config.ollama.model}`,
      );
    }
    throw new ApiError(
      502,
      `无法连接 Ollama（${message}）。请确认已执行 ollama serve，且模型 ${config.ollama.model} 已下载。`,
    );
  }
}

/** 探测 Ollama 是否在线（GET /api/tags），供系统状态页使用。 */
export async function probeOllama(): Promise<{ reachable: boolean; models: string[]; latencyMs: number; error?: string }> {
  const started = Date.now();
  try {
    const response = await fetch(`${config.ollama.baseUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!response.ok) {
      return { reachable: false, models: [], latencyMs: Date.now() - started, error: `HTTP ${response.status}` };
    }
    const data = (await response.json()) as { models?: Array<{ name?: string }> };
    return {
      reachable: true,
      models: (data.models ?? []).map((item) => item.name ?? '').filter(Boolean),
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      reachable: false,
      models: [],
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : '连接失败',
    };
  }
}
