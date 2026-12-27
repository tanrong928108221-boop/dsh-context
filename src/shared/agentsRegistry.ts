export type AgentSystemId = 'hermes' | 'workbuddy' | 'codex' | 'antigravity'

export type AgentConnectionStatus = 'connected' | 'standby' | 'disconnected' | 'error'

export type AgentAdapterMode = 'local-daemon' | 'cli-bridge' | 'mcp-rpc' | 'ide-extension'

export interface AgentCapabilities {
  readonly streaming: boolean
  readonly toolCalls: boolean
  readonly subagents: boolean
  readonly mcp: boolean
  readonly contextExport: boolean
}

export interface AgentDefaultConfig {
  readonly id: AgentSystemId
  readonly label: string
  readonly nativeLabel: string
  readonly shortCode: string
  readonly accentColor: string
  readonly endpoint: string
  readonly transport: AgentAdapterMode
  readonly defaultModel: string
  readonly contextWindow: number
  readonly autoSync: boolean
  readonly capabilities: AgentCapabilities
}

export interface AgentContextSnapshot {
  readonly usedTokens: number
  readonly contextWindow: number
  readonly activeModel: string
  readonly activeSessionId: string | null
  readonly turns: number
  readonly toolCalls: number
  readonly lastSyncAt: number | null
}

export interface AgentRuntimeState {
  readonly id: AgentSystemId
  readonly enabled: boolean
  readonly status: AgentConnectionStatus
  readonly endpoint: string
  readonly autoSync: boolean
  readonly context: AgentContextSnapshot
  readonly lastError?: string
}

export interface AgentsRegistryState {
  readonly activeAgentId: AgentSystemId
  readonly agents: Record<AgentSystemId, AgentRuntimeState>
}

export const AGENT_SYSTEM_ORDER: readonly AgentSystemId[] = ['hermes', 'workbuddy', 'codex', 'antigravity']

export const CONNECTION_STATUSES: readonly AgentConnectionStatus[] = ['connected', 'standby', 'disconnected', 'error']

export const AGENT_DEFAULT_CONFIGS: Readonly<Record<AgentSystemId, AgentDefaultConfig>> = {
  hermes: {
    id: 'hermes',
    label: 'Hermes',
    nativeLabel: 'Hermes',
    shortCode: 'HM',
    accentColor: '#3b82f6',
    endpoint: 'http://127.0.0.1:8787/hermes',
    transport: 'mcp-rpc',
    defaultModel: 'hermes-agent',
    contextWindow: 128_000,
    autoSync: true,
    capabilities: {streaming: true, toolCalls: true, subagents: true, mcp: true, contextExport: true},
  },
  workbuddy: {
    id: 'workbuddy',
    label: 'WorkBuddy',
    nativeLabel: 'WorkBuddy',
    shortCode: 'WB',
    accentColor: '#10b981',
    endpoint: 'http://127.0.0.1:9120/workbuddy',
    transport: 'local-daemon',
    defaultModel: 'workbuddy-core',
    contextWindow: 128_000,
    autoSync: true,
    capabilities: {streaming: true, toolCalls: true, subagents: false, mcp: true, contextExport: true},
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    nativeLabel: 'Codex',
    shortCode: 'CX',
    accentColor: '#f59e0b',
    endpoint: 'stdio://codex-cli',
    transport: 'cli-bridge',
    defaultModel: 'codex-1',
    contextWindow: 192_000,
    autoSync: true,
    capabilities: {streaming: true, toolCalls: true, subagents: true, mcp: true, contextExport: true},
  },
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity',
    nativeLabel: '反重力 (Antigravity)',
    shortCode: 'AG',
    accentColor: '#8b5cf6',
    endpoint: 'ipc://antigravity-bridge',
    transport: 'ide-extension',
    defaultModel: 'gemini-2.5-pro',
    contextWindow: 1_000_000,
    autoSync: true,
    capabilities: {streaming: true, toolCalls: true, subagents: true, mcp: true, contextExport: true},
  },
}

export function isAgentSystemId(value: unknown): value is AgentSystemId {
  return value === 'hermes' || value === 'workbuddy' || value === 'codex' || value === 'antigravity'
}

export function createDefaultAgentState(id: AgentSystemId, overrides?: Partial<AgentRuntimeState>): AgentRuntimeState {
  const config = AGENT_DEFAULT_CONFIGS[id]
  return {
    id,
    enabled: true,
    status: id === 'hermes' ? 'connected' : 'standby',
    endpoint: config.endpoint,
    autoSync: config.autoSync,
    ...overrides,
    context: {usedTokens: 0, contextWindow: config.contextWindow, activeModel: config.defaultModel, activeSessionId: null, turns: 0, toolCalls: 0, lastSyncAt: null, ...overrides?.context},
  }
}

