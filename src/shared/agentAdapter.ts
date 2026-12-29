import {
  AGENT_DEFAULT_CONFIGS,
  AGENT_SYSTEM_ORDER,
  contextUsageRatioOf,
  type AgentConnectionStatus,
  type AgentContextSnapshot,
  type AgentDefaultConfig,
  type AgentRuntimeState,
  type AgentSystemId,
} from './agentsRegistry'
import {estimateSystemContent, estimateSystemTokens, estimateTextTokens} from './estimate'

export type AgentEnvironmentPlatform = 'dsh' | AgentSystemId | 'standalone'

export interface AgentEnvironmentProbe {
  readonly platform?: string
  readonly globals?: Record<string, unknown>
  readonly env?: Record<string, string | undefined>
  readonly userAgent?: string
  readonly locationSearch?: string
}

export interface DetectedAgentEnvironment {
  readonly platform: AgentEnvironmentPlatform
  readonly agentId: AgentSystemId
}

export interface AgentTokenMessage {
  readonly role?: string
  readonly content?: unknown
  readonly tokens?: number
}

export interface AgentTokenCountInput {
  readonly text?: string
  readonly systemPrompt?: string
  readonly messages?: readonly AgentTokenMessage[]
  readonly usedTokens?: number
  readonly contextWindow?: number
}

export interface AgentTokenStats {
  readonly usedTokens: number
  readonly contextWindow: number
  readonly remainingTokens: number
  readonly usageRatio: number
  readonly estimated: boolean
}

export interface AgentContextQuery {
  readonly sessionId?: string | null
  readonly endpoint?: string
  readonly liveSnapshot?: Partial<AgentContextSnapshot>
  readonly tokenInput?: AgentTokenCountInput
  readonly signal?: AbortSignal
}

export interface AgentSyncResult {
  readonly id: AgentSystemId
  readonly status: AgentConnectionStatus
  readonly context: AgentContextSnapshot
  readonly tokenStats: AgentTokenStats
  readonly syncedAt: number
  readonly source: 'remote' | 'live' | 'fallback'
  readonly error?: string
}

export interface AgentAdapterOptions {
  readonly endpoint?: string
  readonly fetchContext?: (query: AgentContextQuery) => Promise<Partial<AgentContextSnapshot> | null>
  readonly now?: () => number
}

export interface AgentAdapter {
  readonly id: AgentSystemId
  readonly config: AgentDefaultConfig
  detectEnvironment(probe?: AgentEnvironmentProbe): boolean
  getContext(query?: AgentContextQuery): Promise<AgentContextSnapshot>
  countTokens(input: AgentTokenCountInput): AgentTokenStats
  syncState(current: AgentRuntimeState, query?: AgentContextQuery): Promise<AgentSyncResult>
}

export type AgentAdapterRegistry = Readonly<Record<AgentSystemId, AgentAdapter>>

const ENV_SIGNATURES: Readonly<Record<AgentSystemId, {envs: readonly string[]; globals: readonly string[]}>> = {
  hermes: {envs: ['HERMES_HOME', 'HERMES_AGENT', 'HERMES_SESSION'], globals: ['__HERMES__', 'hermes']},
  workbuddy: {envs: ['WORKBUDDY_HOME', 'WORKBUDDY_SESSION', 'WORKBUDDY_DAEMON'], globals: ['__WORKBUDDY__', 'workbuddy']},
  codex: {envs: ['CODEX_HOME', 'CODEX_CLI', 'OPENAI_CODEX'], globals: ['__CODEX__', 'codex']},
  antigravity: {envs: ['ANTIGRAVITY_AGENT', 'ANTIGRAVITY_BRIDGE', 'AGY_SESSION'], globals: ['__ANTIGRAVITY__', 'antigravity']},
}

function readDefaultProbe(): AgentEnvironmentProbe {
  const g = globalThis as Record<string, unknown>
  const proc = g.process as {env?: Record<string, string | undefined>} | undefined
  const nav = g.navigator as {userAgent?: string} | undefined
  const loc = g.location as {search?: string} | undefined
  return {globals: g, env: proc?.env, userAgent: typeof nav?.userAgent === 'string' ? nav.userAgent : undefined, locationSearch: typeof loc?.search === 'string' ? loc.search : undefined}
}

function parsePlatformToken(raw: unknown): AgentEnvironmentPlatform | null {
  if (typeof raw !== 'string') return null
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'dsh' || normalized === 'deepseek-harness') return 'dsh'
  if (normalized === 'hermes' || normalized === 'workbuddy' || normalized === 'codex' || normalized === 'antigravity') return normalized
  if (normalized === 'standalone') return 'standalone'
  return null
}

function readQueryAgentParam(search: string | undefined): AgentEnvironmentPlatform | null {
  if (!search) return null
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
    return parsePlatformToken(params.get('agent')) ?? parsePlatformToken(params.get('platform'))
  } catch {
    return null
  }
}

