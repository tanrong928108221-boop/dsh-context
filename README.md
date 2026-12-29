# DSH-context

A comprehensive DeepSeek Harness (DSH) plugin and multi-agent universal extension for real-time context insight, token tracking, Fleet management, and AI Task Progress tracking.

> 本文档面向两类读者：**普通用户**（第 1、2、3、5、6 节）和**开发者**（第 4 节）。文档内容以仓库中的真实代码为准，未实现的能力会在第 6 节明确标注。

---

## 一、项目整体介绍

### 1. DSH-context 是什么？

**DSH-context** 是一个为 DeepSeek Harness (DSH) 打造的上下文洞察与任务进度插件，同时也提供可移植的 Agent Plugins 1.0.0 插件包，可在 **Hermes、WorkBuddy、Codex、Antigravity** 等支持 MCP 的 AI 运行环境中使用。

它由两大部分组成：

- **Context 监控部分（原有）**：监控对话上下文由什么构成、Token 如何消耗、上下文是否接近上限，并提供 Context Insights 与 Fleet 舰队视图。
- **AI Task Progress 部分（新增）**：用客观的三态验证（IMPLEMENTED / TESTED / VERIFIED）记录项目进度、子任务、证据、交接与 ETA，杜绝“AI 说完成了但其实没有”。

### 2. 这个插件主要解决什么问题？

| 痛点             | 具体表现                                                 | DSH-context 的解法                                 |
| ---------------- | -------------------------------------------------------- | -------------------------------------------------- |
| 上下文失控       | 不知道对话进行到哪、Token 用了多少、离上下文上限还有多远 | 实时上下文构成、用量与预留检查、时间线             |
| Token 成本不透明 | 输入/输出 Token 与费用无法核对                           | Token 统计、价格与成本、平台余额                   |
| 进度靠猜         | AI 声称“已完成”，但没有测试或验证证据                    | 任务状态机 + 证据记录 + 三态权重进度               |
| 多 Agent 混乱    | 多个 AI 同时工作时分工与交接不透明                       | Agent 角色分工、交接历史、多 Agent 注册表          |
| ETA 失真         | 完成百分比靠 AI 盲猜                                     | 基于预估工时与实际工时的速率修正 ETA，并给出置信度 |
| 上下文碎片看不懂 | 不知道哪些内容占用了上下文                               | 上下文浏览器（DNA、矩形树图、差异对比）            |

### 3. 原有功能与新增功能分别是什么？

**原有功能（Context 侧）**

- Context 上下文检查与监控（会话面板、`/context` 命令与弹窗、时间线、工具/命令/技能/子 Agent 面板）
- Context 上下限检查（当前上下文用量、剩余、预留与压缩触发线）
- Token 使用量和总消耗统计（回合/步骤/回答/技能/子代理/文件读写/工具调用）
- 相关评分与统计（占比、成本、余额、时间线指标）
- Context Insights（上下文浏览器：DNA 模式、矩形树图、差异对比、系统提示词分块）
- Fleet 舰队视图（多 Agent 森林/团队、通信事件、文件活动、脉冲时间线）
- 其他：技能面板、推荐卡片、8 种语言界面、watch 热重载

**新增功能（Task Progress 与多 Agent）**

- AI 项目总体进度
- 开发阶段管理
- 子任务管理（6 种状态）
- 剩余工作量统计
- ETA 预计完成时间
- Hermes / WorkBuddy / Codex / Antigravity 多 Agent 注册表与切换器
- 任务角色分工与交接历史（7 种 Agent 角色）
- 开发成果证据记录（代码/测试/构建/检查/审查/部署/备注）
- 测试结果与三态验证状态
- 失败/阻塞与下一步行动建议
- 便携 Agent Plugins 包（2 个技能 + 本地 stdio MCP 服务，16 个工具）
- 桌面端「上下文洞察」侧边栏面板（`desktop/plugin.js`）
- Universal Bridge（跨运行环境的宿主-客户端桥接）

### 4. 为什么需要 Context 监控和 AI Task Progress？

- **Context 监控**回答的是“AI 的脑容量够不够用”：上下文快满了，模型会遗忘早期内容、回答质量下降，甚至无法继续对话。监控能让你在溢出前知道该开新会话、压缩还是切换模型。
- **AI Task Progress**回答的是“项目到底完成了多少”：AI 很容易把“写完了代码”说成“完成了”。任务进度用状态机、证据和权重把“写了代码 / 跑过测试 / 被人确认”区分开，进度数字只能靠真实证据推进。

### 5. 两个模块如何配合使用？

- 你在与 AI 协作开发时，用 **Context 监控**确保对话本身健康、成本可控；
- 用 **AI Task Progress**记录项目目标、阶段与子任务，并让 AI（通过 MCP 工具）或你自己更新状态与证据；
- 两者共用同一套界面：会话面板的「上下文」标签看上下文，顶部「任务进度」标签看项目进度；在桌面端还可以从左侧「上下文洞察」入口一页看完任务进度与多 Agent 上下文用量。

---

## 二、完整功能介绍

> 每项功能按五个问题说明：**做什么 / 如何工作 / 用户能看到什么 / 解决什么问题 / 实际帮助**。

### 原有功能详解

#### 1. Context 上下文检查与监控

- **做什么**：实时展示当前会话的上下文由哪些内容构成（系统提示词、工具定义、用户消息、注入内容、技能、助手回复、工具结果），以及每一步请求的上下文变化。
- **如何工作**：宿主端（`src/host/`）从 DSH 会话投影与历史中读取请求记录并折叠成结构化上下文（`projection.ts`、`fold*.ts`、`history.ts`、`snapshotRoute.ts`），客户端（`src/client/`）通过路由获取并渲染成面板与时间线。
- **用户能看到什么**：会话面板中的「上下文」区块（`contextPanel.tsx`）、独立视图标签（`contextView.tsx`）、`/context` 命令打开的弹窗（`contextModal.tsx`），包含时间线、工具、命令、技能、子 Agent 五个面板，以及按分类着色的上下文条目。
- **解决什么问题**：对话变长后不知道上下文里到底装了什么、哪一步开始膨胀。
- **实际帮助**：定位是哪段工具输出或注入内容占用了大量 Token，及时调整提示词或开启新会话。

#### 2. Context 上下限检查

