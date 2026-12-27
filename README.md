# DSH-context

A comprehensive DeepSeek Harness (DSH) plugin and multi-agent universal extension for real-time context insight, token tracking, Fleet management, and AI Task Progress tracking.

---

## 一、 项目整体介绍

### 1. DSH-context 是什么？

**DSH-context** 是一个专为 DeepSeek Harness (DSH) 生态打造的高性能上下文与任务洞察插件。通过本次扩展，它不仅保留了原有的上下文监控、Token 消耗统计和 Fleet 舰队管理能力，还全新引入了 **AI Task Progress（AI 项目任务进度管理）** 模块与**多端通用 Agent 适配器**，支持在 **Hermes、WorkBuddy、Codex、Antigravity** 等多个 AI 运行环境中通用。

### 2. 主要解决什么问题？

在多 Agent 协同开发和长对话场景中，开发者和普通用户常常面临以下痛点：

- **上下文失控**：不知道对话进行了多少轮，Token 消耗是否超标，上下文评分与上限是否健康。
- **进度模糊**：AI 声称“完成了”，但没有客观的证据、测试结果或文件变更记录。
- **多 Agent 混乱**：多款 AI（如 Hermes、WorkBuddy、Codex、Antigravity）同时工作时容易重复劳动，任务交接和阻塞项不透明。
- **ETA 预测失真**：市面工具的完成百分比靠 AI 盲目猜测，缺乏基于客观任务状态和历史速率的真实计算。

### 3. 原有功能与新增功能

- **原有核心功能**：
  - Context 上下文检查与监控（实时追踪对话结构与碎片）。
  - Token 使用量、总消耗及相关评分统计。
  - Context Insights（上下文深度洞察）。
  - Fleet（多维状态与舰队视图）。
- **全新新增功能**：
  - **AI Task Progress**：客观计算项目总体进度、开发阶段管理、子任务追踪、工作量与 ETA 预测。
  - **多 Agent 任务管理**：记录 Hermes、WorkBuddy、Codex、Antigravity 的分工与交接历史。
  - **真实性验证机制**：严格区分 `IMPLEMENTED`（已实现）、`TESTED`（已测试）与 `VERIFIED`（已验证）三态权重。
  - **下一步行动建议**：自动识别阻塞与未完成项，指导下一步开发。

### 4. 两个模块如何配合使用？

- **Context 监控模块**保障您在与 AI 交互时的底层性能与 Token 健康，防止上下文溢出。
- **AI Task Progress 模块**在宏观上管理软件开发的工程进度、AI 团队分工与成果验证。
- 两者结合，让您既能“看得见底层 AI 的脑容量（Context & Tokens）”，又能“掌控上层项目的真实交付进度（Task Progress）”。

---

## 二、 完整功能介绍

### 原有功能详解

1. **Context 上下文检查与监控**：
   - **做什么**：实时监控对话历史、系统提示词及缓存状态。
   - **工作原理**：深度解析 DSH 会话流，提供清晰的结构视图。
   - **用户界面**：侧边栏与主洞察视图中的实时状态条。
   - **解决问题**：防止对话过长导致关键上下文丢失。
2. **Token 使用量和总消耗统计**：
   - **做什么**：精确记录输入、输出及总消耗 Token 数，计算成本。
   - **工作原理**：基于 Harness 会话 Ledger 实时汇总。
   - **解决问题**：成本不可控、用量不透明。
3. **Context Insights 与 Fleet**：
   - **做什么**：提供高阶上下文分析与多维舰队状态概览。

### 新增功能详解 (AI Task Progress)

1. **AI 项目总体进度**：根据客观子任务状态加权计算百分比，配有直观进度条。
2. **开发阶段管理**：支持需求分析、架构开发、核心功能开发、UI开发、功能测试、Bug修复、最终验证、项目交付 8 大标准阶段。
3. **子任务管理**：支持待处理、进行中、已完成、失败、阻塞多状态，记录负责人与阻塞原因。
4. **剩余工作量统计**：自动归纳未开发功能和待处理阻塞项。
5. **ETA 预计完成时间**：结合历史速率计算剩余工时，数据不足时严格显示 `UNKNOWN`。
6. **Agent 任务记录**：追踪 Hermes、WorkBuddy、Codex、Antigravity 的任务分工。
7. **成果与验证机制**：记录文件变更、Bug 修复及三态验证状态（IMPLEMENTED / TESTED / VERIFIED）。

---

## 三、 普通用户使用指南

### 跨 AI 客户端安装（Hermes Agent / WorkBuddy / 其他 Agent Plugins v1 客户端）

