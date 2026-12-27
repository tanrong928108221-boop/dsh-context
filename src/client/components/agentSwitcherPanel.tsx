import {createElement as h, useEffect, useState, type CSSProperties, type ReactElement} from 'react'
import {type AgentEnvironmentPlatform} from '../../shared/agentAdapter'
import {AGENT_DEFAULT_CONFIGS, AGENT_SYSTEM_ORDER, contextUsageRatioOf, type AgentCapabilities, type AgentContextSnapshot, type AgentSystemId} from '../../shared/agentsRegistry'
import {getAgentsStore, useAgentsRegistry, type AgentsStore} from '../agentsStore'
import type {ViewKit} from '../viewkit'

export interface AgentSwitcherPanelProps {
  readonly compact?: boolean
  readonly platform?: AgentEnvironmentPlatform
  readonly sessionId?: string
  readonly liveUsedTokens?: number
  readonly liveContextWindow?: number
  readonly liveModel?: string
  readonly liveTurns?: number
  readonly liveToolCalls?: number
  readonly store?: AgentsStore
}

const CAPABILITY_KEYS: readonly (keyof AgentCapabilities)[] = ['streaming', 'toolCalls', 'subagents', 'mcp', 'contextExport']

export function makeAgentSwitcherPanel(kit: ViewKit): (props: AgentSwitcherPanelProps) => ReactElement {
  const {t, fmt} = kit

  return function AgentSwitcherPanel(props: AgentSwitcherPanelProps): ReactElement {
    kit.useLocaleTick()
    const store = props.store ?? getAgentsStore()
    const registry = useAgentsRegistry(store)
    const activeId = registry.activeAgentId
    const activeConfig = AGENT_DEFAULT_CONFIGS[activeId]
    const activeRuntime = registry.agents[activeId]
    const [endpointDraft, setEndpointDraft] = useState(activeRuntime.endpoint)

    useEffect(() => {
      setEndpointDraft(activeRuntime.endpoint)
    }, [activeId, activeRuntime.endpoint])

    useEffect(() => {
      if (!activeRuntime.autoSync) return
      if (props.sessionId === undefined && props.liveUsedTokens === undefined) return
      const nextUsed = props.liveUsedTokens ?? activeRuntime.context.usedTokens
      const nextWin = props.liveContextWindow && props.liveContextWindow > 0 ? props.liveContextWindow : activeRuntime.context.contextWindow
      const nextModel = props.liveModel && props.liveModel !== '' ? props.liveModel : activeRuntime.context.activeModel
      const nextSession = props.sessionId ?? activeRuntime.context.activeSessionId
      const nextTurns = props.liveTurns ?? activeRuntime.context.turns
      const nextTools = props.liveToolCalls ?? activeRuntime.context.toolCalls
      if (
        nextUsed === activeRuntime.context.usedTokens &&
        nextWin === activeRuntime.context.contextWindow &&
        nextModel === activeRuntime.context.activeModel &&
        nextSession === activeRuntime.context.activeSessionId &&
        nextTurns === activeRuntime.context.turns &&
        nextTools === activeRuntime.context.toolCalls
      ) {
        return
      }
      store.syncAgentContext(activeId, {usedTokens: nextUsed, contextWindow: nextWin, activeModel: nextModel, activeSessionId: nextSession, turns: nextTurns, toolCalls: nextTools})
    }, [
      activeId,
      activeRuntime.autoSync,
      activeRuntime.context.activeModel,
      activeRuntime.context.activeSessionId,
      activeRuntime.context.contextWindow,
      activeRuntime.context.toolCalls,
      activeRuntime.context.turns,
      activeRuntime.context.usedTokens,
      props.liveContextWindow,
      props.liveModel,
      props.liveToolCalls,
      props.liveTurns,
      props.liveUsedTokens,
      props.sessionId,
      store,
    ])

    const ratio = contextUsageRatioOf(activeRuntime.context)
    const pct = Math.round(ratio * 100)
    const isConnected = activeRuntime.status === 'connected'
    const activePlatform = props.platform ?? store.detectedEnvironment.platform

    const livePatch = (): Partial<AgentContextSnapshot> => ({
      ...(props.liveUsedTokens !== undefined ? {usedTokens: props.liveUsedTokens} : {}),
      ...(props.liveContextWindow !== undefined && props.liveContextWindow > 0 ? {contextWindow: props.liveContextWindow} : {}),
      ...(props.liveModel ? {activeModel: props.liveModel} : {}),
      ...(props.sessionId !== undefined ? {activeSessionId: props.sessionId} : {}),
      ...(props.liveTurns !== undefined ? {turns: props.liveTurns} : {}),
      ...(props.liveToolCalls !== undefined ? {toolCalls: props.liveToolCalls} : {}),
    })

    const handleToggleConnection = (): void => {
      if (isConnected) {
        store.setStatus(activeId, 'disconnected')
        return
      }
      void store.syncWithAdapter(activeId, {sessionId: props.sessionId ?? activeRuntime.context.activeSessionId, endpoint: activeRuntime.endpoint, liveSnapshot: livePatch()})
    }

    const handleSyncNow = (): void => {
      void store.syncWithAdapter(activeId, {sessionId: props.sessionId ?? activeRuntime.context.activeSessionId, endpoint: activeRuntime.endpoint, liveSnapshot: livePatch()})
    }

    const commitEndpoint = (): void => {
      const trimmed = endpointDraft.trim()
      if (trimmed !== '' && trimmed !== activeRuntime.endpoint) store.setEndpoint(activeId, trimmed)
      else setEndpointDraft(activeRuntime.endpoint)
    }

    const rootClass = props.compact ? 'lc-agent-panel lc-agent-panel-compact' : 'lc-card lc-agent-panel'
    const accentStyle = {'--lc-agent-accent': activeConfig.accentColor} as CSSProperties

    return h(
      'section',
      {className: rootClass, style: accentStyle, 'aria-label': t('agents.switcherTitle'), 'data-agent-id': activeId, 'data-agent-platform': activePlatform},
      h(
        'div',
        {className: 'lc-agent-head'},
        h('span', {className: props.compact ? 'lc-agent-compact-label' : 'lc-agent-head-title'}, t('agents.switcherTitle')),
        !props.compact ? h('span', {className: `lc-agent-badge lc-agent-badge-${activeRuntime.status}`}, t(`agents.status.${activeRuntime.status}`)) : null,
      ),
      h(
        'div',
        {className: 'lc-agent-tabs', role: 'tablist', 'aria-label': t('agents.switcher')},
        ...AGENT_SYSTEM_ORDER.map((id: AgentSystemId) => {
          const cfg = AGENT_DEFAULT_CONFIGS[id]
          const rt = registry.agents[id]
          const selected = id === activeId
          return h(
            'button',
            {
              key: id,
              type: 'button',
              role: 'tab',
              'aria-selected': selected,
              className: `lc-agent-tab${selected ? ' lc-agent-tab-active' : ''}`,
              style: {'--lc-agent-accent': cfg.accentColor} as CSSProperties,
              onClick: () => {
                store.selectAgent(id)
              },
            },
            h('span', {className: `lc-agent-dot lc-agent-dot-${rt.status}`, 'aria-hidden': 'true'}),
            h('span', {className: 'lc-agent-tab-name'}, cfg.label),
            h('span', {className: 'lc-agent-tab-code'}, cfg.shortCode),
          )
        }),
      ),
      h(
        'div',
        {className: 'lc-agent-body', role: 'tabpanel'},
        h(
          'div',
          {className: 'lc-agent-meta'},
          h(
            'div',
            {className: 'lc-agent-identity'},
            h('span', {className: 'lc-agent-native'}, activeConfig.nativeLabel),
            h('span', {className: `lc-agent-badge lc-agent-badge-${activeRuntime.status}`}, t(`agents.status.${activeRuntime.status}`)),
            h('span', {className: 'lc-agent-transport'}, activeConfig.transport),
          ),
          h(
            'div',
            {className: 'lc-agent-actions'},
            h('button', {type: 'button', className: 'lc-agent-btn lc-agent-btn-primary', onClick: handleToggleConnection}, isConnected ? t('agents.disconnect') : t('agents.connect')),
            h('button', {type: 'button', className: 'lc-agent-btn', onClick: handleSyncNow}, t('agents.sync')),
            !props.compact
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'lc-agent-btn',
                    onClick: () => {
                      store.resetAgent(activeId)
                    },
                  },
                  t('agents.reset'),
                )
              : null,
          ),
        ),
        h(
          'div',
          {className: 'lc-agent-ctx-bar'},
          h(
            'div',
            {className: 'lc-agent-ctx-row'},
            h('span', null, h('b', null, fmt(activeRuntime.context.usedTokens)), ` / ${fmt(activeRuntime.context.contextWindow)} tokens (${pct}%)`),
            h('span', {className: 'lc-agent-ctx-sub'}, activeRuntime.context.activeModel),
          ),
          h('div', {className: 'lc-agent-track'}, h('div', {className: 'lc-agent-fill', style: {width: `${pct}%`}})),
        ),
        h(
          'div',
          {className: 'lc-agent-stats'},
          h('span', {className: 'lc-agent-stat'}, t('agents.turns'), h('b', null, fmt(activeRuntime.context.turns))),
          h('span', {className: 'lc-agent-stat'}, t('agents.toolCalls'), h('b', null, fmt(activeRuntime.context.toolCalls))),
          h('span', {className: 'lc-agent-stat'}, t('agents.session'), h('b', null, activeRuntime.context.activeSessionId ?? '—')),
        ),
        !props.compact
          ? h('div', {className: 'lc-agent-caps'}, ...CAPABILITY_KEYS.filter(key => activeConfig.capabilities[key]).map(key => h('span', {key, className: 'lc-agent-cap'}, t(`agents.cap.${key}`))))
          : null,
        !props.compact
          ? h(
              'div',
              {className: 'lc-agent-endpoint'},
              h('span', null, t('agents.endpoint')),
              h('input', {
                type: 'text',
                value: endpointDraft,
                'aria-label': t('agents.endpoint'),
                onChange: event => {
                  setEndpointDraft(event.target.value)
                },
                onBlur: commitEndpoint,
                onKeyDown: event => {
                  if (event.key === 'Enter') commitEndpoint()
                },
              }),
              h(
                'label',
                {className: 'lc-agent-autosync'},
                h('input', {
                  type: 'checkbox',
                  checked: activeRuntime.autoSync,
                  onChange: () => {
                    store.toggleAutoSync(activeId)
                  },
                }),
                t('agents.autoSync'),
              ),
            )
          : null,
      ),
    )
  }
}
