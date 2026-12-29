import {describe, expect, it} from 'bun:test'
import {
  AGENT_DEFAULT_CONFIGS,
  AGENT_SYSTEM_ORDER,
  contextUsageRatioOf,
  createDefaultAgentState,
  createInitialAgentsRegistryState,
  isAgentSystemId,
  switchActiveAgent,
  updateAgentContext,
  updateAgentRuntime,
} from '../../src/shared/agentsRegistry'

describe('agentsRegistry', () => {
  it('defines defaults for hermes, workbuddy, codex, and antigravity', () => {
    expect(AGENT_SYSTEM_ORDER).toEqual(['hermes', 'workbuddy', 'codex', 'antigravity'])
    for (const id of AGENT_SYSTEM_ORDER) {
      expect(isAgentSystemId(id)).toBe(true)
      expect(AGENT_DEFAULT_CONFIGS[id].id).toBe(id)
      expect(AGENT_DEFAULT_CONFIGS[id].contextWindow).toBeGreaterThan(0)
    }
    expect(isAgentSystemId('unknown')).toBe(false)
  })

  it('creates initial state and switches active agent', () => {
    const initial = createInitialAgentsRegistryState()
    expect(initial.activeAgentId).toBe('hermes')
    expect(initial.agents.hermes.status).toBe('connected')
    expect(initial.agents.antigravity.status).toBe('standby')

    const disconnected = updateAgentRuntime(initial, 'codex', {status: 'disconnected'})
    const switched = switchActiveAgent(disconnected, 'codex')
    expect(switched.activeAgentId).toBe('codex')
    expect(switched.agents.codex.status).toBe('standby')
    expect(switchActiveAgent(switched, 'codex')).toBe(switched)
  })

  it('updates agent context and computes usage ratio', () => {
    const initial = createInitialAgentsRegistryState('workbuddy')
    const updated = updateAgentContext(initial, 'workbuddy', {usedTokens: 64_000, contextWindow: 128_000, turns: 4, toolCalls: 9})
    expect(contextUsageRatioOf(updated.agents.workbuddy.context)).toBe(0.5)
    expect(contextUsageRatioOf(createDefaultAgentState('hermes').context)).toBe(0)
    expect(contextUsageRatioOf({...createDefaultAgentState('hermes').context, usedTokens: 500_000, contextWindow: 128_000})).toBe(1)
  })
})