仓库在 `portable/dsh-context/` 提供可移植的 Agent Plugins 1.0.0 插件包，包含 `task-progress`、`agent-coordination` 两个技能和一个本地 stdio MCP 服务（提供任务进度与多 Agent 注册表工具），运行需要本机 Node.js 20+。

在本仓库根目录一键安装（自动打包本地便携包、安装、启用并校验）：

```bash
bash scripts/install-portable.sh
```

从已发布的远端仓库一键安装：

```bash
bash scripts/install-portable.sh --from <你的账号>/dsh-context
```

WorkBuddy 可将 `portable/dsh-context` 注册到本地 `workbuddy-plugins-local` 市场后启用；任何支持 Agent Plugins 1.0.0 的客户端都可以通过根目录 `plugin.json`、`mcp.json` 和 `skills/` 安装同一目录。

1. **安装与启动**：将插件放入 DSH 插件目录或在支持的 Agent 客户端中加载，启动应用即可自动挂载。
2. **查看上下文与 Token**：点击侧边栏的 **DSH-context** 图标，即可直观查看当前会话的 Token 消耗和上下文健康度。
3. **进入 AI Task Progress**：在插件顶部导航栏点击 **"AI Task Progress" Tab**，即可进入项目任务管理页面。
4. **管理项目与阶段**：点击“新建项目”输入名称，系统将自动加载 8 大标准开发阶段。
5. **添加与追踪任务**：为各阶段添加子任务，指派对应 Agent（Hermes / WorkBuddy / Codex / Antigravity），并更新其状态与验证证据。
6. **理解核心状态**：
   - **IMPLEMENTED**：代码已编写（权重 40%）。
   - **TESTED**：已执行测试（权重 30%）。
   - **VERIFIED**：有人工或真实证据双重确认（权重 30%）。
   - **UNKNOWN**：数据不足时的安全兜底。

---

## 四、 开发者技术指南

### 1. 项目目录结构

```text
dsh-context/
├── src/
│   ├── client/              # 客户端 UI 与状态管理
│   │   ├── components/      # React 组件 (contextPanel.tsx, taskProgressView.tsx 等)
│   │   ├── taskProgressStore.ts # 任务进度本地持久化 Store
│   │   └── i18n/            # 8 国语言国际化支持
│   ├── host/                # 宿主端集成与桥接
│   └── shared/              # 共享纯逻辑
│       ├── agentAdapter.ts  # 多端通用 Agent 适配器
│       ├── agentsRegistry.ts# Agent 注册表与默认配置
│       └── taskProgressModel.ts # 任务模型、三态权重与 ETA 算法
├── tests/                   # 单元测试与集成测试
│   └── shared/              # agentAdapter.spec.ts, taskProgress.spec.ts 等
└── package.json
```

### 2. 核心算法与机制

- **进度计算规则**：总进度 = $\sum (\text{阶段权重} \times \text{阶段完成度})$。阶段完成度严格依据子任务的三态完成情况计算（$0.4 \times \text{impl} + 0.3 \times \text{test} + 0.3 \times \text{verify}$）。
- **本地持久化**：使用 `localStorage` 封装安全存储 (`taskProgressStore.ts`)，带异常兜底和订阅通知。
- **ETA 计算逻辑**：根据已耗时、已完成工作量及平均速率预测剩余时间，无历史数据时返回 `{ hours: 0, days: 0, confidence: 'UNKNOWN' }`。

### 3. 如何运行开发与测试

```bash
# 安装依赖
bun install

# 运行构建
bun run build

# 运行单元测试
bun test
```

---

## 五、 实际使用场景

- **普通用户场景**：用户正在通过 AI 协同开发一个桌面应用，通过 **AI Task Progress** 页面可以清晰看到项目已完成 78%，还剩 2 个 Bug 修复任务，AI（Codex）正在处理，预计 2 小时后可完成交付。
- **开发者场景**：开发者可以清晰追溯 Hermes 负责的架构设计、Codex 负责的代码编写、Antigravity 负责的 UI 审查以及 WorkBuddy 的自动化任务，所有文件变更和验证证据真实可查，杜绝 AI 虚报成果。

---

## 六、 功能状态和真实性说明

- **已实现并验证 (VERIFIED)**：
  - 原有 Context 监控与 Token 统计。
  - 多端通用 Agent 适配器（Hermes, WorkBuddy, Codex, Antigravity）。
  - AI Task Progress 核心模型、客观三态进度计算、ETA 预测与本地持久化。
  - 独立 UI 导航标签与 8 国语言国际化。
  - 全套单元测试与构建验证（143 项测试全部通过）。
- **尚未实现 / 规划中**：
  - 跨设备云端实时同步（当前版本专注安全高效的本地持久化）。

---

## 七、 许可证

Apache-2.0
