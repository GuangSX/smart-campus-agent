# 智校助手 · 技术文档

| 项目 | 智校助手 · 智慧校园智能体 |
| --- | --- |
| 文档版本 | v1.2 |
| 代码基线 | `apps/server/` + `apps/web/`（npm workspaces） |
| 关联文档 | `requirements.md`（需求）、`business-plan.md`（业务方案） |

## 1. 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│ 浏览器                                                       │
│  Next.js 15 App Router（端口 5180）                          │
│  概览 / 助手 / 课表 / 成绩 / 请假 / 报修 / 知识 / 记忆       │
│  / 执行记录 / 评测 / 系统状态 / 分析                         │
│  / 洗衣房 / 校园卡 / 校内点餐 / 支付 / 预警 / 查重 / 考试     │
└───────────────────────────┬─────────────────────────────────┘
                            │ /api/v1 反向代理（Cookie 透传）
┌───────────────────────────▼─────────────────────────────────┐
│ Express 5（端口 3300）                                       │
│  auth 中间件 → 指标中间件 → 路由层                            │
│  ┌──────────┬──────────┬──────────┬──────────────────────┐  │
│  │ routes/  │ agent.ts │ tools.ts │ knowledge.ts         │  │
│  │ auth     │          │ 30 个工具 │ 混合检索 + Rerank    │  │
│  │ agent    │          │ Zod 校验  │ 60s 缓存             │  │
│  │ campus   │          │ 权限校验  │                      │  │
│  │ life     │          │ 写操作二次│                      │  │
│  │ papers   │          │   确认    │                      │  │
│  │ analytics│          │          │                      │  │
│  └──────────┴──────────┴──────────┴──────────────────────┘  │
│  services/（业务服务层）                                      │
│    card.ts    → 校园卡余额与流水                              │
│    payment.ts → 支付订单（模拟渠道）                          │
│    laundry.ts → 洗衣房预约 / 取消                             │
│    food.ts    → 档口 / 菜单 / 点餐下单 / 取消退款              │
│  intent.ts（规则路由）  review.ts（审核器）  evaluation.ts    │
│  metrics.ts（指标）     cache.ts（缓存抽象）  rag.ts（嵌入）  │
└───────┬───────────────┬───────────────┬─────────────────────┘
        │               │               │
   ┌────▼────┐    ┌─────▼─────┐   ┌─────▼──────┐   ┌──────────┐
   │ Prisma  │    │ LangGraph │   │ vector/    │   │ cache    │
   │ SQLite  │    │ StateGraph│   │ local      │   │ memory / │
   │ 或 PG    │    │ deepseek  │   │ milvus     │   │ redis    │
   └─────────┘    │ ollama    │   └────────────┘   └──────────┘
                  └───────────┘
