import {describe, expect, it} from 'bun:test'
import {createElement} from 'react'
import {renderToString} from 'react-dom/server'
import {createAgentsStore, getAgentsStore, useAgentsRegistry} from '../../src/client/agentsStore'
import {createAgentAdapterRegistry} from '../../src/shared/agentAdapter'
import {AGENT_DEFAULT_CONFIGS, AGENT_SYSTEM_ORDER} from '../../src/shared/agentsRegistry'

const STORAGE_KEY = 'dsh-context:agents-registry'

interface MemoryStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function makeStorage(): MemoryStorage & {map: Map<string, string>; failWrite: boolean} {
  const map = new Map<string, string>()
  const storage = {
    map,
    failWrite: false,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storage.failWrite) throw new Error('quota')
      map.set(key, value)
    },
  }
  return storage
}

function withStorage<T>(raw: string | null, fn: (storage: ReturnType<typeof makeStorage>) => T): T {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const storage = makeStorage()
  if (raw !== null) storage.map.set(STORAGE_KEY, raw)
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: storage})
  try {
    return fn(storage)
  } finally {
    if (prev === undefined) delete (globalThis as {localStorage?: unknown}).localStorage
    else Object.defineProperty(globalThis, 'localStorage', prev)
  }
}

describe('agentsStore', () => {
  it('restores a valid stored registry including all runtime and context fields', () => {
    const stored = {
      activeAgentId: 'codex',
      agents: Object.fromEntries(
        AGENT_SYSTEM_ORDER.map(id => [
          id,
          {
            enabled: id !== 'hermes',
            status: id === 'hermes' ? 'error' : 'connected',
            endpoint: `http://${id}.local`,
            autoSync: id !== 'workbuddy',
            lastError: id === 'hermes' ? 'boom' : undefined,
            context: {usedTokens: 10, contextWindow: 4096, activeModel: 'custom', activeSessionId: 's1', turns: 2, toolCalls: 3, lastSyncAt: 99},
          },
        ]),
      ),
    }
    withStorage(JSON.stringify(stored), storage => {
      const store = createAgentsStore({probe: {platform: 'hermes'}})
      expect(store.getSnapshot().activeAgentId).toBe('codex')
      expect(store.getSnapshot().agents.hermes.enabled).toBe(false)
      expect(store.getSnapshot().agents.hermes.lastError).toBe('boom')
      expect(store.getSnapshot().agents.codex.context.usedTokens).toBe(10)
      expect(store.getSnapshot().agents.codex.context.activeModel).toBe('custom')
      store.selectAgent('hermes')
      expect(storage.map.has(STORAGE_KEY)).toBe(true)
    })
  })

  it('falls back to defaults on malformed JSON and invalid stored values', () => {
    withStorage('not-json', () => {
      const store = createAgentsStore({probe: {platform: 'dsh'}})
      expect(store.getSnapshot().activeAgentId).toBe('hermes')
    })
    withStorage('null', () => {
      expect(createAgentsStore().getSnapshot().activeAgentId).toBe('hermes')
    })
    withStorage('123', () => {
      expect(createAgentsStore().getSnapshot().activeAgentId).toBe('hermes')
    })
    const invalid = {
      activeAgentId: 'alien',
      agents: {
        hermes: {
          enabled: 'yes',
          status: 'weird',
          endpoint: '   ',
          autoSync: 'no',
          lastError: 5,
          context: {usedTokens: -1, contextWindow: 0, activeModel: '', activeSessionId: 7, turns: -2, toolCalls: 'x', lastSyncAt: 'y'},
        },
        workbuddy: {enabled: true, status: 'standby', endpoint: 'http://wb', autoSync: true, context: null},
        antigravity: 42,
      },
    }
    withStorage(JSON.stringify(invalid), () => {
      const store = createAgentsStore({probe: {platform: 'codex'}})
      const snap = store.getSnapshot()
      expect(snap.activeAgentId).toBe('codex')
      expect(snap.agents.hermes.enabled).toBe(true)
      expect(snap.agents.hermes.status).toBeUndefined()
      expect(snap.agents.hermes.endpoint).toBe(AGENT_DEFAULT_CONFIGS.hermes.endpoint)
      expect(snap.agents.hermes.autoSync).toBe(AGENT_DEFAULT_CONFIGS.hermes.autoSync)
      expect(snap.agents.hermes.lastError).toBeUndefined()
      expect(snap.agents.hermes.context).toEqual({
        usedTokens: 0,
        contextWindow: AGENT_DEFAULT_CONFIGS.hermes.contextWindow,
        activeModel: AGENT_DEFAULT_CONFIGS.hermes.defaultModel,
        activeSessionId: null,
        turns: 0,
        toolCalls: 0,
        lastSyncAt: null,
      })
      expect(snap.agents.workbuddy.status).toBe('standby')
      expect(snap.agents.antigravity.status).toBe('standby')
    })
  })

  it('survives storage write failures during mutations', () => {
    withStorage(null, storage => {
      storage.failWrite = true
      const store = createAgentsStore({probe: {platform: 'hermes'}})
      store.selectAgent('codex')
      expect(store.getSnapshot().activeAgentId).toBe('codex')
    })
  })

  it('exercises all runtime mutations and subscriptions', async () => {
    const registry = createAgentAdapterRegistry({codex: {now: () => 7000, fetchContext: async () => ({usedTokens: 8000, turns: 3, toolCalls: 4, activeSessionId: 'cx-1'})}})
    withStorage(null, () => {
      const store = createAgentsStore({adapters: registry, probe: {platform: 'hermes'}})
      let notifications = 0
      const unsubscribe = store.subscribe(() => {
        notifications += 1
      })
      store.selectAgent('codex')
      expect(store.getSnapshot().activeAgentId).toBe('codex')
      store.setStatus('codex', 'error', 'timeout')
      expect(store.getSnapshot().agents.codex.status).toBe('error')
      expect(store.getSnapshot().agents.codex.lastError).toBe('timeout')
      store.toggleEnabled('codex')
      expect(store.getSnapshot().agents.codex.enabled).toBe(false)
      expect(store.getSnapshot().agents.codex.status).toBe('disconnected')
      store.toggleEnabled('codex')
      expect(store.getSnapshot().agents.codex.status).toBe('standby')
      store.setEndpoint('codex', 'http://custom')
      expect(store.getSnapshot().agents.codex.endpoint).toBe('http://custom')
      store.toggleAutoSync('codex')
      expect(store.getSnapshot().agents.codex.autoSync).toBe(false)
      store.syncAgentContext('hermes', {usedTokens: 3000})
      expect(store.getSnapshot().agents.hermes.status).toBe('connected')
      expect(store.getSnapshot().agents.hermes.context.usedTokens).toBe(3000)
      store.updateAgent('hermes', {status: 'standby'})
      expect(store.getSnapshot().agents.hermes.status).toBe('standby')
      store.resetAgent('codex')
      expect(store.getSnapshot().agents.codex.endpoint).toBe(AGENT_DEFAULT_CONFIGS.codex.endpoint)
      const beforeUnsubscribe = notifications
      expect(beforeUnsubscribe).toBeGreaterThan(5)
      unsubscribe()
      store.selectAgent('hermes')
      expect(notifications).toBe(beforeUnsubscribe)
    })
    const store = createAgentsStore({adapters: registry, probe: {platform: 'codex'}})
    const result = await store.syncWithAdapter('codex')
    expect(result.context.usedTokens).toBe(8000)
    expect(store.getSnapshot().agents.codex.context.activeSessionId).toBe('cx-1')
  })

  it('falls back to defaults when reading localStorage throws', () => {
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied')
      },
    })
    try {
      const store = createAgentsStore({probe: {platform: 'hermes'}})
      expect(store.getSnapshot().activeAgentId).toBe('hermes')
      store.selectAgent('codex')
      expect(store.getSnapshot().activeAgentId).toBe('codex')
    } finally {
      if (prev === undefined) delete (globalThis as {localStorage?: unknown}).localStorage
      else Object.defineProperty(globalThis, 'localStorage', prev)
    }
  })

  it('provides a shared singleton store and a React hook view', () => {
    expect(getAgentsStore()).toBe(getAgentsStore())
    const store = getAgentsStore()
    const html = renderToString(
      createElement(() => {
        const registry = useAgentsRegistry(store)
        return createElement('span', null, registry.activeAgentId)
      }),
    )
    expect(html).toContain(store.getSnapshot().activeAgentId)
  })
})