- **做什么**：显示当前上下文的已用/剩余/窗口大小，以及自动压缩策略的预留空间与触发线。
- **如何工作**：`src/client/reserve.ts` 的 `policyReserveGeometry` 根据窗口大小、最大输出 Token 与 `CompactReservePolicy`（`thresholdRatio`、`headroomTokens`、`deductOutput` 等）计算预留与触发位置；默认常量 `COMPACT_THRESHOLD_RATIO = 0.8`、`COMPACT_HEADROOM_TOKENS = 65_536`。
- **用户能看到什么**：「当前上下文」卡片中的已用/剩余/占比、估算值、预留 headroom、输出预留与压缩触发线提示。
- **解决什么问题**：不知道什么时候会触发压缩或溢出。
- **实际帮助**：在接近触发线前主动压缩、清理或拆分任务，避免关键上下文被压缩丢失。

#### 3. Token 使用量和总消耗统计

- **做什么**：统计会话的回合数、步骤数、回答数、技能调用、子代理、文件读写、工具调用、PTC 程序等；并汇总输入/输出/缓存 Token 与费用。
- **如何工作**：宿主端从会话 Ledger 与请求记录汇总（`src/host/requestLedger.ts`、`cost.ts`、`overview*.ts`），价格来自 `src/shared/pricing.ts`，客户端用 `src/client/cost.ts` 格式化（中文界面显示 ¥，其余 $）。
- **用户能看到什么**：「上下文统计」条（`statsStrip.tsx`）、成本/价格信息、时间线 Token 曲线、DNA 构成条。
- **解决什么问题**：用量与费用不透明。
- **实际帮助**：知道钱花在哪一轮、哪种调用上，评估提示词与工具使用是否划算。

#### 4. 相关评分与统计

- **做什么**：展示上下文用量占比、生成速率、每个请求的指标变化等。
- **如何工作**：`src/shared/tps.ts` 计算速率，`timelineMetric.ts`/`timelineChart.tsx` 绘制指标曲线，`overviewStats.ts` 汇总占比，`dna.ts` 生成上下文 DNA 条。
- **用户能看到什么**：当前上下文占比、时间线指标曲线、DNA 差异条（按步骤叠加显示上下文变化）。
- **解决什么问题**：缺少对上下文变化趋势的量化判断。
- **实际帮助**：一眼看出上下文膨胀发生在哪一轮、哪个步骤。

#### 5. Context Insights（上下文洞察与浏览器）

- **做什么**：提供深度上下文分析：上下文浏览器（DNA 模式、矩形树图、新增/删除/未变更差异）、历史页、系统提示词分块与版本对比。
- **如何工作**：客户端 `browser*.tsx` 组件从宿主端快照与详情接口按需加载每个步骤的完整内容；`browserSystem.tsx` 处理系统提示词版本；`historyPage.ts` 处理更早历史分页。
- **用户能看到什么**：树状图（区块面积按 Token 占比）、逐条上下文列表、diff 对比、系统提示词分块/原文/版本。
- **解决什么问题**：上下文构成黑盒，无法判断哪一项在挤占窗口。
- **实际帮助**：精准定位“是谁吃掉了上下文”，并验证提示词修改的效果。

#### 6. Fleet（舰队视图）

- **做什么**：以多 Agent 视角展示会话/子代理的层级关系、团队、通信事件、文件活动与脉冲时间线。
- **如何工作**：`fleetModel.ts` 从会话快照构建 Agent 森林与团队（`agentTree.ts`、`fleetTeam.ts`），`fleetDetail.ts` 按需加载详情，`fleetView.tsx` 渲染。
- **用户能看到什么**：「编队」标签页：Agent 列表与层级、通信事件、文件活动、脉冲时间线、席位。
- **解决什么问题**：多 Agent/多子代理协作时看不清谁在做什么。
- **实际帮助**：快速发现重复劳动、异常通信或卡住的子代理。

#### 7. 原有其他功能

- **技能面板**：展示会话中用到的技能与技能视图（`skills.ts`、`skillView.ts`）。
- **推荐卡片**：`recomCard.tsx` 与 `src/host/recoms.ts` 展示插件推荐内容。
- **8 种语言界面**：`src/client/i18n/` 提供 zh/en/de/es/fr/ja/pt/ru。
- **watch 热重载**：`pnpm run watch` 在本地 DSH 中热重载插件。
- **设置页**：`settingsCard.tsx`、`settings.ts` 提供插件配置表单。

### 新增功能详解

#### 1. AI 项目总体进度

- **做什么**：按子任务的预估工时加权，计算项目/阶段的客观完成百分比。
- **如何工作**：`src/shared/taskProgressModel.ts` 的 `calculateObjectivePercent`：每项任务权重取 `estimatedMinutes`（为 0 时取 1），乘以状态权重 `STATUS_WEIGHTS` 后求和再除以总权重，四舍五入为整数。
- **用户能看到什么**：「客观加权进度」大数字、进度条、已验证任务数/总数。
- **解决什么问题**：AI 自报进度不可信、不可比。
- **实际帮助**：进度数字只能靠任务状态推进，不能被“感觉完成了”刷高。

#### 2. 开发阶段管理

- **做什么**：把项目拆成有序阶段，并按阶段汇总进度与工作量。
- **如何工作**：`Stage{id,name,order,description}`；`addStage` 追加阶段；`calculateStageProgress` 按 `stageId` 过滤任务计算该阶段的状态计数、进度、工时。示例默认项目使用 3 个阶段（Architecture & Model / Implementation / Testing & Verification）；**新建项目时只自动创建 1 个名为 `Stage 1` 的阶段**，其余阶段由你自行添加。
- **用户能看到什么**：「开发阶段」卡片中的阶段列表、每个阶段的进度/计数/工时，以及“全部阶段”筛选。
- **解决什么问题**：任务没有归属、阶段混乱。
- **实际帮助**：按阶段查看瓶颈，知道是设计、实现还是测试拖后腿。

#### 3. 子任务管理