export function createInitialAgentsRegistryState(activeAgentId: AgentSystemId = 'hermes'): AgentsRegistryState {
  return {
    activeAgentId,
    agents: {hermes: createDefaultAgentState('hermes'), workbuddy: createDefaultAgentState('workbuddy'), codex: createDefaultAgentState('codex'), antigravity: createDefaultAgentState('antigravity')},
  }
}

export function switchActiveAgent(state: AgentsRegistryState, id: AgentSystemId): AgentsRegistryState {
  if (state.activeAgentId === id) return state
  const target = state.agents[id]
  const nextTarget = target.status === 'disconnected' ? {...target, status: 'standby' as const} : target
  return {activeAgentId: id, agents: nextTarget === target ? state.agents : {...state.agents, [id]: nextTarget}}
}

export function updateAgentRuntime(state: AgentsRegistryState, id: AgentSystemId, patch: Partial<AgentRuntimeState>): AgentsRegistryState {
  const prev = state.agents[id]
  const next: AgentRuntimeState = {...prev, ...patch, context: patch.context ? {...prev.context, ...patch.context} : prev.context}
  return {...state, agents: {...state.agents, [id]: next}}
}

export function updateAgentContext(state: AgentsRegistryState, id: AgentSystemId, patch: Partial<AgentContextSnapshot>): AgentsRegistryState {
  const prev = state.agents[id]
  return {...state, agents: {...state.agents, [id]: {...prev, context: {...prev.context, ...patch}}}}
}

export function contextUsageRatioOf(snapshot: AgentContextSnapshot): number {
  if (snapshot.contextWindow <= 0 || snapshot.usedTokens <= 0) return 0
  return Math.min(1, snapshot.usedTokens / snapshot.contextWindow)
}

export function isAgentConnectionStatus(value: unknown): value is AgentConnectionStatus {
  return typeof value === 'string' && CONNECTION_STATUSES.includes(value as AgentConnectionStatus)
}

export function sanitizeAgentContext(id: AgentSystemId, raw: Partial<AgentContextSnapshot>): AgentContextSnapshot {
  const defaults = AGENT_DEFAULT_CONFIGS[id]
  return {
    usedTokens: typeof raw.usedTokens === 'number' && Number.isFinite(raw.usedTokens) && raw.usedTokens >= 0 ? raw.usedTokens : 0,
    contextWindow: typeof raw.contextWindow === 'number' && Number.isFinite(raw.contextWindow) && raw.contextWindow > 0 ? raw.contextWindow : defaults.contextWindow,
    activeModel: typeof raw.activeModel === 'string' && raw.activeModel !== '' ? raw.activeModel : defaults.defaultModel,
    activeSessionId: typeof raw.activeSessionId === 'string' ? raw.activeSessionId : null,
    turns: typeof raw.turns === 'number' && Number.isFinite(raw.turns) && raw.turns >= 0 ? raw.turns : 0,
    toolCalls: typeof raw.toolCalls === 'number' && Number.isFinite(raw.toolCalls) && raw.toolCalls >= 0 ? raw.toolCalls : 0,
    lastSyncAt: typeof raw.lastSyncAt === 'number' && Number.isFinite(raw.lastSyncAt) ? raw.lastSyncAt : null,
  }
}

export function parseAgentsRegistryState(raw: string | null, defaultAgentId: AgentSystemId = 'hermes'): AgentsRegistryState {
  const fallback = createInitialAgentsRegistryState(defaultAgentId)
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as {activeAgentId?: unknown; agents?: Record<string, unknown> | null} | null
    if (!parsed || typeof parsed !== 'object') return fallback
    const activeAgentId = isAgentSystemId(parsed.activeAgentId) ? parsed.activeAgentId : fallback.activeAgentId
    const agents = {...fallback.agents}
    const storedAgents = parsed.agents
    if (storedAgents !== undefined && storedAgents !== null && typeof storedAgents === 'object') {
      for (const id of AGENT_SYSTEM_ORDER) {
        const stored = storedAgents[id]
        if (stored !== null && stored !== undefined && typeof stored === 'object') {
          const rec = stored as Record<string, unknown>
          agents[id] = createDefaultAgentState(id, {
            enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
            status: isAgentConnectionStatus(rec.status) ? rec.status : undefined,
            endpoint: typeof rec.endpoint === 'string' && rec.endpoint.trim() !== '' ? rec.endpoint : AGENT_DEFAULT_CONFIGS[id].endpoint,
            autoSync: typeof rec.autoSync === 'boolean' ? rec.autoSync : AGENT_DEFAULT_CONFIGS[id].autoSync,
            lastError: typeof rec.lastError === 'string' ? rec.lastError : undefined,
            context: rec.context !== null && rec.context !== undefined && typeof rec.context === 'object' ? sanitizeAgentContext(id, rec.context) : undefined,
          })
        }
      }
    }
    return {activeAgentId, agents}
  } catch {
    return fallback
  }
}
