import {describe, expect, it} from 'bun:test'
import {createAgentsStore} from '../../src/client/agentsStore'
import {
  countAgentTokens,
  createAgentAdapter,
  createAgentAdapterRegistry,
  createAntigravityAdapter,
  createCodexAdapter,
  createHermesAdapter,
  createWorkBuddyAdapter,
  detectAgentEnvironment,
  getAgentAdapter,
} from '../../src/shared/agentAdapter'
import {AGENT_SYSTEM_ORDER, createDefaultAgentState} from '../../src/shared/agentsRegistry'

describe('agentAdapter', () => {
  it('detects environments from platform, query params, env vars, globals, and user agent', () => {
    expect(detectAgentEnvironment({platform: 'Hermes'})).toEqual({platform: 'hermes', agentId: 'hermes'})
    expect(detectAgentEnvironment({platform: 'deepseek-harness'})).toEqual({platform: 'dsh', agentId: 'hermes'})
    expect(detectAgentEnvironment({locationSearch: '?agent=workbuddy'})).toEqual({platform: 'workbuddy', agentId: 'workbuddy'})
    expect(detectAgentEnvironment({locationSearch: '?platform=codex'})).toEqual({platform: 'codex', agentId: 'codex'})
    expect(detectAgentEnvironment({locationSearch: 'bad=%ZZ'})).toEqual({platform: 'standalone', agentId: 'hermes'})
    expect(detectAgentEnvironment({locationSearch: 123 as unknown as string})).toEqual({platform: 'standalone', agentId: 'hermes'})
    expect(detectAgentEnvironment({platform: 'standalone'})).toEqual({platform: 'standalone', agentId: 'hermes'})
    expect(detectAgentEnvironment({env: {DSH_PLATFORM: 'NOT_A_REAL_AGENT'}})).toEqual({platform: 'standalone', agentId: 'hermes'})
    expect(detectAgentEnvironment({env: {DSH_AGENT: 'antigravity'}})).toEqual({platform: 'antigravity', agentId: 'antigravity'})
    expect(detectAgentEnvironment({env: {CODEX_CLI: '1'}})).toEqual({platform: 'codex', agentId: 'codex'})
    expect(detectAgentEnvironment({env: {WORKBUDDY_HOME: '/tmp/wb'}})).toEqual({platform: 'workbuddy', agentId: 'workbuddy'})
    expect(detectAgentEnvironment({globals: {__ANTIGRAVITY__: true}})).toEqual({platform: 'antigravity', agentId: 'antigravity'})
    expect(detectAgentEnvironment({globals: {__DSH__: {}}})).toEqual({platform: 'dsh', agentId: 'hermes'})
    expect(detectAgentEnvironment({userAgent: 'WorkBuddy-Desktop/1.0'})).toEqual({platform: 'workbuddy', agentId: 'workbuddy'})
    expect(detectAgentEnvironment({})).toEqual({platform: 'standalone', agentId: 'hermes'})
    const autoDetected = detectAgentEnvironment()
    expect(autoDetected.agentId).toBe('hermes')
  })

  it('counts explicit and estimated tokens with remaining and usage ratio', () => {
    const explicit = countAgentTokens('hermes', {usedTokens: 32_000, contextWindow: 128_000})
    expect(explicit).toEqual({usedTokens: 32_000, contextWindow: 128_000, remainingTokens: 96_000, usageRatio: 0.25, estimated: false})

    const estimated = countAgentTokens('antigravity', {
      systemPrompt: 'You are helpful.',
      text: 'Hello world',
      messages: [
        {role: 'user', content: 'hi'},
        {role: 'assistant', content: [{type: 'text', text: 'hello'}]},
        {role: 'tool', content: {ok: true}},
        {role: 'user', content: null, tokens: 12},
        {role: 'system'},
      ],
    })
    expect(estimated.estimated).toBe(true)
    expect(estimated.contextWindow).toBe(1_000_000)
    expect(estimated.usedTokens).toBeGreaterThan(12)
    expect(estimated.remainingTokens).toBe(1_000_000 - estimated.usedTokens)
  })

  it('provides lightweight adapters for hermes, workbuddy, codex, and antigravity', async () => {
    const fixedNow = () => 1_700_000_000_000
    const adapters = [createHermesAdapter({now: fixedNow}), createWorkBuddyAdapter({now: fixedNow}), createCodexAdapter({now: fixedNow}), createAntigravityAdapter({now: fixedNow})]

    for (const adapter of adapters) {
      expect(AGENT_SYSTEM_ORDER).toContain(adapter.id)
      expect(adapter.detectEnvironment({platform: adapter.id})).toBe(true)
      expect(adapter.detectEnvironment({platform: 'standalone'})).toBe(false)

      const ctx = await adapter.getContext({sessionId: `sess-${adapter.id}`, liveSnapshot: {usedTokens: 2048, turns: 3, toolCalls: 5, activeModel: `${adapter.id}-custom`}})
      expect(ctx.activeSessionId).toBe(`sess-${adapter.id}`)
      expect(ctx.usedTokens).toBe(2048)
      expect(ctx.turns).toBe(3)
      expect(ctx.toolCalls).toBe(5)
      expect(ctx.activeModel).toBe(`${adapter.id}-custom`)
      expect(ctx.lastSyncAt).toBe(1_700_000_000_000)
    }

    for (const id of AGENT_SYSTEM_ORDER) {
      expect(createAgentAdapter(id).id).toBe(id)
      expect(getAgentAdapter(id).id).toBe(id)
    }

    const defaultNowCtx = await getAgentAdapter('hermes').getContext({sessionId: 'default-now'})
    expect(defaultNowCtx.lastSyncAt).toBeGreaterThan(0)
  })

  it('syncs state for remote, live, fallback, disabled, and error scenarios', async () => {
    const remoteAdapter = createHermesAdapter({now: () => 5000, fetchContext: async () => ({usedTokens: 4096, activeModel: 'hermes-remote', turns: 6, toolCalls: 2})})
    const current = createDefaultAgentState('hermes')
    const remoteResult = await remoteAdapter.syncState(current, {sessionId: 's1'})
    expect(remoteResult.status).toBe('connected')
    expect(remoteResult.source).toBe('remote')
    expect(remoteResult.context.usedTokens).toBe(4096)
    expect(remoteResult.context.activeModel).toBe('hermes-remote')

    const disabledResult = await remoteAdapter.syncState({...current, enabled: false})
    expect(disabledResult.status).toBe('disconnected')
    expect(disabledResult.source).toBe('fallback')

    const localAdapter = createCodexAdapter({now: () => 6000})
    const liveResult = await localAdapter.syncState(createDefaultAgentState('codex'), {liveSnapshot: {usedTokens: 1024}})
    expect(liveResult.status).toBe('connected')
    expect(liveResult.source).toBe('live')

    const fallbackResult = await localAdapter.syncState(createDefaultAgentState('codex'))
    expect(fallbackResult.status).toBe('connected')
    expect(fallbackResult.source).toBe('fallback')

    const failingAdapter = createAntigravityAdapter({
      now: () => 7000,
      fetchContext: async () => {
        throw new Error('bridge offline')
      },
    })
    const errorResult = await failingAdapter.syncState(createDefaultAgentState('antigravity'))
    expect(errorResult.status).toBe('error')
    expect(errorResult.error).toBe('bridge offline')
    expect(errorResult.source).toBe('fallback')
  })

  it('integrates environment detection and adapter sync into agentsStore', async () => {
    const registry = createAgentAdapterRegistry({codex: {now: () => 9000, fetchContext: async () => ({usedTokens: 12_000, turns: 4, toolCalls: 7, activeSessionId: 'codex-s1'})}})
    const store = createAgentsStore({adapters: registry, probe: {platform: 'codex'}})
    expect(store.detectedEnvironment).toEqual({platform: 'codex', agentId: 'codex'})
    expect(store.getSnapshot().activeAgentId).toBe('codex')

    const result = await store.syncWithAdapter('codex')
    expect(result.status).toBe('connected')
    expect(store.getSnapshot().agents.codex.context.usedTokens).toBe(12_000)
    expect(store.getSnapshot().agents.codex.context.activeSessionId).toBe('codex-s1')

    store.syncAgentContext('hermes', {usedTokens: 2500, turns: 2})
    expect(store.getSnapshot().agents.hermes.status).toBe('connected')
    expect(store.getSnapshot().agents.hermes.context.usedTokens).toBe(2500)
  })
})