- **做什么**：管理每个阶段下的具体任务：标题、描述、状态、负责角色、预估/实际工时、依赖、阻塞原因、证据。
- **如何工作**：`SubTask` 模型 + Store 方法 `addTask` / `updateTaskStatus` / `assignTaskRole` / `updateTaskEffort`；状态为 6 种：`PENDING`、`IN_PROGRESS`、`IMPLEMENTED`、`TESTED`、`VERIFIED`、`BLOCKED`；`dependencies` 指定依赖任务，依赖未达到 `TESTED`/`VERIFIED` 时不会生成“待开始”建议。
- **用户能看到什么**：「子任务详情」列表，支持搜索与按状态筛选；展开任务可查看证据与工时、修改状态/角色、添加证据。
- **解决什么问题**：任务分散在对话里，无法追踪。
- **实际帮助**：每项任务都有明确状态、负责人和耗时，进度可审计。

#### 4. 剩余工作量统计

- **做什么**：统计项目总预估工时、已完成工时、实际工时与预计剩余分钟数。
- **如何工作**：`predictProjectEta` 与 `calculateStageProgress` 中 `remainingMinutes += est × (1 − 状态权重)`；`completedMinutes += est × 状态权重`；同时累计 `actualMinutes`。
- **用户能看到什么**：「工作量统计」卡片：预计剩余分钟数、总预估/已完成/实际工时。
- **解决什么问题**：不知道还剩多少活。
- **实际帮助**：排期和汇报有依据，而不是“快好了”。

#### 5. ETA 预计完成时间

- **做什么**：根据剩余工作量与历史速率比预测完成时间，并给出置信度。
- **如何工作**：`predictProjectEta` 用“有实际工时的已完成任务”计算 `velocityRatio = 实际工时 / 挣得工时`，钳制在 0.5–2.5，再算 `predictedMinutes = remainingMinutes × velocityRatio`；`estimatedCompletionAt = now + predictedMinutes × 60000`（剩余为 0 时为当前时间）。置信度：有实际工时的任务 ≥3 且占比 ≥50% 为 `high`，≥1 为 `medium`，否则 `low`。
- **用户能看到什么**：「ETA 预测」卡片：预计剩余分钟数、置信度（高/中/低）、预计完成时间；任务条上显示 `预计剩余 Xm`。
- **解决什么问题**：ETA 靠猜、没有依据。
- **实际帮助**：数据不足时明确显示低置信度，而不是给出虚假的精确时间。

#### 6. Hermes / WorkBuddy / Codex / Antigravity 多 Agent 记录

- **做什么**：维护 4 个 AI 运行环境（Hermes、WorkBuddy、Codex、Antigravity）的注册表：启用状态、连接状态、端点、上下文快照（已用/窗口 Token、模型、会话、回合、工具调用）。
- **如何工作**：`src/shared/agentsRegistry.ts` 定义默认配置与状态；`src/client/agentsStore.ts` 持久化到 `localStorage` 的 `dsh-context:agents-registry`；`src/shared/agentAdapter.ts` 负责环境探测、Token 计数与上下文同步；`agentSwitcherPanel.tsx` 提供切换界面。
- **用户能看到什么**：多 Agent 切换器面板（当前 Agent、连接状态、上下文用量），桌面「上下文洞察」页中的 Agents 卡片。
- **解决什么问题**：多个 AI 同时工作时上下文用量与状态不可见。
- **实际帮助**：一眼看到每个 Agent 的上下文占用与连接状态，并可切换当前 Agent。

#### 7. 任务角色分工与交接历史

- **做什么**：为任务指定 7 种角色（`planner` 规划、`architect` 架构、`coder` 编码、`tester` 测试、`reviewer` 审查、`debugger` 调试、`deployer` 发布），并记录角色之间的交接。
- **如何工作**：`assignTaskRole` 在角色变化时自动生成 `AgentHandoff`；`updateTaskStatus` 在状态变化导致推荐角色变化时（`recommendedRoleForStatus`：IMPLEMENTED→tester、TESTED→reviewer、BLOCKED→debugger、VERIFIED→deployer）自动记录交接；`addHandoff` 支持手动补充摘要。
- **用户能看到什么**：「Agent 任务交接历史」卡片：交接双方角色、关联任务、摘要、时间。
- **解决什么问题**：任务交接没有留痕，责任不清。
- **实际帮助**：能回溯“谁把什么交给了谁、为什么”。

#### 8. 开发成果证据记录

- **做什么**：为任务记录证据：类型、描述、关联目标、是否通过、记录人与时间。
- **如何工作**：`Evidence{kind, label, target?, passed, timestamp, authorRole}`，`kind` 支持 `code` / `test` / `build` / `lint` / `review` / `deploy` / `note`；`addEvidence` 追加到任务的 `evidence` 数组。`target` 可填写关联文件路径或命令（例如 `tests/shared/taskProgress.spec.ts` 或 `bun test`）。
- **用户能看到什么**：任务展开后的「证据与工时」列表：证据类型、描述、目标、通过/未通过、时间；以及 `N 条证据` 计数。
- **解决什么问题**：口头“做完了”没有凭证。
- **实际帮助**：每条成果都能追溯到具体命令或文件。**说明**：当前没有独立的文件 diff/变更历史系统，文件级信息通过 `Evidence.target` 记录。

#### 9. 测试结果和验证状态

- **做什么**：用 `IMPLEMENTED`（已实现）→ `TESTED`（已测试）→ `VERIFIED`（已验证）三态区分任务成熟度，并计算各里程碑覆盖率。
- **如何工作**：`calculateMilestonePercents` 计算 `implementedPercent`（状态为 IMPLEMENTED/TESTED/VERIFIED 的任务工时占比）、`testedPercent`（TESTED/VERIFIED）、`verifiedPercent`（仅 VERIFIED）；状态权重为 `PENDING: 0`、`BLOCKED: 0.1`、`IN_PROGRESS: 0.25`、`IMPLEMENTED: 0.6`、`TESTED: 0.85`、`VERIFIED: 1`。
- **用户能看到什么**：「已实现 / 已测试 / 已验证」卡片与三项百分比、已验证任务数。
- **解决什么问题**：把“写完代码”和“真正验证过”混为一谈。
- **实际帮助**：交付前一眼看出还有多少任务没经过测试或验证。

#### 10. 失败、阻塞与下一步行动建议