```

设计原则：**默认零依赖可跑，增强组件可插拔，任一外部依赖失败自动降级且状态可见。**

智能体编排已升级为 **LangGraph.js StateGraph**，替换手写 while 循环。图拓扑为：`START → (pendingCalls 非空 ? tools : route) → agent → (tools | handoff | END)`，支持节点级状态快照、中断恢复（confirm/reject 后从 tools 节点继续）、Mermaid 状态图导出。

## 2. 技术栈

| 层次 | 选型 |
| --- | --- |
| 前端 | Next.js 15（App Router）、React 19、TypeScript、Tailwind CSS 4、react-markdown |
| 后端 | Node.js 20+、Express 5、TypeScript、Zod、Prisma 6 |
| 鉴权 | JWT（HttpOnly Cookie）、bcrypt 哈希、登录限流 |
| 数据库 | SQLite（默认）/ PostgreSQL 16 |
| 模型 | DeepSeek `deepseek-chat` / Ollama（OpenAI 兼容，如 `qwen2.5:3b`） |
| 嵌入 | `bge-small-zh-v1.5`，512 维 |
| 向量库 | 本地余弦相似度（默认）/ Milvus 2.6 REST v2 |
| 缓存 | 进程内 TTL Map / Redis（ioredis，可选） |
| 编排 | Docker Compose（postgres / redis / etcd / minio / milvus / ollama） |

## 3. 目录结构

```
.
├── docker-compose.yml             可选基础设施
├── docs/                          需求 / 技术 / 业务文档
└── apps/                          npm workspaces 根（依赖与脚本）
    ├── package.json
    ├── server/
    │   ├── prisma/
    │   │   ├── schema.template.prisma 结构模板（provider 占位）
    │   │   ├── schema.prisma          切换脚本生成（注意：当前点餐等模型仅在 schema.prisma 中）
    │   │   └── seed.ts                种子数据（30 个账号 + 课程/成绩/知识/通知/请假/报修/考试/洗衣房/点餐档口）
    │   ├── scripts/set-db-provider.mjs 双数据库切换
    │   └── src/
    │       ├── index.ts               启动、探测、预热
    │       ├── app.ts                 中间件与路由挂载
    │       ├── config.ts              环境变量解析
    │       ├── db.ts                  Prisma 客户端
    │       ├── auth.ts                JWT、限流、角色守卫
    │       ├── agent.ts               LangGraph StateGraph 编排 + 执行循环 + 中断恢复
    │       ├── agents.ts              多智能体注册表（academic/affairs/logistics/general）+ 关键词确定性路由
    │       ├── tools.ts               30 个校园业务工具（Zod 校验 + 权限校验 + 指标）
    │       ├── services/
    │       │   ├── card.ts            校园卡余额 + 流水查询
    │       │   ├── payment.ts         支付订单（模拟渠道 + 状态机）
    │       │   ├── laundry.ts         洗衣房预约 + 取消退款
    │       │   └── food.ts            档口 / 菜单 / 下单（条件扣库存 + 事务扣款）/ 取消退款
    │       ├── knowledge.ts           混合检索
    │       ├── rag.ts                 embedding 封装
    │       ├── intent.ts              规则意图路由
    │       ├── review.ts              审核器
    │       ├── evaluation.ts          评测与回归
    │       ├── metrics.ts             指标
    │       ├── cache.ts               缓存抽象
    │       ├── reindex.ts             向量重建
    │       ├── scripts/show-graph.ts  LangGraph 状态图 Mermaid 导出
    │       ├── llm/                   deepseek / ollama / 统一入口
    │       ├── vector/                local / milvus / 统一入口
    │       └── routes/                auth / agent / campus / life / papers / analytics
    └── web/                           Next.js 工作台（24 个页面）
