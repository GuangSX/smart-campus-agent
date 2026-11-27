export type IntentRoute = {
  tool: string;
  args: Record<string, unknown>;
  reason: string;
};

/** 政策/流程类问法：即使包含“请假/报修”也应走知识库，而不是查个人记录。 */
const POLICY_HINT = /(怎么|如何|流程|规定|政策|要求|材料|需要|标准|条件|多久|几天|几本|可以吗|能不能|是否允许)/;

/**
 * 规则意图路由：用于演示模式（AGENT_MODE=demo）与评测回归。
 * 真实模型模式下由 DeepSeek/Ollama 自主选择工具，这里只作为无模型兜底。
 */
export function routeIntent(raw: string): IntentRoute {
  const text = raw.replace(/\s+/g, '');

  if (/(学业预警|预警|挂科|不及格|学业风险|学业帮扶)/.test(text)) {
    return { tool: 'query_academic_warnings', args: {}, reason: '命中学业预警关键词' };
  }
  if (/(考试|补考|监考|考场)/.test(text) && !POLICY_HINT.test(text)) {
    return { tool: 'query_exam_schedule', args: {}, reason: '命中考试安排关键词' };
  }
  if (/(老师|教师)/.test(text) && /(办公室|联系方式|电话|邮箱|在哪)/.test(text)) {
    return { tool: 'query_teacher_info', args: {}, reason: '命中教师信息关键词' };
  }
  if (/(课表|上课|课程安排|几节课|什么课|哪些课|几门课|有课吗)/.test(text)) {
    return { tool: 'query_schedule', args: {}, reason: '命中课表关键词' };
  }
  if (/(成绩|分数|绩点)/.test(text)) {
    return { tool: 'query_grades', args: {}, reason: '命中成绩关键词' };
  }

  if (/(请假|销假)/.test(text) && POLICY_HINT.test(text)) {
    return { tool: 'search_campus_knowledge', args: { query: raw }, reason: '请假流程咨询' };
  }
  if (/(报修|维修|工单)/.test(text) && POLICY_HINT.test(text)) {
    return { tool: 'search_campus_knowledge', args: { query: raw }, reason: '报修流程咨询' };
  }

  if (/请假/.test(text)) {
    return { tool: 'list_leave_requests', args: {}, reason: '查询请假记录' };
  }
  if (/(报修|工单)/.test(text)) {
    return { tool: 'list_repair_tickets', args: {}, reason: '查询报修工单' };
  }
  if (/(通知|公告)/.test(text)) {
    return { tool: 'list_notices', args: {}, reason: '查询通知公告' };
  }

  return { tool: 'search_campus_knowledge', args: { query: raw }, reason: '默认走知识库检索' };
}