- **做什么**：识别阻塞任务并生成下一步建议（待实现/待测试/待验证/待解阻/可交付）。
- **如何工作**：任务状态 `BLOCKED` 可带 `blockedReason`；`computeNextActions` 按状态生成建议：`BLOCKED`→debugger/高优先级 unblock，`TESTED`→reviewer/高优先级 verify，`IMPLEMENTED`→tester/高优先级 test，`IN_PROGRESS`→负责人/中优先级 implement，`PENDING` 且依赖就绪→负责人/中优先级 implement；所有任务均 VERIFIED 时生成 `complete`（deployer/低优先级）。结果按高→中→低排序。
- **用户能看到什么**：「下一步建议」列表：动作类型、建议角色、优先级、任务标题。
- **解决什么问题**：不知道接下来该做什么、该找谁。
- **实际帮助**：把“还差什么”直接变成可执行清单。

#### 11. 便携 Agent Plugins 包与 16 个 MCP 工具

- **做什么**：把任务进度与多 Agent 注册表能力打包成可跨客户端安装的插件包（`portable/dsh-context/`）。
- **如何工作**：`plugin.json`（Agent Plugins 1.0.0 manifest）+ `mcp.json`（本地 stdio MCP 服务，`node server/index.mjs`）+ 2 个技能（`skills/task-progress`、`skills/agent-coordination`）+ 16 个工具（`src/portable/mcpServer.ts` 编译到 `server/index.mjs`）。数据目录优先取环境变量 `DSH_CONTEXT_DATA_DIR`，未设置时取 Hermes 插件数据目录（Windows `%APPDATA%\Hermes\plugin-files\data\dsh-context`、macOS `~/Library/Application Support/Hermes/plugin-files/data/dsh-context`、Linux `$XDG_CONFIG_HOME/Hermes/plugin-files/data/dsh-context`），无法定位时回退到 `~/.dsh-context`。
- **用户能看到什么**：在 Hermes / WorkBuddy 等客户端的插件列表与对话中看到该插件及其技能、工具；数据保存在 `task-progress.json` 与 `agents.json`。
- **解决什么问题**：插件只能在 DSH 内使用，无法跨 AI 客户端。
- **实际帮助**：同一套任务进度数据可以在不同 AI 客户端之间共享。

**16 个 MCP 工具**：

- 任务进度：`task_progress_get_snapshot`、`task_progress_list_projects`、`task_progress_create_project`、`task_progress_select_project`、`task_progress_add_stage`、`task_progress_add_task`、`task_progress_update_status`、`task_progress_assign_role`、`task_progress_update_effort`、`task_progress_add_evidence`、`task_progress_add_handoff`、`task_progress_get_metrics`
- 多 Agent 注册表：`agents_get_registry`、`agents_select`、`agents_update_context`、`agents_set_status`

#### 12. 桌面端「上下文洞察」面板

- **做什么**：在 Hermes Desktop 左侧导航增加「上下文洞察」入口，点进去查看任务进度、缺失/待办项、全部任务与多 Agent 状态。
- **如何工作**：`portable/dsh-context/desktop/plugin.js` 使用 `@hermes/plugin-sdk` 注册 `ROUTES_AREA` 页面 `/dsh-context`、`SIDEBAR_NAV_AREA` 导航项（codicon `telescope`）和 `PALETTE_AREA` 命令；页面通过 `ctx.files.readText('data', ...)` 读取插件自带数据目录中的 `task-progress.json` 与 `agents.json`（与 MCP 服务默认目录一致，无需手动授权），若自带目录无文件则依次尝试用户授权的目录，每 5 秒刷新。页面按 `STATUS_WEIGHTS` 从任务列表实时计算总体进度、三态统计与剩余工作量。
- **用户能看到什么**：左侧「上下文洞察」图标；页面内的总体进度条、三态统计、Missing / Next（待处理）列表、全部任务、Agents 卡片；若所有目录都找不到数据文件，会显示读取错误与「Choose data folder」按钮。
- **解决什么问题**：桌面端没有可视化入口查看任务进度。
- **实际帮助**：不打开对话也能快速检查项目还漏了什么。

#### 13. Universal Bridge

- **做什么**：为不同运行环境（dsh / hermes / workbuddy / codex / antigravity / standalone）提供统一的宿主-客户端桥接与存储适配。
- **如何工作**：`src/host/universalBridge.ts` 导出 `createUniversalStore`、`createUniversalHostBridge`、`mountUniversalPlugin`，`src/bridge/index.ts` 导出 `createUniversalClientTransport`、`createUniversalClientContext` 等。
- **用户能看到什么**：间接体现为多客户端可用。
- **解决什么问题**：不同 AI 客户端运行环境差异导致插件无法复用。
- **实际帮助**：同一套逻辑可在多个环境运行。

---

## 三、普通用户使用指南

### 1. 如何安装和启动插件

**方式 A：在 DeepSeek Harness 中使用**

1. 在 DSH 中安装并启用 `dsh-context` 插件（放入 DSH 插件目录或通过插件市场安装）。
2. 启动 DSH 后插件会自动挂载。
3. 开发环境可从源码运行：`bun install` 后 `pnpm run build`。

**方式 B：在 Hermes Agent 中使用（便携包）**

需要本机已安装 Node.js 20+ 与 Hermes Agent。

- 从本仓库根目录一键安装（自动打包本地便携包、安装、启用并校验）：

```bash
bash scripts/install-portable.sh
```

- 从已发布的远端仓库安装：

```bash
bash scripts/install-portable.sh --from <账号>/dsh-context
```

- 或在 Hermes 插件市场搜索 `dsh-context` 后点 Install 并确认（**前提是该条目已被官方 catalog 收录**，见第 6 节）。

安装完成后打开一个**新的 Hermes 会话**即可使用技能与 MCP 工具。

**方式 C：在 WorkBuddy 中使用**

将 `portable/dsh-context` 注册到本地 `workbuddy-plugins-local` 市场后启用。任何支持 Agent Plugins 1.0.0 的客户端都可以读取根目录的 `plugin.json`、`mcp.json` 与 `skills/` 安装。

### 2. 如何使用原有 Context 监控功能

1. 打开任意会话，在会话侧面板中查看「上下文」区块；或点击侧边栏的 DSH-context 图标。
2. 输入 `/context` 命令可打开完整上下文弹窗。
3. 在面板中切换「时间线 / 工具 / 命令 / 技能 / 子 Agent」查看不同维度。
4. 想看某一步的详细构成，打开「上下文浏览器」：树状图按 Token 面积展示，列表按读取顺序展示。

### 3. 如何查看 Token 使用量和统计