```

## 4. 数据模型

| 模型 | 关键字段 | 说明 |
| --- | --- | --- |
| User | username、passwordHash、role、studentNo/teacherNo | 三角色统一账号表 |
| Course | code、teacherId、weekday、startPeriod/endPeriod | 课表与任教关系 |
| Enrollment | courseId、studentId | 选课关系，唯一约束 |
| Grade | courseId、studentId、term、score | 唯一约束 (courseId, studentId, term) |
| LeaveRequest | number、type、startDate/endDate、status、reviewerId | `QJ` 编号，status: pending/approved/rejected |
| RepairTicket | number、location、category、status | `BX` 编号，status: pending/processing/resolved |
| Knowledge | title、category、content、embedding、version、enabled | embedding 存 JSON 数组文本 |
| Notice | title、category、content、publishedAt、targetRole、targetClass | 通知公告（按角色/班级定向） |
| Conversation / Message | userId、title、busy | 会话与消息 |
| Run | input、output、status、provider、tokenUsage、durationMs、cancelRequested、retryOf、**pendingConfirm** | status 含 running/completed/failed/cancelled/waiting_confirm；pendingConfirm 存写操作中断快照 |
| Step | runId、**phase**、**routeReason**、tool、detail、durationMs | LangGraph 阶段：route / tool / handoff / check / review |
| Memory | userId、key、value、source、expiresAt | 长期偏好，可过期 |
| ToolPolicy | name、enabled | 工具启停策略 |
| EvalCase | input、expectedTool、category、expectedKeywords、role | 评测用例（18 条） |
| Audit | userId、action、target、detail | 写操作审计 |
| CampusCard | userId、balanceCents、status | 校园卡余额与状态 |
| CardTransaction | cardId、amountCents、**type**、memo、balanceAfter | CONSUME/REFUND 两种类型，流水可追溯 |
| PaymentOrder | orderNo、userId、amountCents、status、channel、paidAt | 校园卡充值模拟渠道 |
| LaundryRoom / LaundryMachine / Booking | name、building、machine code / type / priceCents / status、date/startHour/endHour | 洗衣房预约；Booking 唯一约束 (machineId, date, startHour) |
| FoodMerchant / FoodDish | name、location、openHour/closeHour、status / priceCents、category、stock、available | 校内点餐档口与菜品；状态推导：PREPARING → READY/DELIVERING |
| FoodOrder / FoodOrderItem | orderNo、merchantId、**deliveryMode**（PICKUP/DELIVERY）、totalCents、pickupCode、etaMinutes、**status**（PREPARING/READY/DELIVERING/COMPLETED/CANCELLED） | 点餐订单；条件更新防超卖（`updateMany({ where: { stock >= quantity } })`）；CANCELLED 回补库存 + 退款 |
| Paper / PlagiarismCheck | title、filename、wordCount / similarity、sources | 论文与查重记录（三路比对） |
| Exam | courseId、name、examDate、startTime/endTime、room | 考试安排 |
| Venue / VenueBooking | name、type、capacity / date、startTime/endTime、purpose | 场地预约（开放时间 + 占用冲突校验） |
| NoticeRead | noticeId、userId | 通知已读记录（唯一约束） |

双数据库切换：`schema.template.prisma` 用 `__DB_PROVIDER__` 占位，由 `scripts/set-db-provider.mjs` 替换生成 `schema.prisma`，并同步 `.env` 的 `DATABASE_URL` 与 `DB_PROVIDER`。**注意：当前 `schema.template.prisma` 已过期（缺少 Exam/Venue/Paper/Eval/CampusCard/Laundry/Food 等模型），新增模型请直接改 `schema.prisma`，或先补全模板。**

## 5. 智能体执行流程

**当前实现为 LangGraph.js `StateGraph`**，节点包含 route → agent → tools → handoff。初始 state 使用 `Annotation.Root` 声明，递归限制 `maxRounds * 2 + 10`。

```
START
  │
  ├─ (pendingCalls 非空？中断恢复) → tools
  │
  └─ route 节点（关键词确定性路由 + 记忆读取 + prompt 构建）
       │
       ├─ 单智能体：直接进入 agent 节点
       └─ 多智能体：按得分排序，最多 3 个，生成 handoff 链
            │
            ▼
       agent 节点（LLM chatWithTools）
         ├─ 无工具调用 → review 审核 → END
         ├─ 有工具调用 → tools 节点
         │    ├─ 预算检查（模型轮次 / token / 工具链深度）
         │    ├─ 写操作 → sandbox 拦截或 NeedsConfirmationError（pendingConfirm 快照）
         │    └─ 执行工具（Zod 校验 + 权限校验 + 指标记录）→ 回 agent
         └─ 多智能体协作 → handoff 节点（记录阶段结论 + 交接消息）→ 下一个 agent 节点
