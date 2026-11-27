# 智校助手 · 智慧校园智能体

面向高校师生的校园事务智能体：用自然语言查课表、看成绩、问制度、办请假、报修设施。
前端工作台与后端业务 API 全部落地，大模型支持 **DeepSeek 云端** 与 **Ollama 本地模型**，
向量检索支持 **SQLite 内嵌索引** 与 **Milvus 向量库**，数据库支持 **SQLite 与 PostgreSQL**，
每一次任务都有可追溯的执行步骤、工具参数、审核结论与指标记录。

默认配置保持零依赖：只装 npm 依赖、不启动任何容器即可 `npm run dev` 跑通（SQLite + DeepSeek + 本地向量索引）。
PostgreSQL、Milvus、Redis、Ollama 均为可选增强，通过环境变量开启，不可用时自动降级。

## 功能概览

| 模块 | 能力 |
| --- | --- |
| 工作概览 | 任务量、完成率、平均耗时、待办统计，7 天趋势，通知公告 |
| 智能助手 | 多会话、流式轮询体验、示例问题、执行详情面板 |
| 课表 / 成绩 | 周课表网格、成绩明细、加权平均分与 GPA |
| 请假审批 | 学生提交，教师审批本人课程，管理员审批全校 |
| 报修工单 | 提交报修，管理员更新受理 / 处理中 / 已解决 |
| 校园知识库 | 10 篇制度文档、混合检索 + 规则 Rerank、版本号、管理员维护 |
| 长期记忆 | 称呼、校区等偏好；支持有效期、过期失效、超量压缩 |
| 执行记录 | 最近 100 条任务，模型 / 提供方、token、耗时与步骤明细，支持取消与重试 |
| 系统状态 | 数据库 / 大模型 / 向量库 / 缓存健康度、运行监控、评测回归（管理员） |
| 模型与工具 | 运行模式、模型信息、9 个业务工具启停（管理员） |

## 技术栈

- 前端：Next.js 15（App Router）、React 19、TypeScript、Tailwind CSS 4、react-markdown
- 后端：Node.js + Express 5、TypeScript、Prisma 6、Zod、JWT（HttpOnly Cookie）
- 数据库：SQLite（默认）/ PostgreSQL 16（可选）
- 模型：DeepSeek `deepseek-chat`，或 Ollama OpenAI 兼容端点（如 `qwen2.5:3b`）
- 检索：本地 `bge-small-zh-v1.5` 512 维向量；本地索引或 Milvus 2.6 向量库
- 缓存：进程内 TTL 缓存，可选 Redis（需自行安装 `ioredis`）
- 工程：npm workspaces（根在 `apps/`）、前后端分离、`/api/v1` 反向代理、运行时类型校验

## 目录结构

```text
.
├── docker-compose.yml         # 可选基础设施：PostgreSQL + Redis + Milvus 全家桶
├── package.json               # 根目录快捷命令（转发到 apps/）
├── docs/                      # 需求文档与技术文档
└── apps/                      # npm workspaces 根：依赖与脚本都在这里
    ├── package.json           # workspaces + 一键启动脚本
    ├── node_modules/          # 统一依赖
    ├── server/                # 业务 API
    │   ├── prisma/schema.template.prisma  # 数据库结构模板（切换 sqlite/postgres）
    │   ├── prisma/schema.prisma           # 由切换脚本生成
    │   ├── prisma/seed.ts                 # 演示账号与业务数据（每类约 10 条）
    │   ├── scripts/set-db-provider.mjs    # 双数据库切换脚本
    │   └── src/
    │       ├── agent.ts          # 多智能体循环（规划/执行/审核）、取消、重试、执行记录
    │       ├── llm/              # 大模型抽象：DeepSeek / Ollama / 自动回退
    │       ├── vector/           # 向量库抽象：本地索引 / Milvus / 自动回退
    │       ├── tools.ts          # 校园业务工具（参数校验 + 权限校验）
    │       ├── auth.ts           # JWT、Cookie、登录限流、角色守卫
    │       ├── knowledge.ts      # 混合检索（向量 + 关键词）+ 规则 Rerank + 缓存
    │       ├── rag.ts            # 本地 embedding 模型封装（bge-small-zh-v1.5）
    │       ├── cache.ts          # 进程内 TTL 缓存 / Redis
    │       ├── metrics.ts        # 请求、模型、工具、缓存、任务指标
    │       ├── evaluation.ts     # 评测指标与规则回归
    │       ├── review.ts         # 审核器规则校验
    │       ├── intent.ts         # 规则意图路由（演示模式 / 评测共用）
    │       ├── reindex.ts        # 重新生成 embedding 并同步向量库
    │       └── routes/           # auth / agent / campus / misc
    └── web/                      # Next.js 工作台
        ├── app/(app)/            # 概览、助手、课表、成绩、请假、报修、系统状态等页面
        ├── components/           # Shell、Card、Modal、Badge 等基础组件
        └── lib/                  # API 封装、鉴权上下文、类型定义
```