- 在「上下文统计」区域查看回合数、步骤数、回答数、技能、子代理、文件读写、工具调用等。
- 在「当前上下文」卡片查看已用/剩余/窗口大小与压缩预留线。
- 成本按中文界面显示 ¥、其他界面显示 $；平台余额来自 DeepSeek 余额接口（缓存 10 分钟）。

### 4. 如何进入 AI Task Progress

在插件顶部导航栏点击「任务进度」标签（`tab.taskProgress`），即可进入项目任务管理页面。

### 5. 如何创建项目和添加开发阶段

1. 点击「新建项目」，输入项目名称（必填）和描述（可选），点击「创建」。
2. 新项目会自动创建 1 个名为 `Stage 1` 的阶段。
3. 在「开发阶段」卡片输入新阶段名称并点击「添加阶段」，按需要建立自己的阶段（例如需求、开发、测试、交付）。
4. 示例项目（默认快照）包含 3 个阶段：Architecture & Model、Implementation、Testing & Verification；点击「重置示例」可恢复。

### 6. 如何添加任务及指定 Agent

1. 在「子任务详情」中输入任务标题，填写预估分钟数，点击「添加任务」（默认状态为 `PENDING`）。
2. 展开任务，可在「负责角色」中选择：规划、架构、编码、测试、审查、调试、发布。
3. 在「任务状态」中更新进度；选择 `BLOCKED` 时可填写阻塞原因。
4. 角色变化会自动记录到「Agent 任务交接历史」，也可以手动「记录交接」。
5. 想记录成果时，在「证据与工时」里选择证据类型（代码/测试/构建/检查/审查/部署/备注），填写描述和关联文件或命令，勾选是否通过，点击「记录证据」。

### 7. 如何查看项目进度和剩余工作

- **总体进度**：「客观加权进度」百分比与进度条，按任务预估工时加权计算。
- **剩余工作**：「工作量统计」中的「预计剩余 X 分钟」；「下一步建议」列出待实现、待测试、待验证、待解阻或可交付的任务。
- **阻塞项**：状态为「已阻塞」的任务会排在高优先级建议中。
- **搜索与筛选**：任务列表支持按标题搜索、按状态筛选。

### 8. 如何查看开发成果、测试结果和预计完成时间

- **开发成果**：展开任务查看「证据与工时」中的证据列表（类型、描述、关联文件/命令、是否通过、时间）。
- **测试结果**：证据类型选「测试」或「构建」等并标记是否通过；任务状态推进到 `TESTED` / `VERIFIED`。
- **预计完成时间**：「ETA 预测」卡片显示预计剩余分钟数、置信度（高/中/低）与预计完成时间。数据不足时置信度为「低」。

### 9. 如何理解 IMPLEMENTED、TESTED、VERIFIED（以及其他状态）

| 状态          | 中文   | 含义                        | 进度权重 |
| ------------- | ------ | --------------------------- | -------- |
| `PENDING`     | 待开始 | 还没开始                    | 0        |
| `IN_PROGRESS` | 进行中 | 正在做                      | 0.25     |
| `IMPLEMENTED` | 已实现 | 代码/功能已写完             | 0.6      |
| `TESTED`      | 已测试 | 已运行测试或构建            | 0.85     |
| `VERIFIED`    | 已验证 | 有证据确认通过（审查/验证） | 1        |
| `BLOCKED`     | 已阻塞 | 被问题卡住，可填原因        | 0.1      |

- 三态进度卡片分别显示「已实现 / 已测试 / 已验证」的累计占比（`TESTED` 同时计入已实现，`VERIFIED` 同时计入已实现与已测试）。
- 没有 `FAILED` 状态：失败请用证据的「通过」开关为否，或标为 `BLOCKED` 并填写原因。
- ETA 没有 `UNKNOWN` 置信度，只有高/中/低三档；数据不足时为低。

### 10. 在 Hermes / WorkBuddy 里用技能和工具

- 技能 `task-progress`：让 AI 调用任务进度工具（查看快照、建项目、加阶段/任务、更新状态、记录证据/交接、获取指标）。
- 技能 `agent-coordination`：让 AI 查看/切换 Agent、记录上下文用量与连接状态。
- 写入类工具在 Hermes 中声明为 `trust: untrusted`，执行前可能要求你确认。

---

## 四、开发者技术指南

### 1. 项目目录结构（真实结构，节选）

```text
dsh-context/
├── package.json                     # 插件元数据、脚本、依赖
├── cordis.patch.yml                 # DSH 插件 bundle 配置
├── src/
│   ├── client/                      # 客户端 UI 与状态
│   │   ├── index.ts                 # 注册视图/标签/面板/命令
│   │   ├── components/              # React 组件
│   │   │   ├── contextPanel.tsx / contextView.tsx / contextModal.tsx
│   │   │   ├── fleetView.tsx / overviewPanel.tsx / settingsCard.tsx
│   │   │   ├── taskProgressView.tsx / taskProgressCard.tsx
│   │   │   └── agentSwitcherPanel.tsx
│   │   ├── taskProgressStore.ts     # 任务进度 localStorage Store
│   │   ├── agentsStore.ts           # 多 Agent 注册表 localStorage Store
│   │   ├── reserve.ts / dna.ts / cost.ts / balance.ts / ...
│   │   └── i18n/                    # zh/en/de/es/fr/ja/pt/ru
│   ├── host/                        # 宿主端：会话投影、折叠、历史、路由
│   │   ├── index.ts                 # 宿主入口
│   │   ├── universalBridge.ts       # 跨环境桥接
│   │   ├── projection.ts / fold*.ts / history.ts / snapshotRoute.ts / ...
│   │   └── fleet.ts / overview*.ts / timeline.ts / ...
│   ├── bridge/index.ts              # 客户端侧桥接传输与上下文
│   ├── shared/                      # 纯逻辑（客户端/宿主/便携共用）
│   │   ├── taskProgressModel.ts     # 任务模型、状态权重、进度/ETA/下一步
│   │   ├── agentsRegistry.ts        # Agent 系统默认配置与状态
│   │   ├── agentAdapter.ts          # Agent 环境探测/Token 计数/同步
│   │   ├── assemble.ts / estimate.ts / pricing.ts / tps.ts / ...
│   │   └── types.ts
│   └── portable/mcpServer.ts        # 便携 stdio MCP 服务实现（16 工具）
├── portable/dsh-context/            # Agent Plugins 1.0.0 便携包
│   ├── plugin.json                  # manifest（含 Hermes trust 声明）
│   ├── mcp.json                     # stdio MCP 声明
│   ├── server/index.mjs             # 构建产物（src/portable/mcpServer.ts）
│   ├── skills/task-progress/SKILL.md
│   ├── skills/agent-coordination/SKILL.md
│   ├── desktop/plugin.js            # Hermes Desktop 侧边栏面板
│   ├── ai.workbuddy/                # WorkBuddy connector 声明
│   └── README.md
├── scripts/
│   ├── build.ts / build-portable.ts # 构建 lib/ 与便携 server
│   ├── check.sh / test.mjs          # 质量门与测试
│   ├── install-portable.sh          # Hermes 一键安装脚本
│   ├── watch.mjs / web.mjs          # 热重载与 Web 调试
│   └── portable/entry.ts            # 便携 MCP 入口
├── tests/                           # 210 个 *.spec.ts 测试文件
│   ├── shared/ client/ host/ portable/ compat/ scripts/
│   └── assertions.ts / baselines.ts / ...
├── docs/                            # compatibility.md 等设计文档
├── locale/                          # 插件元数据多语言
├── data/recoms.json                 # 推荐卡片数据
└── README.md
```

