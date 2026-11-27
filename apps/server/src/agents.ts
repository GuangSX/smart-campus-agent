/**
 * 多智能体注册表与调度器。
 *
 * 架构：调度器(Router) → 领域智能体(Specialist) → 交接(Handoff) → 末位智能体综合答复。
 * 调度器采用「关键词打分 + 领域工具集」的确定性路由，零额外模型调用、可解释、可回归测试。
 */

export type AgentId = 'academic' | 'affairs' | 'logistics' | 'general';

export type AgentProfile = {
  id: AgentId;
  name: string;
  label: string;
  description: string;
  /** 该智能体可调用的工具白名单（最终仍会与管理员启用的工具取交集）。 */
  tools: string[];
  /** 领域关键词，用于调度器打分。 */
  keywords: RegExp;
};

export const agentProfiles: AgentProfile[] = [
  {
    id: 'academic',
    name: 'AcademicAgent',
    label: '教务智能体',
    description: '课表、成绩、学业预警、考试安排、教师信息、选课与退课、课程统计分析',
    tools: [
      'query_schedule',
      'query_grades',
      'query_academic_warnings',
      'query_exam_schedule',
      'query_teacher_info',
      'query_course_stats',
      'enroll_course',
      'drop_course',
      'read_memory',
    ],
    keywords:
      /(课表|课程|排课|调课|停课|有课|什么课|哪些课|几节课|节课|上课|下课|成绩|分数|绩点|gpa|学分|考试|监考|补考|教师|老师|任课|选课|退课|学期安排|学业预警|预警|挂科|不及格|学业风险|学业帮扶)/i,
  },
  {
    id: 'affairs',
    name: 'AffairsAgent',
    label: '学工智能体',
    description: '请假申请与查询、校园制度检索、通知公告、请假统计分析',
    tools: [
      'create_leave_request',
      'list_leave_requests',
      'query_leave_stats',
      'search_campus_knowledge',
      'list_notices',
      'read_memory',
    ],
    keywords: /(请假|销假|病假|事假|旷课|缺勤|制度|规定|政策|流程|材料|奖学金|助学金|评优|困难|辅导员|通知|公告|违纪|处分)/,
  },
  {
    id: 'logistics',
    name: 'LogisticsAgent',
    label: '后勤智能体',
    description: '报修工单、场地预约、洗衣房预约、校内点餐与外卖、校园卡余额与充值、后勤制度检索',
    tools: [
      'create_repair_ticket',
      'list_repair_tickets',
      'query_repair_stats',
      'book_venue',
      'get_my_card',
      'recharge_card',
      'list_laundry_machines',
      'list_laundry_slots',
      'book_laundry',
      'cancel_laundry_booking',
      'list_my_bookings',
      'list_food_merchants',
      'list_food_menu',
      'place_food_order',
      'cancel_food_order',
      'list_my_food_orders',
      'search_campus_knowledge',
      'read_memory',
    ],
    keywords:
      /(报修|维修|工单|故障|坏|漏水|断电|网络|空调|宿舍|水电|场地|教室|自习室|体育馆|操场|预约|借用|洗衣|烘干|洗衣机|洗衣房|校园卡|充值|余额|缴费|支付|点餐|订餐|外卖|送餐|食堂|早餐|午餐|晚餐|午饭|晚饭|夜宵|奶茶|咖啡|吃饭|取餐|小吃|盖饭|沙拉|下单|点单|订单|点一份|点一杯|点个|自取|饮品|饮料|美式|拿铁|果茶|甜品|面包)/,
  },
  {
    id: 'general',
    name: 'GeneralAgent',
    label: '通用智能体',
    description: '兜底处理：校园知识检索、通知查询、非业务类闲聊与澄清',
    tools: ['search_campus_knowledge', 'list_notices', 'read_memory'],
    keywords: /$^/,
  },
];

export const agentMap = new Map<AgentId, AgentProfile>(
  agentProfiles.map((agent) => [agent.id, agent]),
);

export type AgentRoute = {
  agents: AgentId[];
  reason: string;
  scores: Array<{ id: AgentId; label: string; score: number; hits: string[] }>;
};

/** 单次任务最多协作的智能体数量，避免链路过长。 */
const MAX_AGENTS = 3;

/**
 * 规则调度：按领域关键词命中次数打分，取分数最高的若干智能体组成串行协作链路。
 * 无命中时回退到通用智能体。
 */
export function routeAgents(input: string): AgentRoute {
  const text = input.replace(/\s+/g, '');

  const scores = agentProfiles
    .filter((agent) => agent.id !== 'general')
    .map((agent) => {
      const hits = text.match(new RegExp(agent.keywords.source, 'gi')) ?? [];
      return { agent, hits: [...new Set(hits)], score: hits.length };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_AGENTS);

  const scoreSummary = scores.map((item) => ({
    id: item.agent.id,
    label: item.agent.label,
    score: item.score,
    hits: item.hits,
  }));

  if (scores.length === 0) {
    return {
      agents: ['general'],
      reason: '未命中任何领域关键词，回退到通用智能体',
      scores: scoreSummary,
    };
  }

  // 只命中一个领域时，补一个通用智能体兜底知识检索，避免跨域信息缺失
  const agents = scores.map((item) => item.agent.id);
  const detail = scores
    .map((item) => `${item.agent.label}(命中 ${item.hits.join('、')})`)
    .join(' → ');

  return {
    agents,
    reason: `关键词调度：${detail}`,
    scores: scoreSummary,
  };
}

/** 该智能体可用的工具名（调用方还需与管理员启用的工具取交集）。 */
export function agentTools(agentId: AgentId): string[] {
  return agentMap.get(agentId)?.tools ?? [];
}

/** 短确认语：本身没有领域关键词，需要延续上一轮对话的领域智能体。 */
const CONFIRM_PATTERN = /^(确认|确定|是的|对|对的|好的|好|可以|行|同意|没问题|取消吧|执行吧|继续|嗯)[。！!.\s]*$/;

/**
 * 带上下文的调度：用户只回复“确认/好的/取消吧”时，沿用最近一条助手消息所属的领域，
 * 避免落到通用智能体后丢失取消预约、退课等写操作工具。
 */
export function routeWithContext(
  input: string,
  history?: Array<{ role: string; content: string }>,
): AgentRoute {
  const direct = routeAgents(input);
  if (!CONFIRM_PATTERN.test(input.trim()) || !history?.length) return direct;

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index];
    if (message.role !== 'assistant') continue;
    const inherited = routeAgents(message.content);
    if (inherited.scores.length > 0) {
      return {
        agents: inherited.agents,
        reason: `延续上一轮领域：${inherited.reason}`,
        scores: inherited.scores,
      };
    }
  }
  return direct;
}