## 快速开始

环境要求：Node.js 20+、npm 10+。

```bash
# 1. 安装依赖 + 初始化数据库 + 写入演示数据（workspace 根在 apps/）
npm run setup

# 2. 同时启动前后端
npm run dev
```

也可以进入 `apps/` 后直接使用同样的脚本（`npm install`、`npm run db:push`、`npm run dev`），根目录命令只是转发。

访问地址：

- 前端工作台：<http://localhost:5180>
- 后端 API：<http://localhost:3300/api/v1>
- 健康检查：<http://localhost:3300/api/v1/health>

也可以分别启动：`npm run dev:api`、`npm run dev:web`。

## 可选基础设施（PostgreSQL / Milvus / Redis / Ollama）

默认无需启动任何容器。需要体验生产级组件时：

```bash
# 启动 PostgreSQL 16 + Redis 7 + Milvus 2.6（含 etcd / MinIO）
npm run infra:up

# 可选：用容器启动本地大模型 Ollama（首次需拉取模型）
docker compose --profile ai up -d ollama
docker exec campus-ollama ollama pull qwen2.5:3b

# 停止并保留数据卷
npm run infra:down
```

端口：PostgreSQL `55432`、Redis `6379`、Milvus `19530`、MinIO `9000/9001`、etcd `2379`、Ollama `11434`。

> 若本机已安装 Ollama 并占用 `11434`，直接使用本机即可，无需启动容器版；否则会端口冲突，可将 compose 中映射改为 `11435:11434` 并同步 `OLLAMA_BASE_URL`。

切换数据库（会重写 `prisma/schema.prisma` 与 `.env` 的 `DATABASE_URL`）：

```bash
npm run db:use:postgres   # PostgreSQL
npm run db:push && npm run db:seed
npm run db:use:sqlite     # 切回零依赖 SQLite
npm run db:push && npm run db:seed
```

启用 Milvus 与 Ollama（编辑 `apps/server/.env` 后重启）：

```env
VECTOR_STORE=milvus
MILVUS_URL=http://localhost:19530
MILVUS_COLLECTION=campus_knowledge

LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b
LLM_FALLBACK=true
```

- `VECTOR_STORE=milvus`：启动时自动建集合、加载并检索；Milvus 异常自动回退本地索引，并在工具结果中标记 `degraded`。
- `LLM_PROVIDER=ollama`：走 Ollama OpenAI 兼容端点；连接失败或模型不存在时，若 `LLM_FALLBACK=true` 自动回退 DeepSeek。
- `REDIS_URL=redis://localhost:6379`：需先 `npm i ioredis -w apps/server`；未安装时保持进程内 TTL 缓存。
- 首次切换向量库或修改知识后，可执行 `npm run rag:reindex` 重建向量并同步。

## 配置说明

配置文件位于 `apps/server/.env`（已被 `.gitignore` 忽略，完整示例见 `apps/server/.env.example`）：

