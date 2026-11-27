import { ChatOpenAI } from '@langchain/openai';
import { config } from '../config';
import { ApiError } from '../http';
import { recordLlmCall } from '../metrics';
import { buildLangChainTools, fromAIMessage, toLangChainMessages } from './bridge';
import type { ChatMessage, ChatProviderResult } from './types';

/** DeepSeek 走 OpenAI 兼容协议，由 LangChain ChatOpenAI 统一接入 */
function createModel() {
  return new ChatOpenAI({
    apiKey: config.deepseek.apiKey,
    model: config.deepseek.model,
    temperature: 0.2,
    maxTokens: 1200,
    timeout: config.deepseek.timeoutMs,
    maxRetries: Math.max(0, config.llm.retries - 1),
    configuration: { baseURL: config.deepseek.baseUrl },
  });
}

function mapError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const message = error instanceof Error ? error.message : '未知错误';
  const brief = message.replace(/\s+/g, ' ').slice(0, 200);
  if (brief.includes('401') || /api key|unauthorized/i.test(brief)) {
    return new ApiError(502, 'DeepSeek API Key 无效或已失效，请检查 apps/server/.env');
  }
  if (brief.includes('402') || /insufficient|balance/i.test(brief)) {
    return new ApiError(502, 'DeepSeek 账户余额不足，请充值后重试');
  }
  if (brief.includes('429') || /rate limit/i.test(brief)) {
    return new ApiError(502, 'DeepSeek 请求过于频繁，请稍后重试');
  }
  return new ApiError(502, `DeepSeek 调用失败：${brief || '未知错误'}`);
}

export async function chatDeepSeek(
  messages: ChatMessage[],
  toolNames: string[],
): Promise<ChatProviderResult> {
  if (!config.deepseek.apiKey) {
    throw new ApiError(500, '未配置 DEEPSEEK_API_KEY，无法调用真实模型。可将 AGENT_MODE 设为 demo 进行规则演示。');
  }

  try {
    const model = createModel();
    const tools = buildLangChainTools(toolNames);
    const runnable = tools.length > 0 ? model.bindTools(tools) : model;
    const ai = await runnable.invoke(toLangChainMessages(messages));
    const result = fromAIMessage(ai, 'deepseek', config.deepseek.model);
    recordLlmCall({ provider: 'deepseek', ok: true, tokens: result.usageTokens });
    return result;
  } catch (error) {
    recordLlmCall({ provider: 'deepseek', ok: false, tokens: 0 });
    throw mapError(error);
  }
}
