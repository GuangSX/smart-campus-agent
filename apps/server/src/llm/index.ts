import { config, type LlmProvider } from '../config';
import { chatDeepSeek } from './deepseek';
import { chatOllama, probeOllama } from './ollama';
import type { ChatMessage, ChatProviderResult } from './types';

export type { ChatMessage, ChatProviderResult, ChatToolCall } from './types';

/**
 * 统一大模型入口（LangChain 实现）：
 * - LLM_PROVIDER=deepseek（默认）通过 ChatOpenAI 调用 DeepSeek；
 * - LLM_PROVIDER=ollama 时通过 ChatOllama 优先调用本地模型，失败且 LLM_FALLBACK=true 自动回退 DeepSeek；
 * - 工具以 DynamicStructuredTool 形式 bindTools，返回值带 provider / degraded，写入 Run 便于审计。
 */
export async function chatWithTools(
  messages: ChatMessage[],
  toolNames: string[],
): Promise<ChatProviderResult & { degraded: boolean; fallbackReason?: string }> {
  if (config.llm.provider === 'ollama') {
    try {
      return { ...(await chatOllama(messages, toolNames)), degraded: false };
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误';
      if (!config.llm.fallback) throw error;
      console.warn(`[llm] Ollama 调用失败，回退 DeepSeek：${reason}`);
      const result = await chatDeepSeek(messages, toolNames);
      return { ...result, degraded: true, fallbackReason: reason };
    }
  }
  return { ...(await chatDeepSeek(messages, toolNames)), degraded: false };
}

export function activeLlmInfo() {
  const provider: LlmProvider = config.llm.provider;
  const ollama = config.ollama;
  const deepseek = config.deepseek;

  return {
    provider,
    model: provider === 'ollama' ? ollama.model : deepseek.model,
    baseHost: provider === 'ollama' ? safeHost(ollama.baseUrl) : safeHost(deepseek.baseUrl),
    baseUrl: provider === 'ollama' ? ollama.baseUrl : deepseek.baseUrl,
    keyConfigured: Boolean(deepseek.apiKey),
    fallback: config.llm.fallback,
    review: config.llm.review,
    retries: config.llm.retries,
    timeoutMs: provider === 'ollama' ? ollama.timeoutMs : deepseek.timeoutMs,
    ollamaUrl: ollama.baseUrl,
    ollamaModel: ollama.model,
    deepseekModel: deepseek.model,
  };
}

export function modelLabel(): string {
  if (config.agentMode === 'demo') return '规则演示';
  return config.llm.provider === 'ollama' ? `ollama/${config.ollama.model}` : `deepseek/${config.deepseek.model}`;
}

/** 系统状态页使用：Ollama 会真实探测，DeepSeek 只检查密钥配置，避免额外计费。 */
export async function probeLlm() {
  const info = activeLlmInfo();
  if (config.llm.provider === 'ollama') {
    const probe = await probeOllama();
    return {
      ...info,
      reachable: probe.reachable,
      latencyMs: probe.latencyMs,
      models: probe.models,
      error: probe.error,
    };
  }
  return {
    ...info,
    reachable: info.keyConfigured,
    latencyMs: 0,
    models: [info.deepseekModel],
    error: info.keyConfigured ? undefined : '未配置 DEEPSEEK_API_KEY',
  };
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