function matchesSystemProbe(id: AgentSystemId, probe: AgentEnvironmentProbe): boolean {
  const sig = ENV_SIGNATURES[id]
  if (probe.env) {
    if (parsePlatformToken(probe.env.DSH_AGENT) === id) return true
    for (const key of sig.envs) {
      const val = probe.env[key]
      if (typeof val === 'string' && val.trim() !== '') return true
    }
  }
  if (probe.globals) {
    for (const key of sig.globals) {
      if (probe.globals[key] !== undefined && probe.globals[key] !== null) return true
    }
  }
  if (probe.userAgent?.toLowerCase().includes(id)) return true
  return false
}

export function detectAgentEnvironment(probe: AgentEnvironmentProbe = readDefaultProbe()): DetectedAgentEnvironment {
  const fromPlatform = parsePlatformToken(probe.platform) ?? readQueryAgentParam(probe.locationSearch) ?? parsePlatformToken(probe.env?.DSH_PLATFORM)
  if (fromPlatform !== null) {
    const agentId: AgentSystemId = fromPlatform === 'dsh' || fromPlatform === 'standalone' ? 'hermes' : fromPlatform
    return {platform: fromPlatform, agentId}
  }
  for (const id of AGENT_SYSTEM_ORDER) {
    if (matchesSystemProbe(id, probe)) return {platform: id, agentId: id}
  }
  if (probe.globals?.__DSH__ !== undefined || (probe.env?.DSH_HOME !== undefined && probe.env.DSH_HOME !== '')) {
    return {platform: 'dsh', agentId: 'hermes'}
  }
  return {platform: 'standalone', agentId: 'hermes'}
}

function estimateMessageTokens(message: AgentTokenMessage): number {
  if (typeof message.tokens === 'number' && Number.isFinite(message.tokens) && message.tokens >= 0) return message.tokens
  if (typeof message.content === 'string') return estimateTextTokens(message.content)
  if (Array.isArray(message.content)) return estimateSystemContent(message.content)
  if (message.content !== undefined && message.content !== null) return estimateTextTokens(JSON.stringify(message.content))
  return 0
}

export function countAgentTokens(id: AgentSystemId, input: AgentTokenCountInput = {}): AgentTokenStats {
  const config = AGENT_DEFAULT_CONFIGS[id]
  const contextWindow = typeof input.contextWindow === 'number' && Number.isFinite(input.contextWindow) && input.contextWindow > 0 ? input.contextWindow : config.contextWindow
  if (typeof input.usedTokens === 'number' && Number.isFinite(input.usedTokens) && input.usedTokens >= 0) {
    const usedTokens = Math.round(input.usedTokens)
    const remainingTokens = Math.max(0, contextWindow - usedTokens)
    const usageRatio = contextUsageRatioOf({usedTokens, contextWindow, activeModel: config.defaultModel, activeSessionId: null, turns: 0, toolCalls: 0, lastSyncAt: null})
    return {usedTokens, contextWindow, remainingTokens, usageRatio, estimated: false}
  }
  let total = 0
  if (input.systemPrompt) total += estimateSystemTokens(input.systemPrompt)
  if (input.text) total += estimateTextTokens(input.text)
  if (input.messages) {
    for (const message of input.messages) total += estimateMessageTokens(message)
  }
  const usedTokens = Math.max(0, Math.round(total))
  const remainingTokens = Math.max(0, contextWindow - usedTokens)
  const usageRatio = contextUsageRatioOf({usedTokens, contextWindow, activeModel: config.defaultModel, activeSessionId: null, turns: 0, toolCalls: 0, lastSyncAt: null})
  return {usedTokens, contextWindow, remainingTokens, usageRatio, estimated: true}
}

function normalizeSnapshot(
  id: AgentSystemId,
  partial: Partial<AgentContextSnapshot> | null | undefined,
  tokenStats: AgentTokenStats,
  sessionId: string | null | undefined,
  syncedAt: number,
): AgentContextSnapshot {
  const config = AGENT_DEFAULT_CONFIGS[id]
  const usedTokens = typeof partial?.usedTokens === 'number' && Number.isFinite(partial.usedTokens) && partial.usedTokens >= 0 ? Math.round(partial.usedTokens) : tokenStats.usedTokens
  const contextWindow = typeof partial?.contextWindow === 'number' && Number.isFinite(partial.contextWindow) && partial.contextWindow > 0 ? Math.round(partial.contextWindow) : tokenStats.contextWindow
  const activeModel = typeof partial?.activeModel === 'string' && partial.activeModel.trim() !== '' ? partial.activeModel : config.defaultModel
  const activeSessionId = partial?.activeSessionId !== undefined ? partial.activeSessionId : (sessionId ?? null)
  const turns = typeof partial?.turns === 'number' && Number.isFinite(partial.turns) && partial.turns >= 0 ? Math.round(partial.turns) : 0
  const toolCalls = typeof partial?.toolCalls === 'number' && Number.isFinite(partial.toolCalls) && partial.toolCalls >= 0 ? Math.round(partial.toolCalls) : 0
  const lastSyncAt = typeof partial?.lastSyncAt === 'number' && Number.isFinite(partial.lastSyncAt) ? partial.lastSyncAt : syncedAt
  return {usedTokens, contextWindow, activeModel, activeSessionId, turns, toolCalls, lastSyncAt}
}