### 2. 原有模块的作用

- **`src/host/`**：宿主端集成。负责读取会话投影与历史（`projection.ts`、`history.ts`）、把请求记录折叠成上下文结构（`fold.ts`、`foldCache.ts`、`foldState.ts` 等）、提供快照与路由接口（`snapshotRoute.ts`、`watchRoute.ts`、`detail.ts`、`timeline.ts`）、Token/成本/余额/概览聚合（`requestLedger.ts`、`cost.ts`、`overview*.ts`、`pricing.ts`、`balance.ts`）、Fleet 数据（`fleet.ts`、`fleetSeries.ts`）与技能/推荐（`skills.ts`、`recoms.ts`）。
- **`src/client/`**：客户端。入口 `index.ts` 注册会话视图标签、侧边栏面板、`/context` 命令、设置页、任务进度标签与 Fleet 标签；组件渲染上下文面板、时间线、浏览器、Fleet、设置与任务进度；`reserve.ts`/`dna.ts`/`cost.ts`/`balance.ts` 等负责展示计算；`i18n/` 提供 8 语言。
- **`src/shared/`**：纯逻辑，不依赖 DOM/Node。包含 `assemble.ts`（上下文组装）、`estimate.ts`（Token 估算）、`pricing.ts`/`priceIdentity.ts`（定价）、`tps.ts`（速率）、`categories.ts`、`types.ts`，以及新增的任务模型与 Agent 模型。
- **`src/bridge/`**：客户端侧桥接层，`createUniversalClientTransport`、`createUniversalClientContext`。
- **`src/host/universalBridge.ts`**：宿主侧通用桥接，`createUniversalStore`、`createUniversalHostBridge`、`mountUniversalPlugin`。

### 3. 新增模块结构

| 模块         | 文件                                                                  | 作用                                                                                             |
| ------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 任务模型     | `src/shared/taskProgressModel.ts`                                     | 类型、状态权重、进度/里程碑/ETA/阶段进度/下一步建议、默认快照、解析与序列化                      |
| 任务 Store   | `src/client/taskProgressStore.ts`                                     | `localStorage` 持久化（key `dsh-context:task-progress:v1`）、增删改、跨标签页 `storage` 事件同步 |
| 任务视图     | `src/client/components/taskProgressView.tsx`                          | 任务进度主页面（项目/阶段/任务/证据/交接/建议/ETA）                                              |
| 任务卡片     | `src/client/components/taskProgressCard.tsx`                          | 概览卡片                                                                                         |
| 任务标签     | `src/client/taskProgressTab.ts`                                       | 注册「任务进度」标签                                                                             |
| Agent 模型   | `src/shared/agentsRegistry.ts`                                        | 4 个 Agent 系统默认配置、状态、上下文快照、解析                                                  |
| Agent 适配器 | `src/shared/agentAdapter.ts`                                          | 环境探测、Token 计数、上下文同步（`createHermesAdapter` 等）                                     |
| Agent Store  | `src/client/agentsStore.ts`                                           | `localStorage` key `dsh-context:agents-registry`                                                 |
| Agent 切换器 | `src/client/components/agentSwitcherPanel.tsx`                        | 切换当前 Agent、显示状态与上下文                                                                 |
| 便携 MCP     | `src/portable/mcpServer.ts` → `portable/dsh-context/server/index.mjs` | 16 个工具、JSON 存储、stdin/stdout JSON-RPC 2.0                                                  |
| 桌面面板     | `portable/dsh-context/desktop/plugin.js`                              | Hermes Desktop 侧边栏入口与页面                                                                  |
| 桥接         | `src/host/universalBridge.ts`、`src/bridge/index.ts`                  | 跨运行环境宿主-客户端桥接                                                                        |

### 4. 各模块之间的关系

```text
shared/taskProgressModel.ts ──► client/taskProgressStore.ts ──► components/taskProgressView.tsx
        │                              │
        │                              └──► localStorage (dsh-context:task-progress:v1)
        └──► portable/mcpServer.ts ──► portable/dsh-context/server/index.mjs ──► task-progress.json
shared/agentsRegistry.ts + agentAdapter.ts ──► client/agentsStore.ts ──► agentSwitcherPanel.tsx
        └──► portable/mcpServer.ts ──► agents.json
portable/dsh-context/desktop/plugin.js ──► 读取 task-progress.json / agents.json（ctx.files）
host/universalBridge.ts + bridge/index.ts ──► 多运行环境桥接
```

### 5. 任务和项目数据结构

核心类型（`src/shared/taskProgressModel.ts`）：

```ts
Project { id, name, description?, sessionId?, createdAt, updatedAt, stages[], tasks[], handoffs[] }
Stage { id, name, order, description? }
SubTask { id, stageId, title, description?, status, ownerRole, estimatedMinutes, actualMinutes,
          evidence[], dependencies?, updatedAt, blockedReason? }
Evidence { id, kind, label, target?, passed, timestamp, authorRole }
AgentHandoff { id, fromRole, toRole, taskId?, summary, timestamp }
TaskProgressSnapshot { version, activeProjectId, projects[] }
```