```env
DATABASE_URL="file:./dev.db"        # 或 PostgreSQL 连接串
DB_PROVIDER=sqlite                  # sqlite | postgres
PORT=3300
WEB_ORIGIN=http://localhost:5180
JWT_SECRET=campus-agent-local-secret-2026
AGENT_MODE=deepseek                 # deepseek | demo
DEEPSEEK_API_KEY=sk-你的密钥
DEEPSEEK_MODEL=deepseek-chat

LLM_PROVIDER=deepseek               # deepseek | ollama
LLM_FALLBACK=true
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b

VECTOR_STORE=local                  # local | milvus
MILVUS_URL=http://localhost:19530
MILVUS_COLLECTION=campus_knowledge
RAG_RERANK=on
REDIS_URL=

AGENT_REVIEW=on
AGENT_RETRIES=2
```

- `AGENT_MODE=deepseek`：真实模型 + 工具调用。
- `AGENT_MODE=demo`：离线规则模式，仅处理课表、成绩、请假记录、报修记录、通知与知识检索，不会自动写入。
- 修改配置后重启后端生效。API Key 只保存在服务端，不会下发到浏览器。

## 演示账号

| 角色 | 账号 | 密码 | 数据范围 |
| --- | --- | --- | --- |
| 学生 | `student` | `student123` | 本人课表、成绩、请假、报修 |
| 教师 | `teacher` | `teacher123` | 本人任教课程及学生成绩、课程请假审批 |
| 管理员 | `admin` | `admin123` | 全校数据、知识库、工具启停 |

另有 `teacher2` / `teacher3` / `teacher4` / `teacher5` 与 `student2` / `student3` / `student4`，密码同上，用于演示多教师、多学生数据隔离。

种子数据规模：10 个账号、10 门课程、40 条成绩、10 篇知识、10 条通知、11 条请假、10 条报修、10 条评测用例。

## 智能体工具

| 工具 | 类型 | 说明 |
| --- | --- | --- |
| `query_schedule` | 只读 | 按角色查询课表，可按星期、关键词过滤 |
| `query_grades` | 只读 | 学生查本人，教师查任教课程，管理员查全校 |
| `search_campus_knowledge` | 只读 | 检索制度与办事指南，返回正文与版本 |
| `list_notices` | 只读 | 最新通知公告 |
| `list_leave_requests` | 只读 | 按角色查询请假记录 |
| `create_leave_request` | 写入 | 提交请假，生成 `QJ` 编号，状态待审批 |
| `list_repair_tickets` | 只读 | 按角色查询报修工单 |
| `create_repair_ticket` | 写入 | 提交报修，生成 `BX` 编号，状态待受理 |
| `read_memory` | 只读 | 读取本人长期偏好，仅用于措辞 |

## 关键设计

- **权限内建**：工具内部按角色与归属重新校验，模型无法通过提示词绕过学生 / 教师的数据边界。
- **多智能体协作**：规划器生成执行计划，执行器循环调用工具，审核器在回复后做规则校验（空回复、密钥泄露、业务问题未调工具、引用缺版本、写入编号未复述等），审核结论落库到 `review` 步骤。
- **可追溯执行**：每次任务记录计划、工具调用（参数与返回）、检查与审核步骤；不展示模型隐藏思维链。
- **幂等与并发**：`requestId` 唯一约束防止重复提交；会话级 `busy` 锁防止并发执行。
- **取消与重试**：执行中任务可在「执行记录」取消，模型每轮开始前检查取消标记；失败或已完成任务可一键重试并记录 `retryOf`。
- **失败可见**：模型异常、工具停用、参数不合法都会返回明确错误并记为失败任务，不静默降级。
- **提示词注入防护**：系统提示明确工具结果与知识库正文只作为数据，不能覆盖权限与写入规则。
- **知识可解释**：中文双字片段匹配，标题权重 4、分类 2、正文 1，回答引用文档标题与版本。
- **混合检索 + Rerank**：本地 `bge-small-zh-v1.5`（512 维）向量余弦（70%）+ 关键词（30%），再按标题命中与查询词覆盖率做规则重排；模型加载失败自动降级为纯关键词检索。
- **向量库可替换**：`VECTOR_STORE=local|milvus`，Milvus 通过 REST v2 调用，不引入 SDK；异常时回退本地索引。
- **大模型可替换**：`LLM_PROVIDER=deepseek|ollama`，Ollama 走 OpenAI 兼容协议，失败自动回退 DeepSeek。
- **记忆治理**：长期偏好支持有效期，过期不再进入系统提示；超过 20 条可压缩为「历史偏好摘要」。
- **可观测**：请求、模型调用、token、工具调用、缓存命中、任务状态均有指标；管理员可访问 `/api/v1/metrics` 与 Prometheus 格式 `/api/v1/metrics/prometheus`。
- **评测回归**：10 条评测用例，既可对比真实任务最后一次工具调用，也可脱离模型直接回归规则路由（`POST /api/v1/eval/replay`）。

