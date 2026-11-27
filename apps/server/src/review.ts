export type ReviewInput = {
  input: string;
  output: string;
  toolSteps: Array<{ tool: string; detail: string }>;
};

export type ReviewResult = {
  passed: boolean;
  score: number;
  issues: string[];
  checkedAt: string;
};

function parseResult(detail: string): { ok?: boolean; data?: any } {
  try {
    const parsed = JSON.parse(detail) as { result?: { ok?: boolean; data?: any } };
    return parsed.result ?? {};
  } catch {
    return {};
  }
}

/**
 * 审核器（Reviewer）：规则校验，不额外调用模型，避免成本与延迟。
 * 检查项：空回复、密钥泄露、业务意图未调用工具、知识引用缺版本、写入结果编号未复述、工具失败。
 */
export function reviewOutput(params: ReviewInput): ReviewResult {
  const issues: string[] = [];
  const output = params.output.trim();
  const businessIntent = /(课表|成绩|绩点|请假|报修|通知|公告|制度|规定|流程)/.test(params.input);

  if (!output) issues.push('回复为空');
  if (/(sk-[a-zA-Z0-9]{10,}|passwordHash|BEGIN PRIVATE KEY)/.test(output)) {
    issues.push('回复中疑似包含敏感凭据');
  }
  if (businessIntent && params.toolSteps.length === 0) {
    issues.push('业务问题未调用任何工具，存在编造风险');
  }
  if (output.includes('《') && !/》\s*v\d+/.test(output)) {
    issues.push('引用知识库文档但未标注版本号');
  }

  const writeSteps = params.toolSteps.filter((step) => step.tool.startsWith('create_'));
  for (const step of writeSteps) {
    const result = parseResult(step.detail);
    const number = result?.data?.number;
    if (result.ok && typeof number === 'string' && !output.includes(number)) {
      issues.push(`写入成功但回复未复述业务编号 ${number}`);
    }
  }

  const failedSteps = params.toolSteps.filter((step) => parseResult(step.detail).ok === false);
  if (failedSteps.length > 0) {
    issues.push(`存在 ${failedSteps.length} 次工具调用失败，回复需说明失败原因`);
  }

  const critical = issues.some((issue) => issue.includes('敏感凭据') || issue === '回复为空');
  const score = Math.max(0, 100 - issues.length * 15 - (critical ? 30 : 0));

  return {
    passed: issues.length === 0,
    score,
    issues,
    checkedAt: new Date().toISOString(),
  };
}