```

关键实现点：

- **中断恢复**：`Run.pendingConfirm` 是 JSON 快照，confirm/reject 后从 tools 节点继续，confirmedCallIds 加入后跳过这些 pendingCalls
- **状态图导出**：`npm run graph` 调用 `graph.getGraph().drawMermaid({withStyles:true})` 打印 Mermaid，并尝试 `drawMermaidPng` 写入 `agent-graph.png`（需联网 mermaid.ink）
- **模型抽象**：`chatWithTools` 统一入口，DeepSeek 与 Ollama 都走 OpenAI 兼容协议；Ollama 失败且 `LLM_FALLBACK=true` 时回退 DeepSeek
- **重试**：DeepSeek 对 429 / 5xx 做指数退避重试，次数由 `AGENT_RETRIES` 控制
- **取消**：`cancelRun` 标记 `cancelRequested`，StateGraph 递归限制提前终止
- **失败可见**：异常输出 `处理失败：<原因>`，取消输出 `任务已取消。`

```

## 6. RAG 设计

```
query
  ├─ embedding（bge-small-zh-v1.5，512 维）
  │    └─ 失败 → 纯关键词检索（meta.retriever=keyword）
  ├─ 向量检索（local 余弦 / Milvus search）
  ├─ 关键词检索（标题、分类、正文匹配）
  ├─ 融合打分：0.7 × 向量 + 0.3 × 关键词
  ├─ Rerank：标题命中、分类命中加权（RAG_RERANK=on）
  └─ 返回 TopK + meta { retriever, store, degraded, candidates }
```

- 缓存：键前缀 `kb:`，TTL 60s；**只缓存非降级结果**
- 失效：知识新增/修改后 `invalidateKnowledgeCache()` 清理 `kb:*`
- 向量库切换后执行 `npm run rag:reindex` 重建并同步
- 引用要求：回答政策类问题时需带文档版本，否则审核器提示补充

## 7. 工具清单

总计 **30 个工具**，按领域分组如下。所有写工具进入 LangGraph tools 节点时若写入类型，会被沙箱拦截（评测）或抛 `NeedsConfirmationError` 挂起为 `waiting_confirm`。

| 领域 | 工具 | 类型 | 权限要点 |
| --- | --- | --- | --- |
| 教务 | `query_schedule` | 只读 | 学生查本人选课，教师查任教，管理员查全校 |
| 教务 | `query_grades` | 只读 | 同上，教师仅本人课程 |
| 教务 | `query_academic_warnings` | 只读 | 学生本人 / 教师任教课程 / 管理员全校；命中 5 条规则 |
| 教务 | `query_exam_schedule` | 只读 | 同上 |
| 教务 | `query_teacher_info` | 只读 | 全员 |
| 教务 | `query_course_stats` | 只读 | 教师本人课程 / 管理员全校 |
| 教务 | `enroll_course` | 写入 | 仅学生；校验容量、冲突 |
| 教务 | `drop_course` | 写入 | 仅学生；校验归属 |
| 学工 | `create_leave_request` | 写入 | 仅学生；校验日期、类型、事由 |
| 学工 | `list_leave_requests` | 只读 | 学生本人，教师本人课程，管理员全校 |
| 学工 | `query_leave_stats` | 只读 | 管理员全校 / 学工本人 |
| 后勤 | `create_repair_ticket` | 写入 | 全员；校验地点与描述 |
| 后勤 | `list_repair_tickets` | 只读 | 学生/教师本人，管理员全校 |
| 后勤 | `query_repair_stats` | 只读 | 管理员全校 |
| 后勤 | `book_venue` | 写入 | 全员；开放时间 + 占用冲突校验 |
| 后勤 | `get_my_card` | 只读 | 仅本人 |
| 后勤 | `recharge_card` | 写入 | 仅本人；模拟渠道 PaymentOrder → REFUND |
| 后勤 | `list_laundry_machines` | 只读 | 全员；按楼栋 |
| 后勤 | `list_laundry_slots` | 只读 | 全员；按机器代码查时段 |
| 后勤 | `book_laundry` | 写入 | 全员；唯一约束 + 校园卡 CONSUME |
| 后勤 | `cancel_laundry_booking` | 写入 | 仅本人；全额退款 + REFUND |
| 后勤 | `list_my_bookings` | 只读 | 仅本人；洗衣 + 场地预约 |
| 后勤 | `list_food_merchants` | 只读 | 全员；含营业中 / dishCount / minPrice |
| 后勤 | `list_food_menu` | 只读 | 全员；按档口 ID 或名称查询 |
| 后勤 | `place_food_order` | 写入 | 仅学生；条件扣库存 + 校园卡 CONSUME；自提给 4 位取餐码；配送需地址；合并重复 dishId；总份数 ≤ 20；营业校验 |
| 后勤 | `cancel_food_order` | 写入 | 仅本人 + PREPARING 状态；CANCELLED + 回补库存 + REFUND |
| 后勤 | `list_my_food_orders` | 只读 | 仅本人 |
| 通用 | `search_campus_knowledge` | 只读 | 全员可读启用中的知识（混合检索） |
| 通用 | `list_notices` | 只读 | 全员；按角色/班级定向 |
| 通用 | `read_memory` | 只读 | 仅本人记忆（过滤 expiresAt） |

