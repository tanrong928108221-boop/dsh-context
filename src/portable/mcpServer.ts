import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {
  AGENT_SYSTEM_ORDER,
  CONNECTION_STATUSES,
  isAgentConnectionStatus,
  isAgentSystemId,
  parseAgentsRegistryState,
  switchActiveAgent,
  updateAgentContext,
  updateAgentRuntime,
  type AgentConnectionStatus,
  type AgentContextSnapshot,
  type AgentSystemId,
  type AgentsRegistryState,
} from '../shared/agentsRegistry'
import {
  AGENT_ROLES,
  calculateProjectMetrics,
  EVIDENCE_KINDS,
  createDefaultSnapshot,
  isAgentRole,
  isEvidenceKind,
  isTaskStatus,
  parseTaskProgressSnapshot,
  recommendedRoleForStatus,
  TASK_STATUSES,
  type AgentHandoff,
  type AgentRole,
  type Evidence,
  type EvidenceKind,
  type Project,
  type Stage,
  type SubTask,
  type TaskProgressSnapshot,
  type TaskStatus,
} from '../shared/taskProgressModel'

export const MCP_SERVER_NAME = 'dsh-context'
export const MCP_SERVER_VERSION = '1.0.0'
const DEFAULT_PROTOCOL_VERSION = '2025-06-18'

export interface McpToolDefinition {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly annotations: {readonly readOnlyHint: boolean}
}

export interface McpServerOptions {
  readonly dataDir?: string
  readonly now?: () => number
}

export interface McpServer {
  readonly dataDir: string
  listTools(): McpToolDefinition[]
  callTool(name: string, args?: Record<string, unknown>): Promise<unknown>
  handleRaw(raw: string): Promise<string | null>
}

type Args = Record<string, unknown>

interface ToolContext {
  readonly now: () => number
  readonly nextId: (prefix: string) => string
  readonly loadTasks: () => TaskProgressSnapshot
  readonly saveTasks: (snapshot: TaskProgressSnapshot) => void
  readonly loadAgents: () => AgentsRegistryState
  readonly saveAgents: (state: AgentsRegistryState) => void
}

function objectSchema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return {type: 'object', properties, ...(required.length === 0 ? {} : {required})}
}

function textProperty(description: string): Record<string, unknown> {
  return {type: 'string', description}
}

function numberProperty(description: string): Record<string, unknown> {
  return {type: 'number', description}
}

function booleanProperty(description: string): Record<string, unknown> {
  return {type: 'boolean', description}
}

const PROJECT_ID = textProperty('Project identifier')
const TASK_ID = textProperty('Task identifier')
const ROLE = {type: 'string', enum: [...AGENT_ROLES], description: 'Agent role'}
const STATUS = {type: 'string', enum: [...TASK_STATUSES], description: 'Task status'}
const AGENT_ID = {type: 'string', enum: [...AGENT_SYSTEM_ORDER], description: 'Agent system identifier'}

