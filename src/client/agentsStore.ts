import {useSyncExternalStore} from 'react'
import {
  createAgentAdapterRegistry,
  detectAgentEnvironment,
  type AgentAdapterRegistry,
  type AgentContextQuery,
  type AgentEnvironmentProbe,
  type AgentSyncResult,
  type DetectedAgentEnvironment,
} from '../shared/agentAdapter'
import {
  createDefaultAgentState,
  parseAgentsRegistryState,
  switchActiveAgent,
  updateAgentContext,
  updateAgentRuntime,
  type AgentConnectionStatus,
  type AgentContextSnapshot,
  type AgentRuntimeState,
  type AgentSystemId,
  type AgentsRegistryState,
} from '../shared/agentsRegistry'

const STORAGE_KEY = 'dsh-context:agents-registry'

function readStoredRegistry(defaultAgentId: AgentSystemId): AgentsRegistryState {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY)
    return parseAgentsRegistryState(raw, defaultAgentId)
  } catch {
    return parseAgentsRegistryState(null, defaultAgentId)
  }
}

function writeStoredRegistry(state: AgentsRegistryState): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {}
}

export interface CreateAgentsStoreOptions {
  readonly adapters?: AgentAdapterRegistry
  readonly probe?: AgentEnvironmentProbe
}

export interface AgentsStore {
  readonly detectedEnvironment: DetectedAgentEnvironment
  readonly getSnapshot: () => AgentsRegistryState
  readonly subscribe: (listener: () => void) => () => void
  readonly selectAgent: (id: AgentSystemId) => void
  readonly setStatus: (id: AgentSystemId, status: AgentConnectionStatus, lastError?: string) => void
  readonly toggleEnabled: (id: AgentSystemId) => void
  readonly setEndpoint: (id: AgentSystemId, endpoint: string) => void
  readonly toggleAutoSync: (id: AgentSystemId) => void
  readonly syncAgentContext: (id: AgentSystemId, patch?: Partial<AgentContextSnapshot>) => void
  readonly syncWithAdapter: (id: AgentSystemId, query?: AgentContextQuery) => Promise<AgentSyncResult>
  readonly resetAgent: (id: AgentSystemId) => void
  readonly updateAgent: (id: AgentSystemId, patch: Partial<AgentRuntimeState>) => void
}

export function createAgentsStore(options: CreateAgentsStoreOptions = {}): AgentsStore {
  const detectedEnvironment = detectAgentEnvironment(options.probe)
  const adapters = options.adapters ?? createAgentAdapterRegistry()
  let state = readStoredRegistry(detectedEnvironment.agentId)
  const listeners = new Set<() => void>()

  const commit = (next: AgentsRegistryState): void => {
    if (next === state) return
    state = next
    writeStoredRegistry(state)
    for (const listener of listeners) listener()
  }

  return {
    detectedEnvironment,
    getSnapshot: () => state,
    subscribe: listener => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    selectAgent: id => {
      commit(switchActiveAgent(state, id))
    },
    setStatus: (id, status, lastError) => {
      commit(updateAgentRuntime(state, id, {status, lastError}))
    },
    toggleEnabled: id => {
      const current = state.agents[id]
      const enabled = !current.enabled
      commit(updateAgentRuntime(state, id, {enabled, status: enabled ? 'standby' : 'disconnected'}))
    },
    setEndpoint: (id, endpoint) => {
      commit(updateAgentRuntime(state, id, {endpoint}))
    },
    toggleAutoSync: id => {
      const current = state.agents[id]
      commit(updateAgentRuntime(state, id, {autoSync: !current.autoSync}))
    },
    syncAgentContext: (id, patch) => {
      const now = Date.now()
      const current = state.agents[id]
      const adapter = adapters[id]
      const stats = adapter.countTokens({usedTokens: patch?.usedTokens ?? current.context.usedTokens, contextWindow: patch?.contextWindow ?? current.context.contextWindow})
      const withContext = updateAgentContext(state, id, {...patch, usedTokens: stats.usedTokens, contextWindow: stats.contextWindow, lastSyncAt: patch?.lastSyncAt ?? now})
      commit(updateAgentRuntime(withContext, id, {status: 'connected', lastError: undefined}))
    },
    syncWithAdapter: async (id, query) => {
      const current = state.agents[id]
      const adapter = adapters[id]
      const result = await adapter.syncState(current, query)
      commit(updateAgentRuntime(state, id, {status: result.status, context: result.context, lastError: result.error}))
      return result
    },
    resetAgent: id => {
      commit({...state, agents: {...state.agents, [id]: createDefaultAgentState(id)}})
    },
    updateAgent: (id, patch) => {
      commit(updateAgentRuntime(state, id, patch))
    },
  }
}

let sharedStore: AgentsStore | null = null

export function getAgentsStore(): AgentsStore {
  sharedStore ??= createAgentsStore()
  return sharedStore
}

export function useAgentsRegistry(store: AgentsStore = getAgentsStore()): AgentsRegistryState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}