工具实现约定：

1. 入参用 Zod 校验，非法参数返回结构化错误
2. 调用前剔除 `null` / `undefined` 参数（规避本地小模型传 null）
3. 工具内部按角色与归属重新校验，不信任模型传入的身份
4. 每次调用记录指标（次数、失败、耗时）
5. 工具启停策略缓存 15s，变更后清理
6. 所有写工具内部在 Prisma 事务中同时执行余额/状态校验、业务写入、审计日志，保证原子性

## 8. 接口清单（`/api/v1`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/auth/login` | 登录，写 HttpOnly Cookie |
| POST | `/auth/logout` | 登出 |
| GET | `/auth/me` | 当前用户 |
| GET | `/overview` | 概览统计、7 天趋势、通知 |
| GET/POST | `/conversations` | 会话列表 / 新建 |
| GET | `/conversations/:id` | 会话详情（消息 + 执行记录） |
| POST | `/conversations/:id/runs` | 执行任务（`input` + `requestId`） |
| GET | `/runs` | 最近 100 条执行记录 |
| POST | `/runs/:id/cancel` | 取消执行中任务 |
| POST | `/runs/:id/confirm` | 确认高风险写操作（恢复 LangGraph tools 节点） |
| POST | `/runs/:id/reject` | 驳回高风险写操作（Run 置 cancelled，不落库） |
| POST | `/runs/:id/retry` | 重试任务（复用原会话与输入，写 `retryOf`） |
| GET | `/schedule` | 课表 |
| GET | `/grades` | 成绩与 GPA |
| GET/POST | `/leaves` | 请假列表 / 提交 |
| PATCH | `/leaves/:id` | 审批请假 |
| GET/POST | `/repairs` | 报修列表 / 提交 |
| PATCH | `/repairs/:id` | 更新工单状态（管理员） |
| GET | `/notices` | 通知公告 |
| GET/POST | `/knowledge` | 知识检索 / 新增 |
| PATCH | `/knowledge/:id` | 修改知识（版本 +1） |
| GET/POST | `/memories` | 记忆列表 / 新增（支持 `ttlDays`） |
| DELETE | `/memories/:id` | 删除记忆 |
| POST | `/memories/compress` | 压缩超量记忆 |
| GET | `/tools` / PATCH `/tools/:name` | 工具策略查询 / 启停 |
| GET | `/models` | 模型与基础设施信息 |
| GET | `/system/status` | 数据库/模型/向量库/缓存健康度与数据规模 |
| GET | `/metrics` | 指标快照 |
| GET | `/metrics/prometheus` | Prometheus 文本格式 |
| GET | `/eval/summary` | 评测汇总 |
| GET | `/eval/cases` | 评测用例列表 |
| POST | `/eval/replay` | 规则回归 |
| GET | `/health` | 健康检查 |
| GET | `/card` | 校园卡余额 + 消费流水 |
| POST | `/payments/recharge` | 充值（生成 PaymentOrder + 模拟渠道） |
| GET | `/payments/orders` | 支付订单列表 |
| GET | `/payments/orders/:orderNo` | 支付订单详情 |
| POST | `/payments/orders/:orderNo/simulate` | 模拟支付（标记 paidAt） |
| POST | `/payments/orders/:orderNo/cancel` | 取消支付订单 |
| GET | `/laundry/rooms` | 洗衣房列表 |
| GET | `/laundry/machines/:code/slots` | 机器可用时段 |
| GET | `/laundry/bookings/mine` | 我的洗衣预约 |
| POST | `/laundry/bookings` | 预约（唯一约束 + 校园卡 CONSUME） |
| DELETE | `/laundry/bookings/:id` | 取消（自动退款） |
| GET | `/food/merchants` | 档口列表（含营业中状态） |
| GET | `/food/merchants/:id/menu` | 菜单（含库存） |
| GET | `/food/orders/mine` | 我的点餐订单 |
| POST | `/food/orders` | 下单（PICKUP/DELIVERY + 条件扣库存 + 校园卡 CONSUME） |
| POST | `/food/orders/:id/cancel` | 取消（PREPARING 才允许，回补库存 + REFUND） |
| POST | `/food/orders/:id/complete` | 确认收货（置 COMPLETED） |
| GET | `/papers` | 我的论文 |
| GET | `/papers/:id` | 论文详情 |
| DELETE | `/papers/:id` | 删除论文 |
| POST | `/papers` | 上传论文（分块入库） |
| POST | `/papers/:id/check` | 触发查重（三路比对：SimHash + 向量语义 + n-gram） |
| GET | `/checks` | 查重记录列表 |
| GET | `/checks/:id` | 查重详情（重复率 + 重复来源 + 高亮片段） |
| GET | `/analytics/overview` | 概览（任务量、成功率、token 消耗） |
| GET | `/analytics/intents` | 路由意图分布 |
| GET | `/analytics/tools` | 工具调用分布（管理员） |
| GET | `/analytics/knowledge-coverage` | 知识库覆盖度（管理员） |
| GET | `/analytics/cost` | 成本分析（管理员） |

