// scripts/portable/entry.ts
import { createInterface } from "node:readline";

// src/portable/mcpServer.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// src/shared/agentsRegistry.ts
var AGENT_SYSTEM_ORDER = ["hermes", "workbuddy", "codex", "antigravity"];
var CONNECTION_STATUSES = ["connected", "standby", "disconnected", "error"];
var AGENT_DEFAULT_CONFIGS = {
  hermes: {
    id: "hermes",
    label: "Hermes",
    nativeLabel: "Hermes",
    shortCode: "HM",
    accentColor: "#3b82f6",
    endpoint: "http://127.0.0.1:8787/hermes",
    transport: "mcp-rpc",
    defaultModel: "hermes-agent",
    contextWindow: 128000,
    autoSync: true,
    capabilities: { streaming: true, toolCalls: true, subagents: true, mcp: true, contextExport: true }
  },
  workbuddy: {
    id: "workbuddy",
    label: "WorkBuddy",
    nativeLabel: "WorkBuddy",
    shortCode: "WB",
    accentColor: "#10b981",
    endpoint: "http://127.0.0.1:9120/workbuddy",
    transport: "local-daemon",
    defaultModel: "workbuddy-core",
    contextWindow: 128000,
    autoSync: true,
    capabilities: { streaming: true, toolCalls: true, subagents: false, mcp: true, contextExport: true }
  },
  codex: {
    id: "codex",
    label: "Codex",
    nativeLabel: "Codex",
    shortCode: "CX",
    accentColor: "#f59e0b",
    endpoint: "stdio://codex-cli",
    transport: "cli-bridge",
    defaultModel: "codex-1",
    contextWindow: 192000,
    autoSync: true,
    capabilities: { streaming: true, toolCalls: true, subagents: true, mcp: true, contextExport: true }
  },
  antigravity: {
    id: "antigravity",
    label: "Antigravity",
    nativeLabel: "反重力 (Antigravity)",
    shortCode: "AG",
    accentColor: "#8b5cf6",
    endpoint: "ipc://antigravity-bridge",
    transport: "ide-extension",
    defaultModel: "gemini-2.5-pro",
    contextWindow: 1e6,
    autoSync: true,
    capabilities: { streaming: true, toolCalls: true, subagents: true, mcp: true, contextExport: true }
  }
};
function isAgentSystemId(value) {
  return value === "hermes" || value === "workbuddy" || value === "codex" || value === "antigravity";
}
function createDefaultAgentState(id, overrides) {
  const config = AGENT_DEFAULT_CONFIGS[id];
  return {
    id,
    enabled: true,
    status: id === "hermes" ? "connected" : "standby",
    endpoint: config.endpoint,
    autoSync: config.autoSync,
    ...overrides,
    context: { usedTokens: 0, contextWindow: config.contextWindow, activeModel: config.defaultModel, activeSessionId: null, turns: 0, toolCalls: 0, lastSyncAt: null, ...overrides?.context }
  };
}
function createInitialAgentsRegistryState(activeAgentId = "hermes") {
  return {
    activeAgentId,
    agents: { hermes: createDefaultAgentState("hermes"), workbuddy: createDefaultAgentState("workbuddy"), codex: createDefaultAgentState("codex"), antigravity: createDefaultAgentState("antigravity") }
  };
}
function switchActiveAgent(state, id) {
  if (state.activeAgentId === id)
    return state;
  const target = state.agents[id];
  const nextTarget = target.status === "disconnected" ? { ...target, status: "standby" } : target;
  return { activeAgentId: id, agents: nextTarget === target ? state.agents : { ...state.agents, [id]: nextTarget } };
}
function updateAgentRuntime(state, id, patch) {
  const prev = state.agents[id];
  const next = { ...prev, ...patch, context: patch.context ? { ...prev.context, ...patch.context } : prev.context };
  return { ...state, agents: { ...state.agents, [id]: next } };
}
function updateAgentContext(state, id, patch) {
  const prev = state.agents[id];
  return { ...state, agents: { ...state.agents, [id]: { ...prev, context: { ...prev.context, ...patch } } } };
}
function isAgentConnectionStatus(value) {
  return typeof value === "string" && CONNECTION_STATUSES.includes(value);
}
function sanitizeAgentContext(id, raw) {
  const defaults = AGENT_DEFAULT_CONFIGS[id];
  return {
    usedTokens: typeof raw.usedTokens === "number" && Number.isFinite(raw.usedTokens) && raw.usedTokens >= 0 ? raw.usedTokens : 0,
    contextWindow: typeof raw.contextWindow === "number" && Number.isFinite(raw.contextWindow) && raw.contextWindow > 0 ? raw.contextWindow : defaults.contextWindow,
    activeModel: typeof raw.activeModel === "string" && raw.activeModel !== "" ? raw.activeModel : defaults.defaultModel,
    activeSessionId: typeof raw.activeSessionId === "string" ? raw.activeSessionId : null,
    turns: typeof raw.turns === "number" && Number.isFinite(raw.turns) && raw.turns >= 0 ? raw.turns : 0,
    toolCalls: typeof raw.toolCalls === "number" && Number.isFinite(raw.toolCalls) && raw.toolCalls >= 0 ? raw.toolCalls : 0,
    lastSyncAt: typeof raw.lastSyncAt === "number" && Number.isFinite(raw.lastSyncAt) ? raw.lastSyncAt : null
  };
}
function parseAgentsRegistryState(raw, defaultAgentId = "hermes") {
  const fallback = createInitialAgentsRegistryState(defaultAgentId);
  if (!raw)
    return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object")
      return fallback;
    const activeAgentId = isAgentSystemId(parsed.activeAgentId) ? parsed.activeAgentId : fallback.activeAgentId;
    const agents = { ...fallback.agents };
    const storedAgents = parsed.agents;
    if (storedAgents !== undefined && storedAgents !== null && typeof storedAgents === "object") {
      for (const id of AGENT_SYSTEM_ORDER) {
        const stored = storedAgents[id];
        if (stored !== null && stored !== undefined && typeof stored === "object") {
          const rec = stored;
          agents[id] = createDefaultAgentState(id, {
            enabled: typeof rec.enabled === "boolean" ? rec.enabled : true,
            status: isAgentConnectionStatus(rec.status) ? rec.status : undefined,
            endpoint: typeof rec.endpoint === "string" && rec.endpoint.trim() !== "" ? rec.endpoint : AGENT_DEFAULT_CONFIGS[id].endpoint,
            autoSync: typeof rec.autoSync === "boolean" ? rec.autoSync : AGENT_DEFAULT_CONFIGS[id].autoSync,
            lastError: typeof rec.lastError === "string" ? rec.lastError : undefined,
            context: rec.context !== null && rec.context !== undefined && typeof rec.context === "object" ? sanitizeAgentContext(id, rec.context) : undefined
          });
        }
      }
    }
    return { activeAgentId, agents };
  } catch {
    return fallback;
  }
}

