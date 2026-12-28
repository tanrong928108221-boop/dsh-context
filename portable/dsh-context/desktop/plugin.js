import {host, useValue, useQuery, useQueryClient, Button, ROUTES_AREA, SIDEBAR_NAV_AREA, PALETTE_AREA} from '@hermes/plugin-sdk'
import {jsx, jsxs} from 'react/jsx-runtime'

const ID = 'dsh-context'
const ROUTE = '/dsh-context'
const TASK_FILE = 'task-progress.json'
const AGENT_FILE = 'agents.json'

const CARD = {border: '1px solid var(--ui-stroke-secondary, #30363d)', borderRadius: '10px', padding: '14px 16px', marginBottom: '12px', background: 'var(--ui-surface-secondary, transparent)'}
const MUTED = {color: 'var(--ui-text-secondary, #8b949e)', fontSize: '12px'}
const ROW = {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '6px 0'}

async function readGrantFile(ctx, folder, name) {
  if (!folder) return null
  try {
    const result = await ctx.files.readText(folder.id, name)
    if (!result || result.ok === false || typeof result.text !== 'string') return null
    return JSON.parse(result.text)
  } catch {
    return null
  }
}

function percent(value) {
  return typeof value === 'number' ? `${Math.round(value)}%` : 'UNKNOWN'
}

function statusColor(status) {
  if (status === 'VERIFIED') return '#3fb950'
  if (status === 'TESTED') return '#58a6ff'
  if (status === 'IMPLEMENTED') return '#d29922'
  if (status === 'BLOCKED' || status === 'FAILED') return '#f85149'
  return '#8b949e'
}

function ProgressBar({value}) {
  const pct = typeof value === 'number' ? Math.max(0, Math.min(100, value)) : 0
  return jsx('div', {
    style: {height: '8px', borderRadius: '999px', background: 'var(--ui-stroke-secondary, #30363d)', overflow: 'hidden', marginTop: '8px'},
    children: jsx('div', {style: {width: `${pct}%`, height: '100%', background: 'var(--ui-accent, #58a6ff)'}}),
  })
}