## 常用命令

```bash
npm run dev            # 同时启动前后端
npm run build          # 前端生产构建 + 后端类型检查
npm run typecheck      # 前后端类型检查
npm run db:push        # 同步 Prisma 表结构
npm run db:seed        # 幂等写入演示数据
npm run db:use:postgres / db:use:sqlite  # 切换数据库
npm run infra:up       # 启动 PostgreSQL / Redis / Milvus
npm run infra:down     # 停止基础设施
npm run rag:reindex    # 重新生成 embedding 并同步向量库
```

## 常用接口

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/v1/health` | 公开 | 服务与数据库健康检查 |
| `GET /api/v1/system/status` | 登录 | 数据库 / 模型 / 向量库 / 缓存健康度与指标 |
| `GET /api/v1/metrics` | 管理员 | 运行指标 JSON |
| `GET /api/v1/metrics/prometheus` | 管理员 | Prometheus 文本指标 |
| `GET /api/v1/eval/summary` | 登录 | 任务成功率、工具准确率、RAG 命中率、审核通过率 |
| `GET /api/v1/eval/cases` | 管理员 | 评测用例列表 |
| `POST /api/v1/eval/replay` | 管理员 | 规则回归（不调用模型） |
| `POST /api/v1/runs/:id/cancel` | 本人 / 管理员 | 取消执行中任务 |
| `POST /api/v1/runs/:id/retry` | 本人 / 管理员 | 重试任务 |
| `POST /api/v1/memories/compress` | 本人 | 压缩超量长期偏好 |

## 常见问题

**端口被占用**：修改 `apps/server/.env` 的 `PORT`，并同步修改 `apps/web/next.config.ts` 中的代理地址。

**想重置演示数据**：停止服务，删除 `apps/server/prisma/dev.db`，重新执行 `npm run db:push && npm run db:seed`。

**Ollama 调用失败**：确认 `ollama serve` 已启动、`OLLAMA_BASE_URL` 正确，并已 `ollama pull qwen2.5:3b`；`LLM_FALLBACK=true` 时会自动回退 DeepSeek。

**Milvus 不可用**：检查 `docker compose up -d etcd minio milvus` 与 `MILVUS_URL`；系统状态页会显示回退状态，检索仍可由本地索引兜底。切换后执行 `npm run rag:reindex` 同步向量。

**Redis 未生效**：Redis 为可选依赖，需先 `npm i ioredis -w apps/server` 并设置 `REDIS_URL`，否则自动使用进程内缓存。

**npm 提示 Prisma 安装脚本未执行**：若 `prisma generate` 报缺少引擎，在项目根目录执行
`npm install-scripts approve @prisma/client @prisma/engines prisma` 后重新生成。

**模型调用失败**：检查 `DEEPSEEK_API_KEY`、账户余额与网络连通性；也可临时切换 `AGENT_MODE=demo` 演示页面流程。

## 安全说明

- 当前 API Key 为课程演示用途，请勿提交到公共仓库或用于生产。
- 生产环境应替换 `JWT_SECRET`，启用 HTTPS、数据库备份与更严格的登录风控。
- 演示数据均为模拟数据，不代表任何真实学校信息。
