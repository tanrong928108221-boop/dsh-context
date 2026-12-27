// @vitest-environment jsdom
import assert from 'node:assert/strict'
import {act, createElement as h} from 'react'
import {afterEach, describe, test} from 'vitest'
import {createAgentsStore, getAgentsStore} from '../../../src/client/agentsStore'
import {makeAgentSwitcherPanel} from '../../../src/client/components/agentSwitcherPanel'
import {AGENT_DEFAULT_CONFIGS} from '../../../src/shared/agentsRegistry'
import {
  assertElementAttribute,
  assertElementCount,
  assertElementExists,
  assertElementText,
  assertElementTexts,
  click,
  flush,
  makeKit,
  mount,
  query,
  queryAll,
  text,
  typeText,
  until,
} from '../helpers/kit'

const kit = makeKit()
const Panel = makeAgentSwitcherPanel(kit)

function makeStore(platform: 'hermes' | 'dsh' = 'hermes') {
  localStorage.clear()
  return createAgentsStore({probe: {platform}})
}

function buttonByText(container: ParentNode, label: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>(container, 'button').find(b => text(b).includes(label))
  assert.ok(found !== undefined, `button not found: ${label}`)
  return found
}

afterEach(() => {
  localStorage.clear()
})

describe('agentSwitcherPanel', () => {
  test('full panel renders the registry, capabilities, live context and wires connect, sync, reset, endpoint and auto-sync', async () => {
    const store = makeStore()
    const m = await mount(h(Panel, {store, platform: 'codex', sessionId: 's1', liveUsedTokens: 1000, liveContextWindow: 8000, liveModel: 'live-model', liveTurns: 4, liveToolCalls: 5}))
    await until(() => store.getSnapshot().agents.hermes.context.usedTokens === 1000, 'live context never synced')
    assertElementAttribute(m.container, 'section', 'aria-label', kit.t('agents.switcherTitle'))
    assertElementAttribute(m.container, 'section', 'data-agent-id', 'hermes')
    assertElementAttribute(m.container, 'section', 'data-agent-platform', 'codex')
    assert.ok(query(m.container, 'section').className.includes('lc-card'))
    assertElementText(m.container, '.lc-agent-head-title', kit.t('agents.switcherTitle'))
    assertElementText(m.container, '.lc-agent-head .lc-agent-badge', kit.t('agents.status.connected'))
    const tabs = queryAll<HTMLButtonElement>(m.container, 'button[role="tab"]')
    assert.equal(tabs.length, 4)
    assert.equal(tabs[0].getAttribute('aria-selected'), 'true')
    assert.equal(tabs[1].getAttribute('aria-selected'), 'false')
    assertElementTexts(m.container, '.lc-agent-tab-name', ['Hermes', 'WorkBuddy', 'Codex', 'Antigravity'])
    assertElementTexts(m.container, '.lc-agent-tab-code', ['HM', 'WB', 'CX', 'AG'])
    assertElementCount(m.container, '.lc-agent-cap', 5)
    assertElementText(m.container, '.lc-agent-native', 'Hermes')
    assertElementText(m.container, '.lc-agent-transport', 'mcp-rpc')
    assert.ok(text(query(m.container, '.lc-agent-ctx-row')).includes('1.0k / 8.0k tokens'))
    assert.ok(text(query(m.container, '.lc-agent-ctx-row')).includes('(13%)'))
    assertElementText(m.container, '.lc-agent-ctx-sub', 'live-model')
    assert.ok(text(queryAll(m.container, '.lc-agent-stats')[0]).includes('4'))
    assert.ok(text(queryAll(m.container, '.lc-agent-stats')[0]).includes('5'))
    assert.ok(text(queryAll(m.container, '.lc-agent-stats')[0]).includes('s1'))

    const endpoint = query<HTMLInputElement>(m.container, '.lc-agent-endpoint input[type="text"]')
    assert.equal(endpoint.value, AGENT_DEFAULT_CONFIGS.hermes.endpoint)
    await typeText(endpoint, '  http://hermes.next:9000  ')
    await act(async () => {
      endpoint.dispatchEvent(new FocusEvent('focusout', {bubbles: true}))
    })
    assert.equal(store.getSnapshot().agents.hermes.endpoint, 'http://hermes.next:9000')
    const updatedEndpoint = query<HTMLInputElement>(m.container, '.lc-agent-endpoint input[type="text"]')
    await typeText(updatedEndpoint, '   ')
    await act(async () => {
      updatedEndpoint.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))
    })
    assert.equal(store.getSnapshot().agents.hermes.endpoint, 'http://hermes.next:9000')
    assert.equal(query<HTMLInputElement>(m.container, '.lc-agent-endpoint input[type="text"]').value, 'http://hermes.next:9000')

    const autoSync = query<HTMLInputElement>(m.container, '.lc-agent-autosync input[type="checkbox"]')
    assert.equal(autoSync.checked, true)
    await click(autoSync)
    assert.equal(store.getSnapshot().agents.hermes.autoSync, false)
    await click(query(m.container, '.lc-agent-autosync input[type="checkbox"]'))
    assert.equal(store.getSnapshot().agents.hermes.autoSync, true)

    await click(buttonByText(m.container, kit.t('agents.disconnect')))
    assert.equal(store.getSnapshot().agents.hermes.status, 'disconnected')
    assertElementText(m.container, '.lc-agent-head .lc-agent-badge', kit.t('agents.status.disconnected'))
    await click(buttonByText(m.container, kit.t('agents.connect')))
    await until(() => store.getSnapshot().agents.hermes.status === 'connected', 'connect never re-synced')
    assertElementText(m.container, '.lc-agent-head .lc-agent-badge', kit.t('agents.status.connected'))

    await click(buttonByText(m.container, kit.t('agents.sync')))
    await flush()
    assert.equal(store.getSnapshot().agents.hermes.status, 'connected')

    await click(queryAll<HTMLButtonElement>(m.container, 'button[role="tab"]')[1])
    await flush()
    assert.equal(store.getSnapshot().activeAgentId, 'workbuddy')
    assertElementAttribute(m.container, 'section', 'data-agent-id', 'workbuddy')
    assertElementCount(m.container, '.lc-agent-cap', 4, 'WorkBuddy lacks subagents')
    assertElementText(m.container, '.lc-agent-head .lc-agent-badge', kit.t('agents.status.connected'), 'live props auto-sync the selected agent')

    await click(buttonByText(m.container, kit.t('agents.reset')))
    await flush()
    assert.equal(store.getSnapshot().agents.workbuddy.endpoint, AGENT_DEFAULT_CONFIGS.workbuddy.endpoint)
    assert.equal(store.getSnapshot().activeAgentId, 'workbuddy')
    await m.unmount()
  })

  test('compact panel uses the shared store, skips live sync without live props, and hides endpoint controls', async () => {
    const m = await mount(h(Panel, {compact: true}))
    const section = query(m.container, 'section')
    assert.ok(section.className.includes('lc-agent-panel-compact'))
    assert.ok(!section.className.includes('lc-card'))
    assertElementExists(m.container, '.lc-agent-compact-label')
    assertElementCount(m.container, '.lc-agent-head-title', 0)
    assertElementCount(m.container, '.lc-agent-head .lc-agent-badge', 0)
    assertElementCount(m.container, '.lc-agent-caps', 0)
    assertElementCount(m.container, '.lc-agent-endpoint', 0)
    assert.equal(queryAll(m.container, '.lc-agent-actions button').length, 2)
    assert.equal(queryAll(m.container, 'button').length, 6)
    assertElementAttribute(m.container, 'section', 'data-agent-platform', getAgentsStore().detectedEnvironment.platform)
    await click(buttonByText(m.container, kit.t('agents.sync')))
    await flush()
    await m.unmount()
  })

  test('auto-sync skips unchanged contexts and falls back to stored values when live props are absent', async () => {
    const store = makeStore()
    store.syncAgentContext('hermes', {usedTokens: 10, contextWindow: 100, activeModel: 'm', activeSessionId: 's1', turns: 1, toolCalls: 2})
    let changes = 0
    const unsubscribe = store.subscribe(() => {
      changes += 1
    })
    const m = await mount(h(Panel, {store, sessionId: 's1', liveContextWindow: 0, liveModel: ''}))
    await flush()
    assert.equal(changes, 0, 'an unchanged context never writes')
    await m.update(h(Panel, {store, liveUsedTokens: 10}))
    await flush()
    assert.equal(changes, 0, 'missing live props fall back to the stored context')
    await m.update(h(Panel, {store, liveUsedTokens: 50}))
    await until(() => store.getSnapshot().agents.hermes.context.usedTokens === 50, 'live used tokens never synced')
    assert.ok(changes > 0)
    unsubscribe()
    await m.unmount()
  })
})