function createBaseAgentAdapter(id: AgentSystemId, options: AgentAdapterOptions = {}): AgentAdapter {
  const config = AGENT_DEFAULT_CONFIGS[id]
  const now = options.now ?? (() => Date.now())

  const countTokens = (input: AgentTokenCountInput): AgentTokenStats => countAgentTokens(id, input)

  const detectEnvironment = (probe: AgentEnvironmentProbe = readDefaultProbe()): boolean => {
    const detected = detectAgentEnvironment(probe)
    return detected.platform === id || matchesSystemProbe(id, probe)
  }

  const getContext = async (query: AgentContextQuery = {}): Promise<AgentContextSnapshot> => {
    const tokenStats = countTokens({
      ...query.tokenInput,
      usedTokens: query.tokenInput?.usedTokens ?? query.liveSnapshot?.usedTokens,
      contextWindow: query.tokenInput?.contextWindow ?? query.liveSnapshot?.contextWindow,
    })
    const remote = options.fetchContext ? await options.fetchContext({...query, endpoint: query.endpoint ?? options.endpoint ?? config.endpoint}) : null
    const merged: Partial<AgentContextSnapshot> = {...query.liveSnapshot, ...remote}
    return normalizeSnapshot(id, merged, tokenStats, query.sessionId, now())
  }

  const syncState = async (current: AgentRuntimeState, query: AgentContextQuery = {}): Promise<AgentSyncResult> => {
    const syncedAt = now()
    if (!current.enabled) {
      const tokenStats = countTokens({usedTokens: current.context.usedTokens, contextWindow: current.context.contextWindow})
      return {id, status: 'disconnected', context: current.context, tokenStats, syncedAt, source: 'fallback'}
    }
    try {
      const effectiveQuery: AgentContextQuery = {
        ...query,
        endpoint: query.endpoint ?? current.endpoint,
        sessionId: query.sessionId ?? current.context.activeSessionId,
        liveSnapshot: {...current.context, ...query.liveSnapshot},
      }
      const context = await getContext(effectiveQuery)
      const tokenStats = countTokens({usedTokens: context.usedTokens, contextWindow: context.contextWindow})
      const source: AgentSyncResult['source'] = options.fetchContext ? 'remote' : query.liveSnapshot || query.tokenInput ? 'live' : 'fallback'
      return {id, status: 'connected', context, tokenStats, syncedAt, source}
    } catch (err) {
      const tokenStats = countTokens({usedTokens: current.context.usedTokens, contextWindow: current.context.contextWindow})
      const error = err instanceof Error ? err.message : String(err)
      return {id, status: 'error', context: current.context, tokenStats, syncedAt, source: 'fallback', error}
    }
  }

  return {id, config, detectEnvironment, getContext, countTokens, syncState}
}

export function createHermesAdapter(options?: AgentAdapterOptions): AgentAdapter {
  return createBaseAgentAdapter('hermes', options)
}

export function createWorkBuddyAdapter(options?: AgentAdapterOptions): AgentAdapter {
  return createBaseAgentAdapter('workbuddy', options)
}

export function createCodexAdapter(options?: AgentAdapterOptions): AgentAdapter {
  return createBaseAgentAdapter('codex', options)
}

export function createAntigravityAdapter(options?: AgentAdapterOptions): AgentAdapter {
  return createBaseAgentAdapter('antigravity', options)
}

export function createAgentAdapter(id: AgentSystemId, options?: AgentAdapterOptions): AgentAdapter {
  switch (id) {
    case 'hermes':
      return createHermesAdapter(options)
    case 'workbuddy':
      return createWorkBuddyAdapter(options)
    case 'codex':
      return createCodexAdapter(options)
    case 'antigravity':
      return createAntigravityAdapter(options)
  }
}

export function createAgentAdapterRegistry(options?: Partial<Record<AgentSystemId, AgentAdapterOptions>>): AgentAdapterRegistry {
  return {
    hermes: createHermesAdapter(options?.hermes),
    workbuddy: createWorkBuddyAdapter(options?.workbuddy),
    codex: createCodexAdapter(options?.codex),
    antigravity: createAntigravityAdapter(options?.antigravity),
  }
}

const defaultRegistry = createAgentAdapterRegistry()

export function getAgentAdapter(id: AgentSystemId): AgentAdapter {
  return defaultRegistry[id]
}
