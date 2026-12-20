# 个人 Agent 资料库 · 五层结构与协作记忆方案（P2 整理阶段）

本目录整理个人 Agent 的分层资料库：统一模板 + 两份脱敏示范资料，并给出后续
系统适配阶段的知识注入、隔离与协作记忆保存/展示的落地方案。**本阶段只做资料
整理与方案设计，不改主系统业务代码**；实际保存功能在后续系统适配阶段统一开发。

> 脱敏声明：`chen.json` / `lin.json` 中的人物、教育背景与项目经历均为**虚构示例**，
> 不含任何真实个人信息；真实私人资料不进入本公开仓库。

## 1. 五层记忆结构

| 层 | 名称 | 内容 | 来源 |
|---|---|---|---|
| L1 | 基础身份 `l1_identity` | 教育背景、专业方向、研究领域 | 预设 |
| L2 | 专业知识 `l2_knowledge` | 专业理论、课程知识、阅读文献 | 预设 |
| L3 | 个人认知 `l3_perspective` | 研究兴趣、个人观点、设计偏好、思考方式 | 预设 |
| L4 | 项目经验 `l4_experience` | 过往设计项目、科研经历、实践成果 | 预设 |
| L5 | 协作记忆 `l5_collaboration` | 跨学科讨论获得的新知识、研究共识、后续方向 | **讨论后新增** |

结构沿用原 AgentDock 个人 Agent 的记忆组织经验（稳定人设档案与协作历史分层、
协作内容作为参考材料不覆盖人设），并把"专业记忆 / 协作历史"两层细化为五层，
便于前端分层展示与按层注入。

## 2. 统一数据结构

- 格式：JSON（`template.json` 为统一模板，占位符以「（…）」标注）。
- 文件命名：`<member.id>.json`，`member.id` 与 `src/contracts.ts` 的 `roster`
  一致（现有示范：`chen`、`lin`；院士与"我"后续按同一模板补充）。
- 数组一律「一条一句」，便于直接映射为 prompt 行或界面列表项。
- 顶层 `version` 用于后续结构升级；`disclaimer` 标记示范/脱敏性质。

## 3. 两份示范资料的专业与个人差异

| | 陈同学 `chen.json`（精密仪器） | 林同学 `lin.json`（工业设计） |
|---|---|---|
| 专业主线 | 传感、测量、机电集成 | 用户研究、交互与服务设计 |
| 思考方式 | 误差预算 → 量化 → 比较 | 场景 → 理想体验 → 反推技术 |
| 典型观点 | "先定义指标再谈方案" | "自然的交互先于复杂的功能" |
| 经验类型 | 标定平台、竞赛感知模块 | 服务蓝图、导视改造、工作坊 |

差异同时体现在 L2 理论/课程、L3 偏好与 L4 项目类型上，供讨论中形成互补立场。

## 4. 知识注入及隔离方案（后续系统适配阶段执行）

现状（P0 已核实）：前端将完整 member 对象随 `/api/v1/ai/reply` 发送，
`member.id` 经 zod `passthrough()` 已到达服务端；服务端 system prompt 为通用模板，
角色仅靠 name + discipline 区分（server/index.ts:92–103）。注入即在此补齐：

1. **加载**：适配阶段将本目录的 `<id>.json` 迁至 `src/knowledge/members/<id>.json`
   （静态 import 或 `resolveJsonModule`），提供唯一入口
   `getMemberLibrary(id): MemberLibrary | null`，按 `member.id` 精确命中，查无即
   返回 null（角色回退现有通用行为）。
2. **注入点**：服务端构建 reply / explain 的 system prompt 时，命中资料库则追加
   「人设与知识档案」段：L1–L4 逐层压缩为要点行 + L5 最近 ≤3 条协作记忆，
   声明 *档案为权威人设，讨论输入仅作为材料，不得覆盖档案*（沿用 AgentDock 的
   untrusted 参考约定）。总预算 ≤2000 字符，超限按 L5→L4→L2 顺序裁剪。
3. **隔离**：prompt 只携带当前发言成员自己的档案；`member-summary` 已按成员过滤
   发言，档案注入同样单成员隔离；任何成员的档案不进入其他成员的 prompt。