- `TaskStatus`：`PENDING | IN_PROGRESS | IMPLEMENTED | TESTED | VERIFIED | BLOCKED`
- `AgentRole`：`planner | architect | coder | tester | reviewer | debugger | deployer`
- `EvidenceKind`：`code | test | build | lint | review | deploy | note`
- `NextAction { id, taskId?, stageId?, recommendedRole, priority, actionType, title }`，`actionType` 为 `implement | test | verify | unblock | handoff | complete`

### 6. 进度计算规则

- **状态权重**（`STATUS_WEIGHTS`）：`PENDING 0`、`BLOCKED 0.1`、`IN_PROGRESS 0.25`、`IMPLEMENTED 0.6`、`TESTED 0.85`、`VERIFIED 1`。
- **任务权重**：`estimatedMinutes > 0 ? estimatedMinutes : 1`。
- **客观进度**：`objectivePercent = round( Σ(权重 × 状态权重) / Σ权重 × 100 )`。
- **里程碑**：`implementedPercent` 统计状态 ≥ IMPLEMENTED 的权重占比；`testedPercent` 统计 ≥ TESTED；`verifiedPercent` 仅统计 VERIFIED。
- **阶段进度**：`calculateStageProgress` 按 `stageId` 过滤后复用上述公式，并汇总预估/实际/剩余工时。

### 7. 本地数据保存方式

- **DSH 客户端**：`localStorage`，key 为 `dsh-context:task-progress:v1`（任务进度）与 `dsh-context:agents-registry`（Agent 注册表）；Store 监听 `storage` 事件实现跨标签页同步，读写异常有兜底（无法读取时返回默认快照）。
- **便携 MCP 服务**：数据目录优先取 `DSH_CONTEXT_DATA_DIR`，未设置时取 Hermes 插件数据目录（Windows `%APPDATA%\Hermes\plugin-files\data\dsh-context`、macOS `~/Library/Application Support/Hermes/plugin-files/data/dsh-context`、Linux `$XDG_CONFIG_HOME/Hermes/plugin-files/data/dsh-context`），再回退到 `~/.dsh-context`；文件为 `task-progress.json` 与 `agents.json`。
- **Hermes Desktop 面板**：通过 `ctx.files.readText('data', ...)` 读取插件自带数据目录的同名 JSON 文件（与 MCP 服务默认目录一致），自带目录无文件时尝试用户授权目录。

### 8. ETA 计算逻辑

`predictProjectEta(tasks, now)`：

- `remainingMinutes = Σ est × (1 − 状态权重)`；`completedMinutes = Σ est × 状态权重`；`totalEstimatedMinutes = Σ est`；`actualMinutes = Σ act`。
- 速率比：仅统计 `est > 0 && act > 0 && 状态权重 > 0` 的任务，`rawVelocity = Σact / Σ(est × 状态权重)`，钳制到 `[0.5, 2.5]`，保留两位小数作为 `velocityRatio`。
- `predictedMinutes = round(remainingMinutes × velocityRatio)`。
- `estimatedCompletionAt`：无任务时为 `null`；`predictedMinutes === 0` 时为 `now`；否则 `now + predictedMinutes × 60000`。
- `confidence`：`high`（有实际工时的任务 ≥3 且占比 ≥50%）、`medium`（≥1）、`low`（其余）。

### 9. Agent 任务记录机制

- **角色分工**：`SubTask.ownerRole` 记录负责角色；`assignTaskRole` 在角色变化时自动追加 `AgentHandoff`。
- **状态驱动的自动交接**：`updateTaskStatus` 用 `recommendedRoleForStatus` 推导推荐角色（IMPLEMENTED→tester、TESTED→reviewer、BLOCKED→debugger、VERIFIED→deployer），角色变化时自动记录交接。
- **交接历史**：`project.handoffs` 保存所有交接（新记录在前），UI 显示双方角色、任务、摘要、时间。
- **多 Agent 注册表**：`AgentsRegistryState { activeAgentId, agents }`，每个 Agent 记录 `enabled`、`status`（connected/standby/disconnected/error）、`endpoint`、`autoSync`、`context`（usedTokens/contextWindow/activeModel/activeSessionId/turns/toolCalls/lastSyncAt）与 `lastError`。

### 10. 测试与验证机制

- 测试文件位于 `tests/`（210 个 `*.spec.ts`），按 `shared/`、`client/`、`host/`、`portable/`、`compat/`、`scripts/` 分类。
- 质量门：`pnpm run check` 依次执行 `bun fmt`、`bun lint --fix`、`typecheck`、`bun test --coverage`（`bunfig.toml` 要求 100% 行/函数覆盖率）。
- 单项测试：`bun test tests/shared/taskProgress.spec.ts -t "<case>"`（`pnpm test <path>` 可对子集运行并统计覆盖率）。
- 已知情况：`tests/compat/matrix.spec.ts` 需要本地 deepseek-harness 克隆（设置 `DSH_REPO`），否则跳过；全量并行测试在负载高时可能出现时序敏感失败，需重跑确认。
- 便携 MCP 可用 `tests/portable/mcpServer.spec.ts` 验证；桌面面板需通过 Hermes 的 `hermes_cli/plugin_validate_desktop.py` 准入检查。

### 11. 如何新增其他 Agent

1. 在 `src/shared/agentsRegistry.ts`：扩展 `AgentSystemId` 联合类型、`AGENT_SYSTEM_ORDER`、`AGENT_DEFAULT_CONFIGS` 与 `isAgentSystemId`。
2. 在 `src/shared/agentAdapter.ts`：增加 `ENV_SIGNATURES` 条目与 `createXxxAdapter` 工厂，并在 `createAgentAdapter`、`createAgentAdapterRegistry` 中注册。
3. 在 `src/portable/mcpServer.ts`：更新 `requireAgentId` 允许的 id 集合与工具描述。
4. 更新 `src/client/i18n/*.json` 中的 Agent 名称文案与 `agentSwitcherPanel.tsx` 的展示。
5. 在 `tests/shared/agentsRegistry.spec.ts`、`tests/shared/agentAdapter.spec.ts`、`tests/portable/mcpServer.spec.ts` 补充用例。
6. 若需要桌面端展示，同步 `portable/dsh-context/desktop/plugin.js` 的 Agents 卡片（已自动遍历 `agents.json`）。