## 9. 配置项（`apps/server/.env`）

```env
# 数据库
DATABASE_URL="file:./dev.db"        # 或 postgresql://campus:campus123@localhost:55432/campus?schema=public
DB_PROVIDER=sqlite                  # sqlite | postgres

# 服务
PORT=3300
WEB_ORIGIN=http://localhost:5180
JWT_SECRET=请替换

# 模型
AGENT_MODE=deepseek                 # deepseek | demo
DEEPSEEK_API_KEY=sk-xxx
DEEPSEEK_MODEL=deepseek-chat
LLM_PROVIDER=deepseek               # deepseek | ollama
LLM_FALLBACK=true
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b
OLLAMA_TIMEOUT_MS=120000

# 检索
VECTOR_STORE=local                  # local | milvus
VECTOR_DIMENSION=512
MILVUS_URL=http://localhost:19530
MILVUS_COLLECTION=campus_knowledge
MILVUS_TOKEN=
RAG_RERANK=on

# 缓存
REDIS_URL=

# 智能体
AGENT_REVIEW=on
AGENT_RETRIES=2
```

## 10. 部署与运维

### 10.1 本地开发

```bash
cd apps                                # workspace 根在 apps/
npm install
npm run db:push
npm run db:seed
npm run dev
```

根目录同样提供转发脚本：`npm run setup`（安装 + 建表 + 种子）、`npm run dev`。

### 10.2 可选基础设施

```bash
npm run infra:up                       # postgres + redis + etcd + minio + milvus
npm run db:use:postgres && npm run db:push && npm run db:seed
npm run rag:reindex                    # 重建向量并同步 Milvus
docker compose --profile ai up -d ollama && docker exec campus-ollama ollama pull qwen2.5:3b
```

端口占用：PostgreSQL `55432`、Redis `6379`、Milvus `19530`、MinIO `9000/9001`、etcd `2379`、Ollama `11434`。