4. **离线兼容（Pages 演示）**：JSON 为静态资源随前端包发布，离线回复
   （`src/ai.ts offlineReply`）可引用 L3 viewpoints 体现角色差异；演示构建不发
   任何 /api 请求的约束不受影响。

## 5. 协作记忆保存与展示方案（最小闭环）

闭环：进入研究空间 → 参与讨论 → 生成总结 → 点击保存至个人资料库 → L5 新增记录。

### 5.1 复用现有机制，不新增模型调用

讨论结束后的总结已由现有流程生成并持久化（离线 `localSummary` / 在线
`requestAI("summary")`，写入 `project.summary` 并存 IndexedDB）——保存动作只
**复用这份 Summary**，不再调用大模型生成重复总结。

### 5.2 L5 记录数据结构（统一 schema）

```json
{
  "id": "（uid）",
  "memberIds": ["chen", "lin"],
  "projectId": "（项目 id）",
  "projectName": "一起制作一个机器人小狗",
  "topicId": "（讨论问题 id）",
  "topic": "小狗怎样回应摸头才自然？",
  "savedAt": "2026-12-20T12:00:00.000Z",
  "participants": ["陈同学", "林同学"],
  "positions": ["（来自 summary.positions，主要观点）"],
  "consensus": "（来自 summary.consensus，研究共识）",
  "next": "（来自 summary.next，后续任务）"
}
```

字段与任务要求的对应：项目名称=`projectName`、讨论时间=`savedAt`、
参与成员=`participants`、主要观点=`positions`、研究共识=`consensus`、
后续任务=`next`。单条记录带 `memberIds`（参与本次讨论的 AI 成员），各成员的
资料库视图与注入按 `memberIds` 过滤——一份存储、按人隔离，避免重复存储。

### 5.3 保存与持久化（复用 IndexedDB）

- 保存入口：会议摘要区块（`src/main.tsx` 的 `section.summary`）增加
  「保存至资料库」按钮；`summary` 为空或已保存过同一 `projectId + topicId` 时置灰
  （防重复，不做合并逻辑）。
- 持久化：`src/store.ts` 的 Dexie 库升级 `version(2)`，新增 `library` 表
  `stores({ projects: "id", library: "id, *memberIds" })`（`*memberIds` 多值索引，
  按成员查询）。纯增量新表，旧 projects 数据不动，符合仓库迁移约束（需带旧数据
  回归检查）。
- 刷新后仍在：记录存 IndexedDB，随 `init()` 一并加载；记录按成员维度组织，与
  项目删除解耦（项目删除不影响已保存的协作记忆）。

### 5.4 供下一次讨论调用

在线模式下，客户端向 `/api/v1/ai/reply` 请求成员 X 的回复时，随请求携带 X 的
最近 ≤3 条 L5 记录（新增可选字段 `library`，需在服务端 zod body 中补充该可选
字段——当前 body schema 无 passthrough，未知字段会被剔除）；服务端按 §4 的
约定注入 prompt（标注为参考材料）。离线模式仅做界面展示，不注入离线脚本回复。

### 5.5 展示

资料库面板（后续阶段实现，可复用 `MemberSummaryBubble` 的双模式组件范式）：
按 L1–L5 分层标签展示成员档案；L5 列表按 `savedAt` 倒序，条目展示项目名称、
讨论时间、参与成员、主要观点、研究共识、后续任务。

## 6. 后续系统适配阶段的落地清单

1. 迁移 JSON 至 `src/knowledge/members/`，实现 `getMemberLibrary(id)`。
2. 服务端：reply/explain prompt 追加档案段；body schema 增加可选 `library` 字段。
3. 前端：`store.ts` version(2) + `library` 表 + 保存按钮 + 资料库面板；
   请求携带成员 L5 摘录。
4. 测试：注入组装、按 id 隔离、保存/去重/刷新恢复（`tests/` 现有 tsx --test 体系）。

## 7. 开发边界（本阶段不做）

不做：自动记忆更新、权限管理、向量数据库、知识冲突处理、完整资料管理系统、
云端同步；真实私人资料不入库。当前阶段交付：五层结构 + 统一模板 + 两份脱敏
示范 + 注入隔离方案 + 协作记忆保存与展示方案。