// src/shared/taskProgressModel.ts
var TASK_PROGRESS_VERSION = 1;
var AGENT_ROLES = ["planner", "architect", "coder", "tester", "reviewer", "debugger", "deployer"];
var TASK_STATUSES = ["PENDING", "IN_PROGRESS", "IMPLEMENTED", "TESTED", "VERIFIED", "BLOCKED"];
var EVIDENCE_KINDS = ["code", "test", "build", "lint", "review", "deploy", "note"];
var STATUS_WEIGHTS = { PENDING: 0, BLOCKED: 0.1, IN_PROGRESS: 0.25, IMPLEMENTED: 0.6, TESTED: 0.85, VERIFIED: 1 };
var VALID_ROLE_SET = new Set(AGENT_ROLES);
var VALID_STATUS_SET = new Set(TASK_STATUSES);
var VALID_EVIDENCE_SET = new Set(EVIDENCE_KINDS);
function isAgentRole(value) {
  return typeof value === "string" && VALID_ROLE_SET.has(value);
}
function isTaskStatus(value) {
  return typeof value === "string" && VALID_STATUS_SET.has(value);
}
function isEvidenceKind(value) {
  return typeof value === "string" && VALID_EVIDENCE_SET.has(value);
}
function countStatuses(tasks) {
  let PENDING = 0;
  let IN_PROGRESS = 0;
  let IMPLEMENTED = 0;
  let TESTED = 0;
  let VERIFIED = 0;
  let BLOCKED = 0;
  for (const task of tasks) {
    if (task.status === "PENDING")
      PENDING += 1;
    else if (task.status === "IN_PROGRESS")
      IN_PROGRESS += 1;
    else if (task.status === "IMPLEMENTED")
      IMPLEMENTED += 1;
    else if (task.status === "TESTED")
      TESTED += 1;
    else if (task.status === "VERIFIED")
      VERIFIED += 1;
    else
      BLOCKED += 1;
  }
  return { total: tasks.length, PENDING, IN_PROGRESS, IMPLEMENTED, TESTED, VERIFIED, BLOCKED };
}
function taskWeightValue(task) {
  return task.estimatedMinutes > 0 ? task.estimatedMinutes : 1;
}
function calculateObjectivePercent(tasks) {
  if (tasks.length === 0)
    return 0;
  let totalWeight = 0;
  let earnedWeight = 0;
  for (const task of tasks) {
    const w = taskWeightValue(task);
    totalWeight += w;
    earnedWeight += w * STATUS_WEIGHTS[task.status];
  }
  return Math.round(earnedWeight / totalWeight * 100);
}
function calculateMilestonePercents(tasks) {
  if (tasks.length === 0)
    return { implementedPercent: 0, testedPercent: 0, verifiedPercent: 0 };
  let totalWeight = 0;
  let implementedWeight = 0;
  let testedWeight = 0;
  let verifiedWeight = 0;
  for (const task of tasks) {
    const w = taskWeightValue(task);
    totalWeight += w;
    if (task.status === "IMPLEMENTED" || task.status === "TESTED" || task.status === "VERIFIED")
      implementedWeight += w;
    if (task.status === "TESTED" || task.status === "VERIFIED")
      testedWeight += w;
    if (task.status === "VERIFIED")
      verifiedWeight += w;
  }
  return {
    implementedPercent: Math.round(implementedWeight / totalWeight * 100),
    testedPercent: Math.round(testedWeight / totalWeight * 100),
    verifiedPercent: Math.round(verifiedWeight / totalWeight * 100)
  };
}
function predictProjectEta(tasks, now = Date.now()) {
  let totalEstimatedMinutes = 0;
  let actualMinutes = 0;
  let completedMinutes = 0;
  let remainingMinutes = 0;
  let earnedForVelocity = 0;
  let actualForVelocity = 0;
  let progressedWithActual = 0;
  for (const task of tasks) {
    const est = Math.max(0, task.estimatedMinutes);
    const act = Math.max(0, task.actualMinutes);
    const weight = STATUS_WEIGHTS[task.status];
    totalEstimatedMinutes += est;
    actualMinutes += act;
    completedMinutes += est * weight;
    remainingMinutes += est * (1 - weight);
    if (est > 0 && act > 0 && weight > 0) {
      earnedForVelocity += est * weight;
      actualForVelocity += act;
      progressedWithActual += 1;
    }
  }
  const rawVelocity = earnedForVelocity > 0 ? actualForVelocity / earnedForVelocity : 1;
  const velocityRatio = Math.round(Math.min(2.5, Math.max(0.5, rawVelocity)) * 100) / 100;
  const roundedRemaining = Math.round(remainingMinutes);
  const predictedMinutes = Math.round(remainingMinutes * velocityRatio);
  const estimatedCompletionAt = tasks.length === 0 ? null : predictedMinutes === 0 ? now : now + predictedMinutes * 60000;
  let confidence = "low";
  if (progressedWithActual >= 3 && tasks.length > 0 && progressedWithActual / tasks.length >= 0.5)
    confidence = "high";
  else if (progressedWithActual >= 1)
    confidence = "medium";
  return {
    remainingMinutes: roundedRemaining,
    predictedMinutes,
    completedMinutes: Math.round(completedMinutes),
    totalEstimatedMinutes: Math.round(totalEstimatedMinutes),
    actualMinutes: Math.round(actualMinutes),
    velocityRatio,
    estimatedCompletionAt,
    confidence
  };
}
function calculateStageProgress(stage, tasks) {
  const stageTasks = tasks.filter((task) => task.stageId === stage.id);
  const counts = countStatuses(stageTasks);
  const objectivePercent = calculateObjectivePercent(stageTasks);
  const { verifiedPercent } = calculateMilestonePercents(stageTasks);
  let estimatedMinutes = 0;
  let actualMinutes = 0;
  let remainingMinutes = 0;
  for (const task of stageTasks) {
    const est = Math.max(0, task.estimatedMinutes);
    estimatedMinutes += est;
    actualMinutes += Math.max(0, task.actualMinutes);
    remainingMinutes += est * (1 - STATUS_WEIGHTS[task.status]);
  }
  return { stage, counts, objectivePercent, verifiedPercent, estimatedMinutes: Math.round(estimatedMinutes), actualMinutes: Math.round(actualMinutes), remainingMinutes: Math.round(remainingMinutes) };
}
function dependenciesReady(task, byId) {
  if (task.dependencies === undefined || task.dependencies.length === 0)
    return true;
  for (const depId of task.dependencies) {
    const dep = byId.get(depId);
    if (dep !== undefined && dep.status !== "TESTED" && dep.status !== "VERIFIED")
      return false;
  }
  return true;
}
function computeNextActions(project) {
  const byId = new Map(project.tasks.map((task) => [task.id, task]));
  const actions = [];
  for (const task of project.tasks) {
    if (task.status === "BLOCKED") {
      actions.push({ id: `act-unblock-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: "debugger", priority: "high", actionType: "unblock", title: task.title });
    } else if (task.status === "TESTED") {
      actions.push({ id: `act-verify-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: "reviewer", priority: "high", actionType: "verify", title: task.title });
    } else if (task.status === "IMPLEMENTED") {
      actions.push({ id: `act-test-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: "tester", priority: "high", actionType: "test", title: task.title });
    } else if (task.status === "IN_PROGRESS") {
      actions.push({ id: `act-impl-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: task.ownerRole, priority: "medium", actionType: "implement", title: task.title });
    } else if (task.status === "PENDING" && dependenciesReady(task, byId)) {
      actions.push({ id: `act-start-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: task.ownerRole, priority: "medium", actionType: "implement", title: task.title });
    }
  }
  const priorityOrder = { high: 0, medium: 1, low: 2 };
  actions.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
  if (actions.length === 0 && project.tasks.length > 0 && project.tasks.every((task) => task.status === "VERIFIED")) {
    actions.push({ id: `act-complete-${project.id}`, recommendedRole: "deployer", priority: "low", actionType: "complete", title: project.name });
  }
  return actions;
}
function calculateProjectMetrics(project, now = Date.now()) {
  const counts = countStatuses(project.tasks);
  const objectivePercent = calculateObjectivePercent(project.tasks);
  const milestones = calculateMilestonePercents(project.tasks);
  const eta = predictProjectEta(project.tasks, now);
  const orderedStages = [...project.stages].sort((a, b) => a.order - b.order);
  const stageProgress = orderedStages.map((stage) => calculateStageProgress(stage, project.tasks));
  const nextActions = computeNextActions(project);
  return {
    counts,
    objectivePercent,
    implementedPercent: milestones.implementedPercent,
    testedPercent: milestones.testedPercent,
    verifiedPercent: milestones.verifiedPercent,
    eta,
    stageProgress,
    nextActions
  };
}
function recommendedRoleForStatus(status, fallback) {
  if (status === "IMPLEMENTED")
    return "tester";
  if (status === "TESTED")
    return "reviewer";
  if (status === "BLOCKED")
    return "debugger";
  if (status === "VERIFIED")
    return "deployer";
  return fallback;
}
function createDefaultProject(now = Date.now()) {
  const stages = [
    { id: "stage-arch", name: "Architecture & Model", order: 1 },
    { id: "stage-impl", name: "Implementation", order: 2 },
    { id: "stage-qa", name: "Testing & Verification", order: 3 }
  ];
  const tasks = [
    {
      id: "task-model",
      stageId: "stage-arch",
      title: "Define objective progress model & 3-state workflow",
      status: "VERIFIED",
      ownerRole: "architect",
      estimatedMinutes: 45,
      actualMinutes: 40,
      evidence: [
        { id: "ev-1", kind: "code", label: "taskProgressModel.ts schema & metrics", passed: true, timestamp: now - 3600000, authorRole: "architect" },
        { id: "ev-2", kind: "test", label: "bun test tests/shared/taskProgress.spec.ts", passed: true, timestamp: now - 1800000, authorRole: "tester" }
      ],
      updatedAt: now - 1800000
    },
    {
      id: "task-store",
      stageId: "stage-impl",
      title: "Implement localStorage persistence store",
      status: "TESTED",
      ownerRole: "coder",
      estimatedMinutes: 30,
      actualMinutes: 35,
      evidence: [{ id: "ev-3", kind: "test", label: "Cross-tab sync & fallback storage verified", passed: true, timestamp: now - 900000, authorRole: "tester" }],
      dependencies: ["task-model"],
      updatedAt: now - 900000
    },
    {
      id: "task-ui",
      stageId: "stage-impl",
      title: "Build Task Progress view & summary card",
      status: "IMPLEMENTED",
      ownerRole: "coder",
      estimatedMinutes: 60,
      actualMinutes: 50,
      evidence: [{ id: "ev-4", kind: "build", label: "bun run build client bundle emitted", passed: true, timestamp: now - 300000, authorRole: "coder" }],
      dependencies: ["task-store"],
      updatedAt: now - 300000
    },
    {
      id: "task-e2e",
      stageId: "stage-qa",
      title: "Verify i18n, responsive layout & coverage gate",
      status: "PENDING",
      ownerRole: "reviewer",
      estimatedMinutes: 30,
      actualMinutes: 0,
      evidence: [],
      dependencies: ["task-ui"],
      updatedAt: now - 300000
    }
  ];
  const handoffs = [
    { id: "ho-1", fromRole: "architect", toRole: "coder", taskId: "task-store", summary: "Data model frozen with strict IMPLEMENTED / TESTED / VERIFIED separation.", timestamp: now - 2400000 },
    { id: "ho-2", fromRole: "coder", toRole: "tester", taskId: "task-store", summary: "localStorage store implemented; ready for unit tests.", timestamp: now - 1200000 }
  ];
  return {
    id: "proj-default",
    name: "dsh-context AI Task Progress",
    description: "Objective AI project progress tracking with strict 3-state verification.",
    createdAt: now - 7200000,
    updatedAt: now,
    stages,
    tasks,
    handoffs
  };
}
function createDefaultSnapshot(now = Date.now()) {
  const project = createDefaultProject(now);
  return { version: TASK_PROGRESS_VERSION, activeProjectId: project.id, projects: [project] };
}
function asObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function parseEvidence(raw) {
  const obj = asObj(raw);
  if (obj === null || typeof obj.id !== "string" || typeof obj.label !== "string")
    return null;
  if (!isEvidenceKind(obj.kind) || !isAgentRole(obj.authorRole))
    return null;
  if (typeof obj.passed !== "boolean" || typeof obj.timestamp !== "number")
    return null;
  return { id: obj.id, kind: obj.kind, label: obj.label, ...typeof obj.target === "string" ? { target: obj.target } : {}, passed: obj.passed, timestamp: obj.timestamp, authorRole: obj.authorRole };
}
function parseSubTask(raw) {
  const obj = asObj(raw);
  if (obj === null || typeof obj.id !== "string" || typeof obj.stageId !== "string" || typeof obj.title !== "string")
    return null;
  if (!isTaskStatus(obj.status) || !isAgentRole(obj.ownerRole))
    return null;
  const estimatedMinutes = typeof obj.estimatedMinutes === "number" && Number.isFinite(obj.estimatedMinutes) ? Math.max(0, obj.estimatedMinutes) : 0;
  const actualMinutes = typeof obj.actualMinutes === "number" && Number.isFinite(obj.actualMinutes) ? Math.max(0, obj.actualMinutes) : 0;
  const updatedAt = typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
  const evidence = Array.isArray(obj.evidence) ? obj.evidence.map(parseEvidence).filter((e) => e !== null) : [];
  const dependencies = Array.isArray(obj.dependencies) ? obj.dependencies.filter((d) => typeof d === "string") : undefined;
  return {
    id: obj.id,
    stageId: obj.stageId,
    title: obj.title,
    ...typeof obj.description === "string" ? { description: obj.description } : {},
    status: obj.status,
    ownerRole: obj.ownerRole,
    estimatedMinutes,
    actualMinutes,
    evidence,
    ...dependencies !== undefined && dependencies.length > 0 ? { dependencies } : {},
    updatedAt,
    ...typeof obj.blockedReason === "string" ? { blockedReason: obj.blockedReason } : {}
  };
}
function parseStage(raw) {
  const obj = asObj(raw);
  if (obj === null || typeof obj.id !== "string" || typeof obj.name !== "string" || typeof obj.order !== "number")
    return null;
  return { id: obj.id, name: obj.name, order: obj.order, ...typeof obj.description === "string" ? { description: obj.description } : {} };
}
function parseHandoff(raw) {
  const obj = asObj(raw);
  if (obj === null || typeof obj.id !== "string" || typeof obj.summary !== "string" || typeof obj.timestamp !== "number")
    return null;
  if (!isAgentRole(obj.fromRole) || !isAgentRole(obj.toRole))
    return null;
  return { id: obj.id, fromRole: obj.fromRole, toRole: obj.toRole, ...typeof obj.taskId === "string" ? { taskId: obj.taskId } : {}, summary: obj.summary, timestamp: obj.timestamp };
}
function parseProject(raw) {
  const obj = asObj(raw);
  if (obj === null || typeof obj.id !== "string" || typeof obj.name !== "string")
    return null;
  if (!Array.isArray(obj.stages) || !Array.isArray(obj.tasks))
    return null;
  const stages = obj.stages.map(parseStage).filter((s) => s !== null);
  const tasks = obj.tasks.map(parseSubTask).filter((t) => t !== null);
  const handoffs = Array.isArray(obj.handoffs) ? obj.handoffs.map(parseHandoff).filter((h) => h !== null) : [];
  const createdAt = typeof obj.createdAt === "number" ? obj.createdAt : 0;
  const updatedAt = typeof obj.updatedAt === "number" ? obj.updatedAt : createdAt;
  return {
    id: obj.id,
    name: obj.name,
    ...typeof obj.description === "string" ? { description: obj.description } : {},
    ...typeof obj.sessionId === "string" ? { sessionId: obj.sessionId } : {},
    createdAt,
    updatedAt,
    stages,
    tasks,
    handoffs
  };
}
function parseTaskProgressSnapshot(raw) {
  if (raw === null || raw === "")
    return null;
  try {
    const parsed = JSON.parse(raw);
    const obj = asObj(parsed);
    if (obj === null || obj.version !== TASK_PROGRESS_VERSION || !Array.isArray(obj.projects))
      return null;
    const projects = obj.projects.map(parseProject).filter((p) => p !== null);
    if (projects.length === 0)
      return null;
    const activeProjectId = typeof obj.activeProjectId === "string" && projects.some((p) => p.id === obj.activeProjectId) ? obj.activeProjectId : projects[0].id;
    return { version: TASK_PROGRESS_VERSION, activeProjectId, projects };
  } catch {
    return null;
  }
}

// src/portable/mcpServer.ts
var MCP_SERVER_NAME = "dsh-context";
var MCP_SERVER_VERSION = "1.0.0";
var DEFAULT_PROTOCOL_VERSION = "2025-06-18";
function objectSchema(properties, required = []) {
  return { type: "object", properties, ...required.length === 0 ? {} : { required } };
}
function textProperty(description) {
  return { type: "string", description };
}
function numberProperty(description) {
  return { type: "number", description };
}
function booleanProperty(description) {
  return { type: "boolean", description };
}
var PROJECT_ID = textProperty("Project identifier");
var TASK_ID = textProperty("Task identifier");
var ROLE = { type: "string", enum: [...AGENT_ROLES], description: "Agent role" };
var STATUS = { type: "string", enum: [...TASK_STATUSES], description: "Task status" };
var AGENT_ID = { type: "string", enum: [...AGENT_SYSTEM_ORDER], description: "Agent system identifier" };
var TOOLS = [
  { name: "task_progress_get_snapshot", description: "Return the full task progress snapshot plus metrics for the active project.", inputSchema: objectSchema({}), annotations: { readOnlyHint: true } },
  { name: "task_progress_list_projects", description: "List tracked projects with stage, task and objective progress summaries.", inputSchema: objectSchema({}), annotations: { readOnlyHint: true } },
  {
    name: "task_progress_create_project",
    description: "Create a new task progress project with an initial stage and make it active.",
    inputSchema: objectSchema({ name: textProperty("Project name"), description: textProperty("Optional project description") }, ["name"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_select_project",
    description: "Select the active task progress project.",
    inputSchema: objectSchema({ projectId: PROJECT_ID }, ["projectId"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_add_stage",
    description: "Append a stage to a project.",
    inputSchema: objectSchema({ projectId: PROJECT_ID, name: textProperty("Stage name"), description: textProperty("Optional stage description") }, ["projectId", "name"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_add_task",
    description: "Add a subtask to a stage in a project.",
    inputSchema: objectSchema({
      projectId: PROJECT_ID,
      stageId: textProperty("Stage identifier"),
      title: textProperty("Task title"),
      description: textProperty("Optional task description"),
      ownerRole: ROLE,
      estimatedMinutes: numberProperty("Estimated effort in minutes")
    }, ["projectId", "stageId", "title"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_update_status",
    description: "Update a task status and record an automatic handoff when the recommended role changes.",
    inputSchema: objectSchema({ projectId: PROJECT_ID, taskId: TASK_ID, status: STATUS, blockedReason: textProperty("Optional reason when status is BLOCKED") }, ["projectId", "taskId", "status"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_assign_role",
    description: "Assign a task owner role and record a handoff when the role changes.",
    inputSchema: objectSchema({ projectId: PROJECT_ID, taskId: TASK_ID, role: ROLE, summary: textProperty("Optional handoff summary") }, ["projectId", "taskId", "role"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_update_effort",
    description: "Update estimated and actual minutes for a task.",
    inputSchema: objectSchema({ projectId: PROJECT_ID, taskId: TASK_ID, estimatedMinutes: numberProperty("Estimated minutes"), actualMinutes: numberProperty("Actual minutes") }, [
      "projectId",
      "taskId"
    ]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_add_evidence",
    description: "Attach verification evidence to a task.",
    inputSchema: objectSchema({
      projectId: PROJECT_ID,
      taskId: TASK_ID,
      kind: { type: "string", enum: [...EVIDENCE_KINDS], description: "Evidence kind" },
      label: textProperty("Evidence summary"),
      target: textProperty("Optional target file or command"),
      passed: booleanProperty("Whether the evidence passed"),
      authorRole: ROLE
    }, ["projectId", "taskId", "kind", "label"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_add_handoff",
    description: "Record a handoff between agent roles, optionally linked to a task.",
    inputSchema: objectSchema({ projectId: PROJECT_ID, fromRole: ROLE, toRole: ROLE, taskId: TASK_ID, summary: textProperty("Handoff summary") }, ["projectId", "fromRole", "toRole", "summary"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "task_progress_get_metrics",
    description: "Compute objective progress, milestone rates, ETA, next actions and handoffs for a project.",
    inputSchema: objectSchema({ projectId: PROJECT_ID }),
    annotations: { readOnlyHint: true }
  },
  { name: "agents_get_registry", description: "Return the multi-agent registry state including active agent and context snapshots.", inputSchema: objectSchema({}), annotations: { readOnlyHint: true } },
  { name: "agents_select", description: "Select the active agent in the multi-agent registry.", inputSchema: objectSchema({ agentId: AGENT_ID }, ["agentId"]), annotations: { readOnlyHint: false } },
  {
    name: "agents_update_context",
    description: "Update the stored context snapshot for an agent.",
    inputSchema: objectSchema({
      agentId: AGENT_ID,
      usedTokens: numberProperty("Used context tokens"),
      contextWindow: numberProperty("Context window size"),
      activeModel: textProperty("Active model name"),
      activeSessionId: { type: ["string", "null"], description: "Active session identifier or null" },
      turns: numberProperty("Turn count"),
      toolCalls: numberProperty("Tool call count")
    }, ["agentId"]),
    annotations: { readOnlyHint: false }
  },
  {
    name: "agents_set_status",
    description: "Set the connection status for an agent.",
    inputSchema: objectSchema({ agentId: AGENT_ID, status: { type: "string", enum: [...CONNECTION_STATUSES], description: "Connection status" }, lastError: textProperty("Optional last error message") }, [
      "agentId",
      "status"
    ]),
    annotations: { readOnlyHint: false }
  }
];
function asRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function asArgs(value) {
  return asRecord(value) ?? {};
}
function requireString(args, key) {
  const value = args[key];
  if (typeof value !== "string" || value.trim() === "")
    throw new Error(`Missing or invalid string argument: ${key}`);
  return value.trim();
}
function optionalString(args, key) {
  const value = args[key];
  if (value === undefined || value === null)
    return;
  if (typeof value !== "string")
    throw new Error(`Invalid string argument: ${key}`);
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}
function optionalNumber(args, key) {
  const value = args[key];
  if (value === undefined || value === null)
    return;
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`Invalid number argument: ${key}`);
  return value;
}
function optionalBoolean(args, key) {
  const value = args[key];
  if (value === undefined)
    return;
  if (typeof value !== "boolean")
    throw new Error(`Invalid boolean argument: ${key}`);
  return value;
}
function requireRole(args, key) {
  const value = args[key];
  if (!isAgentRole(value))
    throw new Error(`Invalid ${key}. Expected one of: ${AGENT_ROLES.join(", ")}`);
  return value;
}
function requireStatus(args, key) {
  const value = args[key];
  if (!isTaskStatus(value))
    throw new Error(`Invalid ${key}. Expected one of: ${TASK_STATUSES.join(", ")}`);
  return value;
}
function requireEvidenceKind(args, key) {
  const value = args[key];
  if (!isEvidenceKind(value))
    throw new Error(`Invalid ${key}. Expected one of: ${EVIDENCE_KINDS.join(", ")}`);
  return value;
}
function requireAgentId(args, key) {
  const value = args[key];
  if (!isAgentSystemId(value))
    throw new Error(`Invalid ${key}. Expected one of: ${AGENT_SYSTEM_ORDER.join(", ")}`);
  return value;
}
function requireConnectionStatus(args, key) {
  const value = args[key];
  if (!isAgentConnectionStatus(value))
    throw new Error(`Invalid ${key}. Expected one of: ${CONNECTION_STATUSES.join(", ")}`);
  return value;
}
function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
function activeProjectOf(snapshot) {
  return snapshot.projects.find((project) => project.id === snapshot.activeProjectId) ?? snapshot.projects[0];
}
function findProject(snapshot, projectId) {
  const project = snapshot.projects.find((item) => item.id === projectId);
  if (project === undefined)
    throw new Error(`Project not found: ${projectId}`);
  return project;
}
function findTask(project, taskId) {
  const task = project.tasks.find((item) => item.id === taskId);
  if (task === undefined)
    throw new Error(`Task not found: ${taskId}`);
  return task;
}
function replaceProject(snapshot, project) {
  return { ...snapshot, projects: snapshot.projects.map((item) => item.id === project.id ? project : item) };
}
function metricsOf(ctx, project) {
  return { ...calculateProjectMetrics(project, ctx.now()) };
}
function projectSummary(ctx, project) {
  const metrics = calculateProjectMetrics(project, ctx.now());
  return {
    id: project.id,
    name: project.name,
    ...project.description === undefined ? {} : { description: project.description },
    stages: project.stages.length,
    tasks: metrics.counts.total,
    objectivePercent: metrics.objectivePercent,
    verifiedPercent: metrics.verifiedPercent
  };
}
function runTool(ctx, name, args) {
  switch (name) {
    case "task_progress_get_snapshot": {
      const snapshot = ctx.loadTasks();
      const project = activeProjectOf(snapshot);
      return { snapshot, activeProjectId: project.id, activeMetrics: metricsOf(ctx, project) };
    }
    case "task_progress_list_projects": {
      const snapshot = ctx.loadTasks();
      return { activeProjectId: snapshot.activeProjectId, projects: snapshot.projects.map((project) => projectSummary(ctx, project)) };
    }
    case "task_progress_create_project": {
      const snapshot = ctx.loadTasks();
      const now = ctx.now();
      const description = optionalString(args, "description");
      const project = {
        id: ctx.nextId("proj"),
        name: requireString(args, "name"),
        ...description === undefined ? {} : { description },
        createdAt: now,
        updatedAt: now,
        stages: [{ id: ctx.nextId("stage"), name: "Stage 1", order: 1 }],
        tasks: [],
        handoffs: []
      };
      ctx.saveTasks({ ...snapshot, activeProjectId: project.id, projects: [...snapshot.projects, project] });
      return { project, metrics: metricsOf(ctx, project) };
    }
    case "task_progress_select_project": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      ctx.saveTasks({ ...snapshot, activeProjectId: project.id });
      return { activeProjectId: project.id };
    }
    case "task_progress_add_stage": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const description = optionalString(args, "description");
      const order = project.stages.reduce((max, stage) => Math.max(max, stage.order), 0) + 1;
      const stage = { id: ctx.nextId("stage"), name: requireString(args, "name"), order, ...description === undefined ? {} : { description } };
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), stages: [...project.stages, stage] }));
      return stage;
    }
    case "task_progress_add_task": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const stageId = requireString(args, "stageId");
      if (!project.stages.some((stage) => stage.id === stageId))
        throw new Error(`Stage not found: ${stageId}`);
      const description = optionalString(args, "description");
      const ownerRole = args.ownerRole === undefined ? "coder" : requireRole(args, "ownerRole");
      const estimatedMinutes = Math.max(0, Math.round(optionalNumber(args, "estimatedMinutes") ?? 30));
      const task = {
        id: ctx.nextId("task"),
        stageId,
        title: requireString(args, "title"),
        ...description === undefined ? {} : { description },
        status: "PENDING",
        ownerRole,
        estimatedMinutes,
        actualMinutes: 0,
        evidence: [],
        updatedAt: ctx.now()
      };
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), tasks: [...project.tasks, task] }));
      return task;
    }
    case "task_progress_update_status": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const task = findTask(project, requireString(args, "taskId"));
      const status = requireStatus(args, "status");
      const blockedReason = optionalString(args, "blockedReason");
      const nextRole = recommendedRoleForStatus(status, task.ownerRole);
      const handoff = nextRole === task.ownerRole ? null : { id: ctx.nextId("ho"), fromRole: task.ownerRole, toRole: nextRole, taskId: task.id, summary: `${task.title}: ${task.status} -> ${status}`, timestamp: ctx.now() };
      const updated = { ...task, status, ownerRole: nextRole, updatedAt: ctx.now(), ...status === "BLOCKED" && blockedReason !== undefined ? { blockedReason } : { blockedReason: undefined } };
      const tasks = project.tasks.map((item) => item.id === task.id ? updated : item);
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), tasks, handoffs: handoff === null ? project.handoffs : [handoff, ...project.handoffs] }));
      return { task: updated, handoff };
    }
    case "task_progress_assign_role": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const task = findTask(project, requireString(args, "taskId"));
      const role = requireRole(args, "role");
      if (task.ownerRole === role)
        return { task, handoff: null };
      const summary = optionalString(args, "summary") ?? `${task.title}: ${task.ownerRole} -> ${role}`;
      const handoff = { id: ctx.nextId("ho"), fromRole: task.ownerRole, toRole: role, taskId: task.id, summary, timestamp: ctx.now() };
      const updated = { ...task, ownerRole: role, updatedAt: ctx.now() };
      const tasks = project.tasks.map((item) => item.id === task.id ? updated : item);
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), tasks, handoffs: [handoff, ...project.handoffs] }));
      return { task: updated, handoff };
    }
    case "task_progress_update_effort": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const task = findTask(project, requireString(args, "taskId"));
      const estimatedMinutes = Math.max(0, Math.round(optionalNumber(args, "estimatedMinutes") ?? task.estimatedMinutes));
      const actualMinutes = Math.max(0, Math.round(optionalNumber(args, "actualMinutes") ?? task.actualMinutes));
      const updated = { ...task, estimatedMinutes, actualMinutes, updatedAt: ctx.now() };
      const tasks = project.tasks.map((item) => item.id === task.id ? updated : item);
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), tasks }));
      return updated;
    }
    case "task_progress_add_evidence": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const task = findTask(project, requireString(args, "taskId"));
      const kind = requireEvidenceKind(args, "kind");
      const label = requireString(args, "label");
      const target = optionalString(args, "target");
      const passed = optionalBoolean(args, "passed") ?? true;
      const authorRole = args.authorRole === undefined ? "tester" : requireRole(args, "authorRole");
      const evidence = { id: ctx.nextId("ev"), kind, label, ...target === undefined ? {} : { target }, passed, timestamp: ctx.now(), authorRole };
      const updated = { ...task, updatedAt: ctx.now(), evidence: [...task.evidence, evidence] };
      const tasks = project.tasks.map((item) => item.id === task.id ? updated : item);
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), tasks }));
      return evidence;
    }
    case "task_progress_add_handoff": {
      const snapshot = ctx.loadTasks();
      const project = findProject(snapshot, requireString(args, "projectId"));
      const fromRole = requireRole(args, "fromRole");
      const toRole = requireRole(args, "toRole");
      const taskId = optionalString(args, "taskId");
      if (taskId !== undefined)
        findTask(project, taskId);
      const handoff = { id: ctx.nextId("ho"), fromRole, toRole, ...taskId === undefined ? {} : { taskId }, summary: requireString(args, "summary"), timestamp: ctx.now() };
      ctx.saveTasks(replaceProject(snapshot, { ...project, updatedAt: ctx.now(), handoffs: [handoff, ...project.handoffs] }));
      return handoff;
    }
    case "task_progress_get_metrics": {
      const snapshot = ctx.loadTasks();
      const projectId = optionalString(args, "projectId");
      const project = projectId === undefined ? activeProjectOf(snapshot) : findProject(snapshot, projectId);
      return { projectId: project.id, name: project.name, ...metricsOf(ctx, project), handoffs: project.handoffs };
    }
    case "agents_get_registry":
      return ctx.loadAgents();
    case "agents_select": {
      const agentId = requireAgentId(args, "agentId");
      const next = switchActiveAgent(ctx.loadAgents(), agentId);
      ctx.saveAgents(next);
      return next;
    }
    case "agents_update_context": {
      const agentId = requireAgentId(args, "agentId");
      const state = ctx.loadAgents();
      const patch = {};
      const usedTokens = optionalNumber(args, "usedTokens");
      if (usedTokens !== undefined)
        patch.usedTokens = Math.max(0, Math.round(usedTokens));
      const contextWindow = optionalNumber(args, "contextWindow");
      if (contextWindow !== undefined)
        patch.contextWindow = Math.max(1, Math.round(contextWindow));
      const activeModel = optionalString(args, "activeModel");
      if (activeModel !== undefined)
        patch.activeModel = activeModel;
      if (args.activeSessionId !== undefined)
        patch.activeSessionId = args.activeSessionId === null ? null : requireString(args, "activeSessionId");
      const turns = optionalNumber(args, "turns");
      if (turns !== undefined)
        patch.turns = Math.max(0, Math.round(turns));
      const toolCalls = optionalNumber(args, "toolCalls");
      if (toolCalls !== undefined)
        patch.toolCalls = Math.max(0, Math.round(toolCalls));
      const withContext = updateAgentContext(state, agentId, { ...patch, lastSyncAt: ctx.now() });
      const next = updateAgentRuntime(withContext, agentId, { status: "connected", lastError: undefined });
      ctx.saveAgents(next);
      return next.agents[agentId];
    }
    case "agents_set_status": {
      const agentId = requireAgentId(args, "agentId");
      const status = requireConnectionStatus(args, "status");
      const lastError = optionalString(args, "lastError");
      const next = updateAgentRuntime(ctx.loadAgents(), agentId, { status, lastError });
      ctx.saveAgents(next);
      return next.agents[agentId];
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
function defaultDataDir() {
  if (process.env.DSH_CONTEXT_DATA_DIR)
    return process.env.DSH_CONTEXT_DATA_DIR;
  const root = process.platform === "win32" ? process.env.APPDATA : process.platform === "darwin" ? join(homedir(), "Library", "Application Support") : process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return root ? join(root, "Hermes", "plugin-files", "data", "dsh-context") : join(homedir(), ".dsh-context");
}
function jsonRpcResult(id, result) {
  return JSON.stringify({ jsonrpc: "2.0", id, result });
}
function jsonRpcError(id, code, message) {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function createMcpServer(options = {}) {
  const dataDir = options.dataDir ?? defaultDataDir();
  const now = options.now ?? (() => Date.now());
  const taskFile = join(dataDir, "task-progress.json");
  const agentsFile = join(dataDir, "agents.json");
  let counter = 0;
  const nextId = (prefix) => {
    counter += 1;
    return `${prefix}-${now().toString(36)}-${counter.toString(36)}`;
  };
  const save = (file, value) => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
  };
  const ctx = {
    now,
    nextId,
    loadTasks: () => parseTaskProgressSnapshot(readText(taskFile)) ?? createDefaultSnapshot(now()),
    saveTasks: (snapshot) => {
      save(taskFile, snapshot);
    },
    loadAgents: () => parseAgentsRegistryState(readText(agentsFile)),
    saveAgents: (state) => {
      save(agentsFile, state);
    }
  };
  const callTool = (name, args = {}) => Promise.resolve(runTool(ctx, name, args));
  return {
    dataDir,
    listTools: () => [...TOOLS],
    callTool,
    async handleRaw(raw) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return jsonRpcError(null, -32700, "Parse error");
      }
      const message = asRecord(parsed);
      if (message === null)
        return jsonRpcError(null, -32600, "Invalid Request");
      const id = message.id;
      if (id === undefined)
        return null;
      const method = typeof message.method === "string" ? message.method : "";
      const params = asArgs(message.params);
      if (method === "initialize") {
        const protocolVersion = typeof params.protocolVersion === "string" ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION;
        return jsonRpcResult(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION } });
      }
      if (method === "ping")
        return jsonRpcResult(id, {});
      if (method === "tools/list")
        return jsonRpcResult(id, { tools: TOOLS });
      if (method === "tools/call") {
        const toolName = typeof params.name === "string" ? params.name : "";
        try {
          const data = await callTool(toolName, asArgs(params.arguments));
          return jsonRpcResult(id, { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false });
        } catch (error) {
          return jsonRpcResult(id, { content: [{ type: "text", text: errorMessage(error) }], isError: true });
        }
      }
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
    }
  };
}

// scripts/portable/entry.ts
var server = createMcpServer();
var rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (line.trim() === "")
    return;
  server.handleRaw(line).then((response) => {
    if (response !== null)
      process.stdout.write(`${response}
`);
  });
});