### 12. 如何扩展未来功能

- **新增任务字段**：改 `taskProgressModel.ts` 的类型与 `parseSubTask`/`serializeTaskProgressSnapshot`，并同步 `mcpServer.ts` 的工具参数与测试。
- **新增 MCP 工具**：在 `src/portable/mcpServer.ts` 的 `TOOLS` 与 `runTool` 中实现，然后 `pnpm run build:portable` 重新生成 `portable/dsh-context/server/index.mjs`。
- **新增界面区块**：在 `taskProgressView.tsx` 增加组件，文案加到 `src/client/i18n/` 全部 8 个语言文件。
- **新增桌面面板**：修改 `portable/dsh-context/desktop/plugin.js`，保持只使用 `@hermes/plugin-sdk` 与 `react`，通过官方准入检查。

### 13. 如何运行开发环境和测试

```bash
# 安装依赖
bun install

# 构建主插件（lib/index.js、lib/client.js、lib/bridge.js）
pnpm run build

# 构建便携 MCP 服务
pnpm run build:portable

# 运行测试
pnpm test

# 完整质量门（fmt + lint + typecheck + 覆盖率测试）
pnpm run check

# 本地热重载开发
pnpm run watch

# 本地 Web 调试
pnpm run web
```

---

## 五、实际使用场景

### 普通用户场景

- 你用 AI 开发一个桌面小工具：打开「任务进度」看到项目完成了 65%，还有 1 个任务待开始、1 个已实现待测试；「下一步建议」提示“待测试”和“待验证”；「ETA 预测」显示预计剩余约 1 小时（低置信度，因为还没有实际工时数据）。你据此安排下一步，并让 AI 在测试通过后记录证据、推进状态。
- 对话越来越长、回答开始变差：打开「当前上下文」看到已用接近窗口上限、压缩触发线就在附近，于是开启新会话或清理无关上下文。

### 开发者场景

- 多个 Agent 协作：Hermes 负责架构（`architect`）、Codex 负责编码（`coder`）、WorkBuddy 负责测试（`tester`）。每完成一个阶段，任务交接历史自动记录角色变化；你展开任务查看证据（测试命令、构建结果、关联文件）判断是否真的完成，而不是听 AI 口头汇报。
- 交付前审计：按状态筛选 `IMPLEMENTED` 和 `BLOCKED` 的任务，逐个检查是否缺少测试/验证证据，避免把“写完代码”当成“可交付”。

---

## 六、功能状态和真实性说明

### 已实现（代码存在）

- 原有 Context 监控、上下文上下限检查、Token 统计、成本/余额、Context Insights、Fleet、技能面板、推荐卡片、8 语言界面。
- 新增任务模型、状态权重进度、阶段/任务/证据/交接管理、ETA、下一步建议、多 Agent 注册表与切换器。
- 便携 Agent Plugins 1.0.0 包：2 个技能 + 本地 stdio MCP 服务 + 16 个工具。
- 桌面端「上下文洞察」面板：`desktop/plugin.js`。
- Universal Bridge。

### 已测试（自动化测试覆盖）

- `tests/` 下 210 个 spec 文件；`pnpm run check` 的 fmt、lint、typecheck 均通过，覆盖率门全部达标。
- 全量测试在 16x 并行下偶发时序敏感失败：曾以 3931 pass / 0 fail 全绿通过，也出现过 3931 pass / 180 skip / 1 fail（重跑可过），因此不标记为“全部通过”。

### 已验证（有实际运行证据）

- 便携 MCP 服务在隔离数据目录下端到端验证：`initialize`、`tools/list`（16 工具）、建项目→加阶段→加任务→记录证据→更新为 `VERIFIED`→`get_metrics` 返回 `objectivePercent: 100` / `verifiedPercent: 100`、Agent 注册表写入与读取、重启后数据持久化。
- 便携包自包含：`server/index.mjs` 仅使用 Node 内置模块，无硬编码本机路径，数据目录由 `DSH_CONTEXT_DATA_DIR` 或 Hermes 插件数据目录决定。
- 桌面面板通过 Hermes 官方 `plugin_validate_desktop.py` 准入检查（`REFUSALS: []`、`REVIEW: []`），并已通过官方 `reconcile_desktop_halves_report` 发布到本机 `desktop-plugins/dsh-context/`；`register(ctx)` 模拟确认注册了页面、侧边栏导航（label「上下文洞察」）与命令面板三项。
- Hermes 中 `hermes plugins doctor dsh-context` 通过（runtime discovery、manifest parsing、import、registration）。

### 尚未实现

- 跨设备云端同步（当前仅本地持久化）。
- 独立的历史进度记录/趋势曲线（现有时间信息来自任务 `updatedAt`、证据时间戳与交接历史，不保存历史快照序列）。
- 独立的文件变更/diff 记录系统（文件级信息通过 `Evidence.target` 记录）。
- 任务状态 `FAILED`（失败通过证据“未通过”或 `BLOCKED` 表达）。
- ETA 的 `UNKNOWN` 置信度（实际为 `high`/`medium`/`low`）。

### 暂时不可用 / 待确认

- **Hermes 插件市场搜索与点击安装**：`dsh-context` 条目已提交官方 catalog PR（`NousResearch/hermes-agent` PR #178229），**尚未合并**；合并前市场里搜不到。
- **桌面端左侧入口实际渲染**：已发布到本机 `desktop-plugins/dsh-context/`，需重启 Hermes Desktop 后确认；首次打开页面需授权一次数据目录（`ctx.files.requestFolder`）。
- **Hermes Desktop 左侧入口的数据读取**：依赖你授权包含 `task-progress.json` / `agents.json` 的目录，否则页面只显示授权引导。

---

## 七、文档维护与许可证

### 文档维护要求

- 保留原有 README 中仍然有效的内容，不因新增功能删除重要说明。
- 新增功能必须同步更新本文档；操作步骤需与实际界面一致，代码结构与技术说明需与真实代码一致。
- 每次重要功能更新时同步维护本文档，并确保普通用户与开发者都能独立理解和使用。
- 若某项能力尚未实现或暂时不可用，必须在本节第 6 部分如实标注，不得写成已完成。

### 许可证

Apache-2.0