const TOOLS: McpToolDefinition[] = [
  {name: 'task_progress_get_snapshot', description: 'Return the full task progress snapshot plus metrics for the active project.', inputSchema: objectSchema({}), annotations: {readOnlyHint: true}},
  {name: 'task_progress_list_projects', description: 'List tracked projects with stage, task and objective progress summaries.', inputSchema: objectSchema({}), annotations: {readOnlyHint: true}},
  {
    name: 'task_progress_create_project',
    description: 'Create a new task progress project with an initial stage and make it active.',
    inputSchema: objectSchema({name: textProperty('Project name'), description: textProperty('Optional project description')}, ['name']),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_select_project',
    description: 'Select the active task progress project.',
    inputSchema: objectSchema({projectId: PROJECT_ID}, ['projectId']),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_add_stage',
    description: 'Append a stage to a project.',
    inputSchema: objectSchema({projectId: PROJECT_ID, name: textProperty('Stage name'), description: textProperty('Optional stage description')}, ['projectId', 'name']),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_add_task',
    description: 'Add a subtask to a stage in a project.',
    inputSchema: objectSchema(
      {
        projectId: PROJECT_ID,
        stageId: textProperty('Stage identifier'),
        title: textProperty('Task title'),
        description: textProperty('Optional task description'),
        ownerRole: ROLE,
        estimatedMinutes: numberProperty('Estimated effort in minutes'),
      },
      ['projectId', 'stageId', 'title'],
    ),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_update_status',
    description: 'Update a task status and record an automatic handoff when the recommended role changes.',
    inputSchema: objectSchema({projectId: PROJECT_ID, taskId: TASK_ID, status: STATUS, blockedReason: textProperty('Optional reason when status is BLOCKED')}, ['projectId', 'taskId', 'status']),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_assign_role',
    description: 'Assign a task owner role and record a handoff when the role changes.',
    inputSchema: objectSchema({projectId: PROJECT_ID, taskId: TASK_ID, role: ROLE, summary: textProperty('Optional handoff summary')}, ['projectId', 'taskId', 'role']),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_update_effort',
    description: 'Update estimated and actual minutes for a task.',
    inputSchema: objectSchema({projectId: PROJECT_ID, taskId: TASK_ID, estimatedMinutes: numberProperty('Estimated minutes'), actualMinutes: numberProperty('Actual minutes')}, [
      'projectId',
      'taskId',
    ]),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_add_evidence',
    description: 'Attach verification evidence to a task.',
    inputSchema: objectSchema(
      {
        projectId: PROJECT_ID,
        taskId: TASK_ID,
        kind: {type: 'string', enum: [...EVIDENCE_KINDS], description: 'Evidence kind'},
        label: textProperty('Evidence summary'),
        target: textProperty('Optional target file or command'),
        passed: booleanProperty('Whether the evidence passed'),
        authorRole: ROLE,
      },
      ['projectId', 'taskId', 'kind', 'label'],
    ),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_add_handoff',
    description: 'Record a handoff between agent roles, optionally linked to a task.',
    inputSchema: objectSchema({projectId: PROJECT_ID, fromRole: ROLE, toRole: ROLE, taskId: TASK_ID, summary: textProperty('Handoff summary')}, ['projectId', 'fromRole', 'toRole', 'summary']),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'task_progress_get_metrics',
    description: 'Compute objective progress, milestone rates, ETA, next actions and handoffs for a project.',
    inputSchema: objectSchema({projectId: PROJECT_ID}),
    annotations: {readOnlyHint: true},
  },
  {name: 'agents_get_registry', description: 'Return the multi-agent registry state including active agent and context snapshots.', inputSchema: objectSchema({}), annotations: {readOnlyHint: true}},
  {name: 'agents_select', description: 'Select the active agent in the multi-agent registry.', inputSchema: objectSchema({agentId: AGENT_ID}, ['agentId']), annotations: {readOnlyHint: false}},
  {
    name: 'agents_update_context',
    description: 'Update the stored context snapshot for an agent.',
    inputSchema: objectSchema(
      {
        agentId: AGENT_ID,
        usedTokens: numberProperty('Used context tokens'),
        contextWindow: numberProperty('Context window size'),
        activeModel: textProperty('Active model name'),
        activeSessionId: {type: ['string', 'null'], description: 'Active session identifier or null'},
        turns: numberProperty('Turn count'),
        toolCalls: numberProperty('Tool call count'),
      },
      ['agentId'],
    ),
    annotations: {readOnlyHint: false},
  },
  {
    name: 'agents_set_status',
    description: 'Set the connection status for an agent.',
    inputSchema: objectSchema({agentId: AGENT_ID, status: {type: 'string', enum: [...CONNECTION_STATUSES], description: 'Connection status'}, lastError: textProperty('Optional last error message')}, [
      'agentId',
      'status',
    ]),
    annotations: {readOnlyHint: false},
  },
]

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asArgs(value: unknown): Args {
  return asRecord(value) ?? {}
}