### 10.3 生产建议

- 反向代理（Nginx）统一入口，开启 HTTPS 与 `Secure` Cookie
- `JWT_SECRET` 使用强随机值并纳入密钥管理
- 数据库使用 PostgreSQL，开启定期备份
- Milvus 独立部署，按数据量调整索引类型（HNSW / IVF）
- 引入 Redis 后可将检索缓存与限流下沉，支持多实例
- 指标接入 Prometheus + Grafana，日志集中采集

## 11. 质量保障

| 手段 | 说明 |
| --- | --- |
| 类型检查 | `npm run typecheck`（前后端） |
| 构建校验 | `npm run build` |
| LangGraph 状态图导出 | `npm run graph` 打印 Mermaid 并尝试生成 PNG，可直接复核图拓扑 |
| 规则回归 | `POST /eval/replay`，当前 18 条评测用例全量 |
| 全链路评测 | `POST /conversations/:id/runs` 执行真实模型 + 工具调用，持久化 Run 与 Step |
| 评测沙箱 | 评测模式下写工具抛 NeedsConfirmationError 而非真写入，避免污染业务数据 |
| 资金路径 REST 回归 | 点餐下单 → 扣库存 + 扣校园卡 → 取消 → 回补库存 + 原路退款；洗衣预约 → 扣款 → 取消 → 全额退款（已用 Node 脚本实测） |
| 评测指标 | 成功率、工具准确率、RAG 命中率、审核通过率、P95 |
| 降级演练 | 停 Milvus 验证检索降级与 `degraded` 标记 |
| 幂等验证 | 重复 `requestId` 不产生新任务 |

## 12. 安全设计

1. 密码 bcrypt 哈希，接口不回传哈希
2. JWT 存 HttpOnly Cookie，前端不接触令牌
3. 所有业务接口经 `currentUser` 中间件校验身份
4. 工具层二次鉴权，模型无法通过提示词越权
5. 写操作记录 Audit（动作、目标编号、摘要）
6. 审核器拦截凭据泄露类输出
7. 输入长度限制（消息 2000 字、事由 500 字等）与格式校验

## 13. 已知限制与演进方向

| 限制 | 影响 | 演进建议 |
| --- | --- | --- |
| LangGraph 状态为进程内内存 | 多实例部署时状态不共享，中断恢复（confirm/reject）只能在同一进程内完成 | 引入 LangGraph Checkpointer（Postgres/SQLite）持久化 state |
| `schema.template.prisma` 已过期 | 缺少 Exam/Venue/Paper/Eval/CampusCard/Laundry/Food 等模型；运行 `set-db-provider.mjs` 切换数据库会丢失这些模型 | 统一改 `schema.prisma` 后手动同步到 template，或废弃 template |
| Prisma `db push` 无 migration 历史 | 上线改表无法回滚，锁库风险 | 引入 `prisma migrate dev/deploy`，建立迁移链 |
| `Run.pendingConfirm` 存为 `@db.Text`（JSON 文本） | 数据库升级或 schema 变更后解析可能失败 | 长期可考虑独立 ConfirmSnapshot 模型 |
| 评测集规模有限 | 覆盖度有待扩充 | 扩充真实问法 + LLM 打分 + badcase 自动转用例 |
| 单实例并发控制依赖进程内存 | 多实例下 busy 锁不生效 | Redis 分布式锁 |
| 记忆为显式偏好 | 缺乏自动归纳 | 检索式长期记忆 + 定期摘要 |
| 无多租户 | 仅单校部署 | 增加 tenantId 与行级隔离 |
| 无生产级测试覆盖 | 零测试文件，资金路径靠手动脚本回归 | 引入 Vitest，优先覆盖事务/退款/权限边界 |
| `npm run graph` PNG 生成需联网 | `drawMermaidPng` 走 mermaid.ink 外网 | 本地集成 mermaid-cli（puppeteer）离线渲染 |