function TaskRow({task}) {
  return jsxs('div', {
    style: ROW,
    children: [
      jsxs('div', {
        style: {display: 'flex', flexDirection: 'column', minWidth: 0},
        children: [jsx('div', {style: {fontSize: '13px', fontWeight: 500}, children: task.title}), jsx('div', {style: MUTED, children: `${task.ownerRole ?? '-'} · ${task.estimatedMinutes ?? 0}m`})],
      }),
      jsx('span', {style: {color: statusColor(task.status), fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap'}, children: task.status}),
    ],
  })
}

function AgentRow({agent}) {
  const context = agent.context ?? {}
  const used = context.usedTokens ?? 0
  const window = context.contextWindow ?? 0
  return jsxs('div', {
    style: ROW,
    children: [
      jsxs('div', {
        style: {display: 'flex', flexDirection: 'column', minWidth: 0},
        children: [
          jsx('div', {style: {fontSize: '13px', fontWeight: 500}, children: agent.label ?? agent.id}),
          jsx('div', {style: MUTED, children: `${agent.status ?? 'unknown'} · ${used}/${window} tokens`}),
        ],
      }),
      jsx('span', {style: {color: agent.status === 'connected' ? '#3fb950' : '#8b949e', fontSize: '12px'}, children: agent.status ?? '-'}),
    ],
  })
}

function InsightPage({ctx}) {
  const queryClient = useQueryClient()
  const profile = useValue(host.state.profile)
  const gateway = useValue(host.state.gateway)
  const [busy, setBusy] = useState(false)

  const data = useQuery({
    queryKey: [ID, 'snapshot', profile, gateway],
    enabled: gateway === 'open',
    refetchInterval: 5000,
    queryFn: async () => {
      const folders = await ctx.files.folders()
      const folder = folders?.[0] ?? null
      const [tasks, agents] = await Promise.all([readGrantFile(ctx, folder, TASK_FILE), readGrantFile(ctx, folder, AGENT_FILE)])
      return {folder, tasks, agents}
    },
  })

  if (gateway !== 'open') {
    return jsx('div', {style: {padding: '24px'}, children: jsx('div', {style: CARD, children: 'Connect the Hermes backend to view context insights.'})})
  }

  const {folder, tasks, agents} = data.data ?? {}
  const grant = async () => {
    setBusy(true)
    try {
      await ctx.files.requestFolder()
      await queryClient.invalidateQueries({queryKey: [ID, 'snapshot']})
    } finally {
      setBusy(false)
    }
  }

  if (!folder) {
    return jsxs('div', {
      style: {padding: '24px', maxWidth: '720px'},
      children: [
        jsx('h2', {style: {marginTop: 0}, children: '上下文洞察 · Context Insight'}),
        jsx('div', {
          style: CARD,
          children: jsxs('div', {
            style: {display: 'flex', flexDirection: 'column', gap: '10px'},
            children: [
              jsx('div', {children: 'Select the data folder used by the local MCP server to display task progress and agent context.'}),
              jsx('div', {style: MUTED, children: 'Default: %LOCALAPPDATA%\\hermes\\plugin-data\\agent-plugin-dsh-context-*\\data'}),
              jsx('div', {children: jsx(Button, {disabled: busy, onClick: grant, children: busy ? 'Waiting...' : 'Choose data folder'})}),
            ],
          }),
        }),
      ],
    })
  }

  const snapshot = tasks?.snapshot ?? tasks
  const projects = snapshot?.projects ?? []
  const active = projects.find(p => p.id === snapshot?.activeProjectId) ?? projects[0]
  const counts = active?.counts ?? {}
  const tasksList = active?.tasks ?? []
  const pending = tasksList.filter(t => t.status === 'PENDING' || t.status === 'BLOCKED' || t.status === 'IN_PROGRESS')
  const agentRows = Object.values(agents?.agents ?? {})

  return jsxs('div', {
    style: {padding: '24px', maxWidth: '760px'},
    children: [
      jsxs('div', {
        style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px'},
        children: [jsx('h2', {style: {margin: 0}, children: '上下文洞察 · Context Insight'}), jsx(Button, {variant: 'ghost', onClick: () => data.refetch(), children: 'Refresh'})],
      }),
      jsx('div', {
        style: CARD,
        children: jsxs('div', {
          children: [
            jsxs('div', {
              style: ROW,
              children: [jsx('strong', {children: active?.name ?? 'No project'}), jsx('span', {style: {fontSize: '20px', fontWeight: 700}, children: percent(active?.objectivePercent)})],
            }),
            jsx(ProgressBar, {value: active?.objectivePercent}),
            jsx('div', {style: MUTED, children: `Verified ${percent(active?.verifiedPercent)} · ${counts.total ?? 0} tasks`}),
            jsx('div', {
              style: {display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px', fontSize: '12px'},
              children: Object.entries(counts)
                .filter(([, v]) => v > 0)
                .map(([k, v]) => jsx('span', {key: k, style: {color: statusColor(k)}, children: `${k}: ${v}`})),
            }),
          ],
        }),
      }),
      jsx('div', {
        style: CARD,
        children: jsxs('div', {
          children: [
            jsx('div', {style: {fontWeight: 600, marginBottom: '8px'}, children: `Missing / Next (${pending.length})`}),
            pending.length ? pending.map(task => jsx(TaskRow, {key: task.id, task})) : jsx('div', {style: MUTED, children: 'Nothing pending.'}),
          ],
        }),
      }),
      jsx('div', {
        style: CARD,
        children: jsxs('div', {children: [jsx('div', {style: {fontWeight: 600, marginBottom: '8px'}, children: 'All tasks'}), tasksList.map(task => jsx(TaskRow, {key: task.id, task}))]}),
      }),
      jsx('div', {
        style: CARD,
        children: jsxs('div', {children: [jsx('div', {style: {fontWeight: 600, marginBottom: '8px'}, children: 'Agents'}), agentRows.map(agent => jsx(AgentRow, {key: agent.id, agent}))]}),
      }),
    ],
  })
}

export default {
  id: ID,
  name: 'Context Insight',
  register(ctx) {
    ctx.register({id: 'page', area: ROUTES_AREA, data: {path: ROUTE}, render: () => jsx(InsightPage, {ctx})})
    ctx.register({id: 'nav', area: SIDEBAR_NAV_AREA, data: {path: ROUTE, label: '上下文洞察', codicon: 'telescope'}})
    ctx.register({id: 'open', area: PALETTE_AREA, data: {id: `${ID}.open`, label: 'Open Context Insight', run: () => host.navigate(ROUTE)}})
  },
}