function requireString(args: Args, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Missing or invalid string argument: ${key}`)
  return value.trim()
}

function optionalString(args: Args, key: string): string | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`Invalid string argument: ${key}`)
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function optionalNumber(args: Args, key: string): number | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid number argument: ${key}`)
  return value
}

function optionalBoolean(args: Args, key: string): boolean | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw new Error(`Invalid boolean argument: ${key}`)
  return value
}

function requireRole(args: Args, key: string): AgentRole {
  const value = args[key]
  if (!isAgentRole(value)) throw new Error(`Invalid ${key}. Expected one of: ${AGENT_ROLES.join(', ')}`)
  return value
}

function requireStatus(args: Args, key: string): TaskStatus {
  const value = args[key]
  if (!isTaskStatus(value)) throw new Error(`Invalid ${key}. Expected one of: ${TASK_STATUSES.join(', ')}`)
  return value
}

function requireEvidenceKind(args: Args, key: string): EvidenceKind {
  const value = args[key]
  if (!isEvidenceKind(value)) throw new Error(`Invalid ${key}. Expected one of: ${EVIDENCE_KINDS.join(', ')}`)
  return value
}

function requireAgentId(args: Args, key: string): AgentSystemId {
  const value = args[key]
  if (!isAgentSystemId(value)) throw new Error(`Invalid ${key}. Expected one of: ${AGENT_SYSTEM_ORDER.join(', ')}`)
  return value
}

