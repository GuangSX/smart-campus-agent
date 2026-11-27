import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { toolMap } from '../tools';
import type { ChatMessage, ChatProviderResult, ChatToolCall } from './types';

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === 'string') return block;
        if (block && typeof block === 'object' && 'text' in block) return String((block as { text?: unknown }).text ?? '');
        return '';
      })
      .join('');
  }
  return content == null ? '' : String(content);
}

/** 内部消息格式（OpenAI 风格）→ LangChain 消息对象 */
export function toLangChainMessages(messages: ChatMessage[]): BaseMessage[] {
  return messages.map((message) => {
    if (message.role === 'system') return new SystemMessage(message.content ?? '');
    if (message.role === 'user') return new HumanMessage(message.content ?? '');
    if (message.role === 'tool') {
      return new ToolMessage({
        content: message.content ?? '',
        tool_call_id: message.tool_call_id ?? '',
      });
    }

    return new AIMessage({
      content: message.content ?? '',
      tool_calls: (message.tool_calls ?? []).map((call) => ({
        id: call.id,
        name: call.function.name,
        args: parseArgs(call.function.arguments),
        type: 'tool_call' as const,
      })),
    });
  });
}

/** LangChain AIMessage → 内部统一结果，保持既有 Run 记录与工具确认逻辑不变 */
export function fromAIMessage(
  ai: AIMessage,
  provider: 'deepseek' | 'ollama',
  model: string,
): ChatProviderResult {
  const toolCalls: ChatToolCall[] = (ai.tool_calls ?? []).map((call, index) => ({
    id: call.id || `call_${Date.now()}_${index}`,
    type: 'function',
    function: {
      name: call.name,
      arguments: JSON.stringify(call.args ?? {}),
    },
  }));

  const usage = ai.usage_metadata;
  const legacyUsage = (ai.response_metadata as { tokenUsage?: { total_tokens?: number } } | undefined)?.tokenUsage;

  return {
    content: contentToText(ai.content) || null,
    toolCalls,
    usageTokens: Number(usage?.total_tokens ?? legacyUsage?.total_tokens ?? 0) || 0,
    provider,
    model,
  };
}

/**
 * 把校园业务工具注册为 LangChain DynamicStructuredTool。
 * 这里只用于 bindTools 生成函数签名；真正执行仍由 runTool 统一处理，
 * 以便保留高风险写入确认、审计与评测沙箱。
 */
export function buildLangChainTools(names: string[]): DynamicStructuredTool[] {
  return names.flatMap((name) => {
    const def = toolMap.get(name);
    if (!def) return [];
    return [
      new DynamicStructuredTool({
        name: def.name,
        description: def.description,
        schema: def.schema as never,
        func: async () => '该工具由智能体编排层统一执行',
      }),
    ];
  });
}