function requireConnectionStatus(args: Args, key: string): AgentConnectionStatus {
  const value = args[key]
  if (!isAgentConnectionStatus(value)) throw new Error(`Invalid ${key}. Expected one of: ${CONNECTION_STATUSES.join(', ')}`)
  return value
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function activeProjectOf(snapshot: TaskProgressSnapshot): Project {
  return snapshot.projects.find(project => project.id === snapshot.activeProjectId) ?? snapshot.projects[0]
}

function findProject(snapshot: TaskProgressSnapshot, projectId: string): Project {
  const project = snapshot.projects.find(item => item.id === projectId)
  if (project === undefined) throw new Error(`Project not found: ${projectId}`)
  return project
}

function findTask(project: Project, taskId: string): SubTask {
  const task = project.tasks.find(item => item.id === taskId)
  if (task === undefined) throw new Error(`Task not found: ${taskId}`)
  return task
}

function replaceProject(snapshot: TaskProgressSnapshot, project: Project): TaskProgressSnapshot {
  return {...snapshot, projects: snapshot.projects.map(item => (item.id === project.id ? project : item))}
}

function metricsOf(ctx: ToolContext, project: Project): Record<string, unknown> {
  return {...calculateProjectMetrics(project, ctx.now())}
}

function projectSummary(ctx: ToolContext, project: Project): Record<string, unknown> {
  const metrics = calculateProjectMetrics(project, ctx.now())
  return {
    id: project.id,
    name: project.name,
    ...(project.description === undefined ? {} : {description: project.description}),
    stages: project.stages.length,
    tasks: metrics.counts.total,
    objectivePercent: metrics.objectivePercent,
    verifiedPercent: metrics.verifiedPercent,
  }
}

function runTool(ctx: ToolContext, name: string, args: Args): unknown {
  switch (name) {
    case 'task_progress_get_snapshot': {
      const snapshot = ctx.loadTasks()
      const project = activeProjectOf(snapshot)
      return {snapshot, activeProjectId: project.id, activeMetrics: metricsOf(ctx, project)}
    }
    case 'task_progress_list_projects': {
      const snapshot = ctx.loadTasks()
      return {activeProjectId: snapshot.activeProjectId, projects: snapshot.projects.map(project => projectSummary(ctx, project))}
    }
    case 'task_progress_create_project': {
      const snapshot = ctx.loadTasks()
      const now = ctx.now()
      const description = optionalString(args, 'description')
      const project: Project = {
        id: ctx.nextId('proj'),
        name: requireString(args, 'name'),
        ...(description === undefined ? {} : {description}),
        createdAt: now,
        updatedAt: now,
        stages: [{id: ctx.nextId('stage'), name: 'Stage 1', order: 1}],
        tasks: [],
        handoffs: [],
      }
      ctx.saveTasks({...snapshot, activeProjectId: project.id, projects: [...snapshot.projects, project]})
      return {project, metrics: metricsOf(ctx, project)}
    }
    case 'task_progress_select_project': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      ctx.saveTasks({...snapshot, activeProjectId: project.id})
      return {activeProjectId: project.id}
    }
    case 'task_progress_add_stage': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const description = optionalString(args, 'description')
      const order = project.stages.reduce((max, stage) => Math.max(max, stage.order), 0) + 1
      const stage: Stage = {id: ctx.nextId('stage'), name: requireString(args, 'name'), order, ...(description === undefined ? {} : {description})}
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), stages: [...project.stages, stage]}))
      return stage
    }
    case 'task_progress_add_task': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const stageId = requireString(args, 'stageId')
      if (!project.stages.some(stage => stage.id === stageId)) throw new Error(`Stage not found: ${stageId}`)
      const description = optionalString(args, 'description')
      const ownerRole: AgentRole = args.ownerRole === undefined ? 'coder' : requireRole(args, 'ownerRole')
      const estimatedMinutes = Math.max(0, Math.round(optionalNumber(args, 'estimatedMinutes') ?? 30))
      const task: SubTask = {
        id: ctx.nextId('task'),
        stageId,
        title: requireString(args, 'title'),
        ...(description === undefined ? {} : {description}),
        status: 'PENDING',
        ownerRole,
        estimatedMinutes,
        actualMinutes: 0,
        evidence: [],
        updatedAt: ctx.now(),
      }
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), tasks: [...project.tasks, task]}))
      return task
    }
    case 'task_progress_update_status': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const task = findTask(project, requireString(args, 'taskId'))
      const status = requireStatus(args, 'status')
      const blockedReason = optionalString(args, 'blockedReason')
      const nextRole = recommendedRoleForStatus(status, task.ownerRole)
      const handoff: AgentHandoff | null =
        nextRole === task.ownerRole
          ? null
          : {id: ctx.nextId('ho'), fromRole: task.ownerRole, toRole: nextRole, taskId: task.id, summary: `${task.title}: ${task.status} -> ${status}`, timestamp: ctx.now()}
      const updated: SubTask = {...task, status, ownerRole: nextRole, updatedAt: ctx.now(), ...(status === 'BLOCKED' && blockedReason !== undefined ? {blockedReason} : {blockedReason: undefined})}
      const tasks = project.tasks.map(item => (item.id === task.id ? updated : item))
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), tasks, handoffs: handoff === null ? project.handoffs : [handoff, ...project.handoffs]}))
      return {task: updated, handoff}
    }
    case 'task_progress_assign_role': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const task = findTask(project, requireString(args, 'taskId'))
      const role = requireRole(args, 'role')
      if (task.ownerRole === role) return {task, handoff: null}
      const summary = optionalString(args, 'summary') ?? `${task.title}: ${task.ownerRole} -> ${role}`
      const handoff: AgentHandoff = {id: ctx.nextId('ho'), fromRole: task.ownerRole, toRole: role, taskId: task.id, summary, timestamp: ctx.now()}
      const updated: SubTask = {...task, ownerRole: role, updatedAt: ctx.now()}
      const tasks = project.tasks.map(item => (item.id === task.id ? updated : item))
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), tasks, handoffs: [handoff, ...project.handoffs]}))
      return {task: updated, handoff}
    }
    case 'task_progress_update_effort': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const task = findTask(project, requireString(args, 'taskId'))
      const estimatedMinutes = Math.max(0, Math.round(optionalNumber(args, 'estimatedMinutes') ?? task.estimatedMinutes))
      const actualMinutes = Math.max(0, Math.round(optionalNumber(args, 'actualMinutes') ?? task.actualMinutes))
      const updated: SubTask = {...task, estimatedMinutes, actualMinutes, updatedAt: ctx.now()}
      const tasks = project.tasks.map(item => (item.id === task.id ? updated : item))
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), tasks}))
      return updated
    }
    case 'task_progress_add_evidence': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const task = findTask(project, requireString(args, 'taskId'))
      const kind = requireEvidenceKind(args, 'kind')
      const label = requireString(args, 'label')
      const target = optionalString(args, 'target')
      const passed = optionalBoolean(args, 'passed') ?? true
      const authorRole: AgentRole = args.authorRole === undefined ? 'tester' : requireRole(args, 'authorRole')
      const evidence: Evidence = {id: ctx.nextId('ev'), kind, label, ...(target === undefined ? {} : {target}), passed, timestamp: ctx.now(), authorRole}
      const updated: SubTask = {...task, updatedAt: ctx.now(), evidence: [...task.evidence, evidence]}
      const tasks = project.tasks.map(item => (item.id === task.id ? updated : item))
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), tasks}))
      return evidence
    }
    case 'task_progress_add_handoff': {
      const snapshot = ctx.loadTasks()
      const project = findProject(snapshot, requireString(args, 'projectId'))
      const fromRole = requireRole(args, 'fromRole')
      const toRole = requireRole(args, 'toRole')
      const taskId = optionalString(args, 'taskId')
      if (taskId !== undefined) findTask(project, taskId)
      const handoff: AgentHandoff = {id: ctx.nextId('ho'), fromRole, toRole, ...(taskId === undefined ? {} : {taskId}), summary: requireString(args, 'summary'), timestamp: ctx.now()}
      ctx.saveTasks(replaceProject(snapshot, {...project, updatedAt: ctx.now(), handoffs: [handoff, ...project.handoffs]}))
      return handoff
    }
    case 'task_progress_get_metrics': {
      const snapshot = ctx.loadTasks()
      const projectId = optionalString(args, 'projectId')
      const project = projectId === undefined ? activeProjectOf(snapshot) : findProject(snapshot, projectId)
      return {projectId: project.id, name: project.name, ...metricsOf(ctx, project), handoffs: project.handoffs}
    }
    case 'agents_get_registry':
      return ctx.loadAgents()
    case 'agents_select': {
      const agentId = requireAgentId(args, 'agentId')
      const next = switchActiveAgent(ctx.loadAgents(), agentId)
      ctx.saveAgents(next)
      return next
    }
    case 'agents_update_context': {
      const agentId = requireAgentId(args, 'agentId')
      const state = ctx.loadAgents()
      const patch: {-readonly [K in keyof AgentContextSnapshot]?: AgentContextSnapshot[K]} = {}
      const usedTokens = optionalNumber(args, 'usedTokens')
      if (usedTokens !== undefined) patch.usedTokens = Math.max(0, Math.round(usedTokens))
      const contextWindow = optionalNumber(args, 'contextWindow')
      if (contextWindow !== undefined) patch.contextWindow = Math.max(1, Math.round(contextWindow))
      const activeModel = optionalString(args, 'activeModel')
      if (activeModel !== undefined) patch.activeModel = activeModel
      if (args.activeSessionId !== undefined) patch.activeSessionId = args.activeSessionId === null ? null : requireString(args, 'activeSessionId')
      const turns = optionalNumber(args, 'turns')
      if (turns !== undefined) patch.turns = Math.max(0, Math.round(turns))
      const toolCalls = optionalNumber(args, 'toolCalls')
      if (toolCalls !== undefined) patch.toolCalls = Math.max(0, Math.round(toolCalls))
      const withContext = updateAgentContext(state, agentId, {...patch, lastSyncAt: ctx.now()})
      const next = updateAgentRuntime(withContext, agentId, {status: 'connected', lastError: undefined})
      ctx.saveAgents(next)
      return next.agents[agentId]
    }
    case 'agents_set_status': {
      const agentId = requireAgentId(args, 'agentId')
      const status = requireConnectionStatus(args, 'status')
      const lastError = optionalString(args, 'lastError')
      const next = updateAgentRuntime(ctx.loadAgents(), agentId, {status, lastError})
      ctx.saveAgents(next)
      return next.agents[agentId]
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

export function defaultDataDir(): string {
  if (process.env.DSH_CONTEXT_DATA_DIR) return process.env.DSH_CONTEXT_DATA_DIR
  const root =
    process.platform === 'win32' ? process.env.APPDATA : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : (process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'))
  return root ? join(root, 'Hermes', 'plugin-files', 'data', 'dsh-context') : join(homedir(), '.dsh-context')
}

function jsonRpcResult(id: unknown, result: unknown): string {
  return JSON.stringify({jsonrpc: '2.0', id, result})
}

function jsonRpcError(id: unknown, code: number, message: string): string {
  return JSON.stringify({jsonrpc: '2.0', id, error: {code, message}})
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createMcpServer(options: McpServerOptions = {}): McpServer {
  const dataDir = options.dataDir ?? defaultDataDir()
  const now = options.now ?? (() => Date.now())
  const taskFile = join(dataDir, 'task-progress.json')
  const agentsFile = join(dataDir, 'agents.json')
  let counter = 0
  const nextId = (prefix: string): string => {
    counter += 1
    return `${prefix}-${now().toString(36)}-${counter.toString(36)}`
  }
  const save = (file: string, value: unknown): void => {
    mkdirSync(dataDir, {recursive: true})
    writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
  }
  const ctx: ToolContext = {
    now,
    nextId,
    loadTasks: () => parseTaskProgressSnapshot(readText(taskFile)) ?? createDefaultSnapshot(now()),
    saveTasks: snapshot => {
      save(taskFile, snapshot)
    },
    loadAgents: () => parseAgentsRegistryState(readText(agentsFile)),
    saveAgents: state => {
      save(agentsFile, state)
    },
  }
  const callTool = (name: string, args: Args = {}): Promise<unknown> => Promise.resolve(runTool(ctx, name, args))
  return {
    dataDir,
    listTools: () => [...TOOLS],
    callTool,
    async handleRaw(raw: string): Promise<string | null> {
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return jsonRpcError(null, -32700, 'Parse error')
      }
      const message = asRecord(parsed)
      if (message === null) return jsonRpcError(null, -32600, 'Invalid Request')
      const id = message.id
      if (id === undefined) return null
      const method = typeof message.method === 'string' ? message.method : ''
      const params = asArgs(message.params)
      if (method === 'initialize') {
        const protocolVersion = typeof params.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION
        return jsonRpcResult(id, {protocolVersion, capabilities: {tools: {listChanged: false}}, serverInfo: {name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION}})
      }
      if (method === 'ping') return jsonRpcResult(id, {})
      if (method === 'tools/list') return jsonRpcResult(id, {tools: TOOLS})
      if (method === 'tools/call') {
        const toolName = typeof params.name === 'string' ? params.name : ''
        try {
          const data = await callTool(toolName, asArgs(params.arguments))
          return jsonRpcResult(id, {content: [{type: 'text', text: JSON.stringify(data, null, 2)}], structuredContent: data, isError: false})
        } catch (error) {
          return jsonRpcResult(id, {content: [{type: 'text', text: errorMessage(error)}], isError: true})
        }
      }
      return jsonRpcError(id, -32601, `Method not found: ${method}`)
    },
  }
}
