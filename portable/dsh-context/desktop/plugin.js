import {host, useQueryClient, Button, ROUTES_AREA, SIDEBAR_NAV_AREA, PALETTE_AREA} from '@hermes/plugin-sdk'
import {useCallback, useEffect, useMemo, useState} from 'react'
import {jsx, jsxs} from 'react/jsx-runtime'

const ID = 'dsh-context'
const ROUTE = '/dsh-context'
const TASK_FILE = 'task-progress.json'
const AGENT_FILE = 'agents.json'
const PAGE_SIZE = 8
const TASK_AIS = ['Hermes', 'WorkBuddy', 'Codex', 'Antigravity', 'Claude']
const STATUS_WEIGHTS = {PENDING: 0, BLOCKED: 0.1, IN_PROGRESS: 0.25, IMPLEMENTED: 0.6, TESTED: 0.85, VERIFIED: 1}
const STATUS_COLORS = {VERIFIED: '#3fb950', TESTED: '#58a6ff', IMPLEMENTED: '#f0a020', IN_PROGRESS: '#a371f7', BLOCKED: '#f85149', PENDING: '#484f58'}
const SEGMENT_ORDER = ['VERIFIED', 'TESTED', 'IMPLEMENTED', 'IN_PROGRESS', 'BLOCKED', 'PENDING']
const NEXT_ACTION = {PENDING: 'implement', BLOCKED: 'unblock', IN_PROGRESS: 'implement', IMPLEMENTED: 'test', TESTED: 'verify'}
const COMMAND_TOOLS = ['terminal', 'execute_code', 'browser_exec', 'bash', 'powershell', 'write-Output', 'mkdir', 'cat', 'ped', 'New-Item']
const COLORS = ['#f0a020', '#58a6ff', '#3fb950', '#a371f7', '#f778ba', '#39c5cf', '#d29922', '#f85149']
const NODE_W = 216
const NODE_H = 96
const COL_GAP = 268
const ROW_GAP = 126
const PAD_X = 22
const PAD_Y = 40
const CARD = {border: '1px solid #1f2937', borderRadius: '8px', padding: '12px 14px', background: '#0f141f'}
const MUTED = {color: '#7d8590', fontSize: '11px'}
const TITLE = {fontSize: '13px', fontWeight: 600, color: '#c9d1d9'}
const ROW = {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '6px 0'}
const INPUT = {background: '#0b1019', color: '#c9d1d9', border: '1px solid #263041', borderRadius: '4px', padding: '4px 8px', fontSize: '11px', outline: 'none'}

const uid = prefix => `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`
const statusColor = status => STATUS_COLORS[status] ?? '#8b949e'

async function readJson(ctx, folder, name) {
  try {
    const result = await ctx.files.readText(folder, name)
    if (!result || result.ok === false || typeof result.text !== 'string') return {data: null, error: (result && (result.error || result.message)) || 'read failed'}
    try {
      return {data: JSON.parse(result.text), error: null}
    } catch {
      return {data: null, error: 'invalid json'}
    }
  } catch (e) {
    return {data: null, error: (e && e.message) || 'exception'}
  }
}

async function writeJson(ctx, folder, name, payload) {
  if (!folder) return false
  try {
    const writer = ctx?.files?.writeText ?? ctx?.files?.writeFile ?? ctx?.files?.putFile
    if (typeof writer === 'function') {
      await writer.call(ctx.files, folder, name, JSON.stringify(payload, null, 2))
      return true
    }
  } catch {}
  return false
}

async function loadSnapshot(ctx) {
  const folders = await ctx.files.folders()
  const candidates = [{id: 'data', label: 'plugin data folder'}, ...(folders ?? []).map(f => ({id: f.id, label: f.path ?? f.name ?? f.id}))]
  let lastError = null
  for (const candidate of candidates) {
    const tasks = await readJson(ctx, candidate.id, TASK_FILE)
    if (tasks.data) {
      const agents = await readJson(ctx, candidate.id, AGENT_FILE)
      return {source: candidate.label, folderId: candidate.id, tasks, agents}
    }
    lastError = `${candidate.label}: ${tasks.error}`
  }
  return {source: null, folderId: folders?.[0]?.id ?? null, tasks: {data: null, error: lastError}, agents: {data: null, error: null}}
}

async function loadUsage() {
  const api = globalThis.hermesDesktop?.api
  if (typeof api !== 'function') return {data: null, error: 'hermesDesktop.api unavailable'}
  try {
    const data = await api({path: '/api/analytics/usage?days=30', timeoutMs: 15000})
    return {data: data ?? null, error: data ? null : 'empty response'}
  } catch (e) {
    return {data: null, error: (e && e.message) || 'usage request failed'}
  }
}

function compactNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`
  return `${Math.round(value)}`
}

function dayTokens(row) {
  return (row?.input_tokens ?? 0) + (row?.output_tokens ?? 0) + (row?.cache_read_tokens ?? 0) + (row?.reasoning_tokens ?? 0)
}

function usageTotals(usage) {
  const totals = usage?.totals ?? {}
  const input = totals.total_input ?? 0
  const output = totals.total_output ?? 0
  const cacheRead = totals.total_cache_read ?? 0
  const reasoning = totals.total_reasoning ?? 0
  const skills = usage?.skills?.summary ?? {}
  const tools = usage?.tools ?? []
  return {
    input, output, cacheRead, reasoning,
    tokens: input + output + cacheRead + reasoning,
    cacheHit: input + cacheRead > 0 ? (cacheRead / (input + cacheRead)) * 100 : null,
    actualCost: totals.total_actual_cost ?? 0,
    estimatedCost: totals.total_estimated_cost ?? 0,
    sessions: totals.total_sessions,
    apiCalls: totals.total_api_calls ?? 0,
    skillLoads: skills.total_skill_loads ?? 0,
    distinctSkills: skills.distinct_skills_used ?? 0,
    toolCalls: tools.reduce((sum, item) => sum + (item.count ?? 0), 0),
    daily: usage?.daily ?? [],
  }
}

function usageTiles(u) {
  return [
    {label: '全部会话', value: typeof u.sessions === 'number' ? `${u.sessions}` : '—', sub: '近 30 天'},
    {label: 'Token 消耗', value: compactNumber(u.tokens), sub: `轮次 ${u.apiCalls}`},
    {label: '预估费用', value: u.actualCost > 0 ? `$${u.actualCost.toFixed(2)}` : '¥0.0', sub: `估算 $${u.estimatedCost.toFixed(2)}`},
    {label: '缓存命中', value: u.cacheHit === null ? '—' : `${u.cacheHit.toFixed(2)}%`, sub: `含 ${u.sessions ?? 0} 个会话`},
    {label: '工具调用', value: `${u.toolCalls}`, sub: '全部工具调用'},
    {label: '模型调用', value: `${u.apiCalls}`, sub: 'API 请求次数'},
  ]
}

function tokenLegend(u) {
  const items = [
    {label: '输入', value: u.input, color: COLORS[0]},
    {label: '输出', value: u.output, color: COLORS[1]},
    {label: '缓存读取', value: u.cacheRead, color: COLORS[2]},
    {label: '推理', value: u.reasoning, color: COLORS[3]},
  ]
  const total = Math.max(1, items.reduce((sum, item) => sum + item.value, 0))
  return items.map(item => ({...item, percent: (item.value / total) * 100}))
}

function computeMetrics(tasks) {
  const counts = {total: tasks.length, PENDING: 0, IN_PROGRESS: 0, IMPLEMENTED: 0, TESTED: 0, VERIFIED: 0, BLOCKED: 0}
  const earnedByStatus = {PENDING: 0, IN_PROGRESS: 0, IMPLEMENTED: 0, TESTED: 0, VERIFIED: 0, BLOCKED: 0}
  let totalWeight = 0
  let earnedWeight = 0
  let remainingWeight = 0
  const gaps = []
  for (const task of tasks) {
    const status = STATUS_WEIGHTS[task.status] === undefined ? 'BLOCKED' : task.status
    counts[status] += 1
    const weight = task.estimatedMinutes > 0 ? task.estimatedMinutes : 1
    const earned = weight * STATUS_WEIGHTS[status]
    totalWeight += weight
    earnedWeight += earned
    earnedByStatus[status] += earned
    remainingWeight += weight - earned
    gaps.push({task, status, gap: weight - earned})
  }
  const ratio = totalWeight > 0 ? 100 / totalWeight : 0
  const objectivePercent = Math.round(earnedWeight * ratio)
  return {
    counts,
    segments: SEGMENT_ORDER.map(status => ({status, percent: earnedByStatus[status] * ratio, color: statusColor(status)})).filter(seg => seg.percent > 0),
    gaps: gaps.filter(g => g.gap > 0).map(g => ({...g, gapPercent: g.gap * ratio})).sort((a, b) => b.gap - a.gap),
    objectivePercent,
    remainingPercent: 100 - objectivePercent,
    remainingMinutes: Math.round(remainingWeight),
    totalWeight,
  }
}

function computeStages(stages, tasks) {
  return [...(stages ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(stage => {
    const list = tasks.filter(task => task.stageId === stage.id)
    let total = 0
    let earned = 0
    let verified = 0
    let remaining = 0
    for (const task of list) {
      const status = STATUS_WEIGHTS[task.status] === undefined ? 'BLOCKED' : task.status
      const weight = task.estimatedMinutes > 0 ? task.estimatedMinutes : 1
      total += weight
      earned += weight * STATUS_WEIGHTS[status]
      if (status === 'VERIFIED') verified += weight
      remaining += weight * (1 - STATUS_WEIGHTS[status])
    }
    const ratio = total > 0 ? 100 / total : 0
    return {
      stage, tasks: list, total,
      objectivePercent: Math.round(earned * ratio),
      verifiedPercent: Math.round(verified * ratio),
      remainingMinutes: Math.round(remaining),
      counts: {total: list.length, VERIFIED: list.filter(task => task.status === 'VERIFIED').length},
    }
  })
}

function computeEta(tasks) {
  let remaining = 0
  let earnedForVelocity = 0
  let actualForVelocity = 0
  let progressed = 0
  for (const task of tasks) {
    const status = STATUS_WEIGHTS[task.status] === undefined ? 'BLOCKED' : task.status
    const weight = STATUS_WEIGHTS[status]
    const span = task.estimatedMinutes > 0 ? task.estimatedMinutes : 1
    remaining += span * (1 - weight)
    if (task.estimatedMinutes > 0 && task.actualMinutes > 0 && weight > 0) {
      earnedForVelocity += span * weight
      actualForVelocity += task.actualMinutes
      progressed += 1
    }
  }
  const raw = earnedForVelocity > 0 ? actualForVelocity / earnedForVelocity : 1
  const velocityRatio = Math.round(Math.min(2.5, Math.max(0.5, raw)) * 100) / 100
  const confidence = progressed >= 3 && tasks.length > 0 && progressed / tasks.length >= 0.5 ? 'high' : progressed >= 1 ? 'medium' : 'low'
  return {predictedMinutes: Math.round(remaining * velocityRatio), velocityRatio, confidence}
}

function computeNextActions(tasks) {
  const actions = []
  for (const task of tasks) {
    const status = STATUS_WEIGHTS[task.status] === undefined ? 'BLOCKED' : task.status
    const action = NEXT_ACTION[status]
    if (action !== undefined) actions.push({task, status, action, priority: status === 'IMPLEMENTED' || status === 'TESTED' || status === 'BLOCKED' ? 'high' : 'medium'})
  }
  actions.sort((a, b) => (a.priority === 'high' ? 0 : 1) - (b.priority === 'high' ? 0 : 1))
  if (actions.length === 0 && tasks.length > 0) actions.push({action: 'complete', priority: 'low', title: 'All tasks verified'})
  return actions
}

function dailyBars(daily) {
  return [...(daily ?? [])].sort((a, b) => String(a.day).localeCompare(String(b.day))).slice(-7).map(row => ({label: String(row.day).slice(5), value: dayTokens(row), sessions: row.sessions ?? 0}))
}

function usageHeatmapDays(u) {
  const byDay = new Map((u.daily ?? []).map(row => [String(row.day), row.sessions ?? 0]))
  const end = new Date()
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate())
  start.setDate(start.getDate() - ((end.getDay() + 6) % 7) - 15 * 7)
  const days = []
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const key = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    days.push({key, value: byDay.get(key) ?? 0, date: new Date(d)})
  }
  return days
}

function toolRanks(tools, predicate) {
  return [...(tools ?? [])].filter(item => (predicate ? predicate(item.tool) : true)).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 8).map((item, index) => ({label: item.tool, value: item.count ?? 0, color: COLORS[index % COLORS.length]}))
}

function Donut({segments, size = 64, thickness = 9, label, sub}) {
  const radius = (size - thickness) / 2
  const circumference = 2 * Math.PI * radius
  let offset = 0
  return jsxs('div', {style: {position: 'relative', width: size, height: size, flexShrink: 0}, children: [
    jsxs('svg', {width: size, height: size, style: {transform: 'rotate(-90deg)'}, children: [
      jsx('circle', {cx: size / 2, cy: size / 2, r: radius, fill: 'none', stroke: '#1f2937', strokeWidth: thickness}),
      ...segments.filter(seg => seg.percent > 0).map(seg => {
        const length = (circumference * seg.percent) / 100
        const node = jsx('circle', {cx: size / 2, cy: size / 2, r: radius, fill: 'none', stroke: seg.color, strokeWidth: thickness, strokeDasharray: `${length} ${circumference - length}`, strokeDashoffset: -offset})
        offset += length
        return node
      }),
    ]}),
    jsxs('div', {style: {position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1.25}, children: [
      jsx('div', {style: {fontSize: size > 100 ? '18px' : '12px', fontWeight: 700, color: '#e6edf3'}, children: label}),
      sub ? jsx('div', {style: MUTED, children: sub}) : null,
    ]}),
  ]})
}

function Legend({items}) {
  return jsxs('div', {style: {display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px 14px', flex: 1, minWidth: 0}, children: items.map(item =>
    jsxs('div', {key: item.label, style: {display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', minWidth: 0}, children: [
      jsx('span', {style: {width: '8px', height: '8px', borderRadius: '2px', background: item.color, flexShrink: 0}}),
      jsx('span', {style: {flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#c9d1d9'}, children: item.label}),
      jsx('span', {style: {color: '#e6edf3', fontWeight: 600, whiteSpace: 'nowrap'}, children: `${Math.round(item.percent)}%`}),
      jsx('span', {style: {...MUTED, whiteSpace: 'nowrap'}, children: item.value ?? ''}),
    ]}),
  )})
}

function KpiTile({label, value, sub}) {
  return jsxs('div', {style: {...CARD, padding: '12px 10px', textAlign: 'center'}, children: [
    jsx('div', {style: {...MUTED, textAlign: 'left', marginBottom: '6px'}, children: label}),
    jsx('div', {style: {fontSize: '22px', fontWeight: 700, color: '#e6edf3', marginBottom: '4px'}, children: value}),
    jsx('div', {style: MUTED, children: sub}),
  ]})
}

function UsageBars({items}) {
  const max = Math.max(1, ...items.map(item => item.value))
  return jsxs('div', {style: {display: 'flex', alignItems: 'stretch', gap: '8px', height: '118px', marginTop: '8px'}, children: [
    jsxs('div', {style: {display: 'flex', flexDirection: 'column', justifyContent: 'space-between', paddingBottom: '18px', fontSize: '10px', color: '#7d8590', textAlign: 'right', minWidth: '38px'}, children: [compactNumber(max), compactNumber(max / 2), '0']}),
    jsxs('div', {style: {flex: 1, display: 'flex', alignItems: 'flex-end', gap: '6px', borderBottom: '1px solid #1f2937', paddingBottom: '18px', position: 'relative'}, children: [
      ...items.map(item =>
        jsxs('div', {style: {flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%'}, children: [
          jsx('div', {title: `${item.label}: ${compactNumber(item.value)} tokens · ${item.sessions} sessions`, style: {width: '58%', height: `${Math.max(2, (item.value / max) * 86)}px`, borderRadius: '3px 3px 0 0', background: '#58a6ff', opacity: item.value > 0 ? 0.95 : 0.15}}),
        ]}, item.label),
      ),
      jsxs('div', {style: {position: 'absolute', left: 0, right: 0, bottom: '-16px', display: 'flex', gap: '6px'}, children: items.map(item => jsx('div', {key: item.label, style: {flex: 1, textAlign: 'center', fontSize: '10px', color: '#7d8590'}, children: item.label}))}),
    ]}),
  ]})
}

const HEAT_CELL = 13
const HEAT_GAP = 4
const WEEKDAY_LABELS = ['星期一', '', '星期三', '', '星期五', '', '']

function Heatmap({days}) {
  const max = Math.max(1, ...days.map(day => day.value))
  const weeks = []
  for (let index = 0; index < days.length; index += 7) weeks.push(days.slice(index, index + 7))
  const monthLabels = weeks.map((week, index) => {
    const first = week[0]
    const prev = index > 0 ? weeks[index - 1][0] : null
    return first && (!prev || prev.date.getMonth() !== first.date.getMonth()) ? `${first.date.getMonth() + 1}月` : ''
  })
  const cellColor = value => (value > 0 ? `rgba(88,166,255,${0.4 + (0.6 * value) / max})` : '#243247')
  const labelWidth = 44
  const gridWidth = weeks.length * (HEAT_CELL + HEAT_GAP)
  return jsxs('div', {style: {display: 'flex', flexDirection: 'column'}, children: [
    jsxs('div', {style: {display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px'}, children: [
      jsx('div', {style: TITLE, children: '活跃度'}),
      jsx('span', {style: MUTED, children: '按日期筛选'}),
      jsx('span', {style: {...MUTED, marginLeft: 'auto', padding: '2px 8px', border: '1px solid #263041', borderRadius: '999px'}, children: '会话'}),
      jsx('span', {style: {...MUTED, padding: '2px 8px', border: '1px solid #2f81f7', borderRadius: '999px', color: '#58a6ff'}, children: 'Token 消耗'}),
    ]}),
    jsxs('div', {style: {display: 'flex', gap: `${HEAT_GAP}px`, overflowX: 'auto', paddingBottom: '2px'}, children: [
      jsx('div', {style: {width: labelWidth, flexShrink: 0}, children: WEEKDAY_LABELS.map((label, row) =>
        jsx('div', {key: row, style: {height: HEAT_CELL, marginBottom: HEAT_GAP, fontSize: '9px', color: '#6e7681', lineHeight: `${HEAT_CELL}px`}, children: label}),
      )}),
      jsxs('div', {style: {position: 'relative'}, children: [
        jsxs('div', {style: {display: 'flex', gap: `${HEAT_GAP}px`, marginBottom: '4px', height: '14px'}, children: weeks.map((week, index) =>
          jsx('div', {key: index, style: {width: HEAT_CELL, fontSize: '9px', color: '#6e7681', whiteSpace: 'nowrap'}, children: monthLabels[index]}),
        )}),
        jsxs('div', {style: {display: 'flex', flexDirection: 'column', gap: `${HEAT_GAP}px`}, children: [0, 1, 2, 3, 4, 5, 6].map(row =>
          jsxs('div', {style: {display: 'flex', gap: `${HEAT_GAP}px`}, children: weeks.map((week, col) => {
            const day = week[row]
            if (!day) return jsx('div', {key: col, style: {width: HEAT_CELL, height: HEAT_CELL}})
            return jsx('div', {key: day.key, title: `${day.key}: ${day.value}`, style: {width: HEAT_CELL, height: HEAT_CELL, borderRadius: '3px', background: cellColor(day.value)}})
          })}, row),
        )}),
      ]}),
    ]}),
    jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '3px', marginTop: '8px', width: labelWidth + gridWidth}, children: [
      jsx('span', {style: MUTED, children: '少'}),
      ...[0.15, 0.35, 0.55, 0.75, 0.95].map(alpha => jsx('span', {key: alpha, style: {width: '9px', height: '9px', borderRadius: '2px', background: `rgba(88,166,255,${alpha})`}})),
      jsx('span', {style: MUTED, children: '多'}),
    ]}),
  ]})
}

function RankBars({items}) {
  const max = Math.max(1, ...items.map(item => item.value))
  return jsxs('div', {style: {display: 'flex', flexDirection: 'column', gap: '8px'}, children: items.map(item =>
    jsxs('div', {key: item.label, children: [
      jsxs('div', {style: {...ROW, padding: '0 0 3px', fontSize: '11px'}, children: [
        jsx('span', {style: {color: '#c9d1d9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}, children: item.label}),
        jsx('span', {style: MUTED, children: `×${item.value}`}),
      ]}),
      jsx('div', {style: {height: '3px', borderRadius: '999px', background: '#1f2937', overflow: 'hidden'}, children: jsx('div', {style: {width: `${(item.value / max) * 100}%`, height: '100%', background: item.color}})}),
    ]}),
  )})
}

function ProgressBar({segments, value}) {
  const pct = typeof value === 'number' ? Math.max(0, Math.min(100, value)) : 0
  return jsx('div', {role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, style: {height: '8px', borderRadius: '999px', background: '#263041', overflow: 'hidden', marginTop: '8px', display: 'flex'}, children: segments.map(seg =>
    jsx('div', {key: seg.status, title: `${seg.status} ${Math.round(seg.percent)}%`, style: {width: `${Math.min(100, seg.percent)}%`, height: '100%', background: seg.color}}),
  )})
}

function Ring({value, color, size = 46, thickness = 5}) {
  const radius = (size - thickness) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, value))
  const length = (circumference * clamped) / 100
  return jsxs('div', {style: {position: 'relative', width: size, height: size, flexShrink: 0}, children: [
    jsxs('svg', {width: size, height: size, style: {transform: 'rotate(-90deg)', display: 'block'}, children: [
      jsx('circle', {cx: size / 2, cy: size / 2, r: radius, fill: 'none', stroke: '#1f2937', strokeWidth: thickness}),
      jsx('circle', {cx: size / 2, cy: size / 2, r: radius, fill: 'none', stroke: color, strokeWidth: thickness, strokeDasharray: `${length} ${circumference}`}),
    ]}),
    jsx('div', {style: {position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size > 40 ? '11px' : '10px', fontWeight: 600, color: '#e6edf3'}, children: `${Math.round(clamped)}%`}),
  ]})
}

function SegBar({segments, height = 6}) {
  return jsx('div', {style: {height, borderRadius: '3px', background: '#222b3a', overflow: 'hidden', display: 'flex', marginTop: '6px'}, children: segments.map(seg =>
    jsx('div', {key: seg.status, title: `${seg.status} ${Math.round(seg.percent)}%`, style: {width: `${Math.min(100, seg.percent)}%`, height: '100%', background: seg.color}}),
  )})
}

function dueWords(dueDate) {
  if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return ''
  const target = new Date(`${dueDate}T00:00:00`).getTime()
  if (!Number.isFinite(target)) return ''
  const today = new Date()
  const diff = Math.round((target - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000)
  if (diff < 0) return `逾期 ${-diff} 天`
  if (diff === 0) return '今天到期'
  return `剩 ${diff} 天`
}

function dayWords(timestamp) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return ''
  const diff = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000))
  return diff === 0 ? '今天' : `${diff} 天前`
}

function taskLayout(tasks) {
  const levels = new Map()
  const visiting = new Set()
  const level = id => {
    if (levels.has(id)) return levels.get(id)
    if (visiting.has(id)) return 0
    visiting.add(id)
    const task = tasks.find(item => item.id === id)
    const deps = task?.dependencies ?? []
    const value = deps.length ? Math.max(...deps.map(level)) + 1 : 0
    visiting.delete(id)
    levels.set(id, value)
    return value
  }
  for (const task of tasks) level(task.id)
  const columns = new Map()
  for (const task of tasks) {
    const key = levels.get(task.id) ?? 0
    if (!columns.has(key)) columns.set(key, [])
    columns.get(key).push(task)
  }
  const positions = new Map()
  let width = 0
  let rows = 0
  for (const [key, group] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
    group.forEach((task, index) => positions.set(task.id, {x: PAD_X + key * COL_GAP, y: PAD_Y + index * ROW_GAP}))
    width = Math.max(width, PAD_X + (key + 1) * COL_GAP - 44)
    rows = Math.max(rows, group.length)
  }
  return {positions, columns, width: Math.max(width, 520), height: Math.max(220, PAD_Y + rows * ROW_GAP + 12)}
}

function edgePath(a, b) {
  const x1 = a.x + NODE_W
  const y1 = a.y + NODE_H / 2
  const x2 = b.x
  const y2 = b.y + NODE_H / 2
  const bend = Math.max(36, (x2 - x1) * 0.5)
  return `M ${x1} ${y1} C ${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`
}

function GraphBoard({tasks, stages, selectedId, onSelect, onOwner}) {
  const layout = useMemo(() => taskLayout(tasks), [tasks])
  const stageNames = useMemo(() => new Map((stages ?? []).map(item => [item.id, item.name])), [stages])
  const byId = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks])
  const edgeColor = dep => (STATUS_WEIGHTS[byId.get(dep)?.status] === 1 ? '#3fb950' : '#394454')
  return jsxs('div', {style: {position: 'relative', overflowX: 'auto', border: '1px solid #1f2937', borderRadius: '6px', background: '#0d121c', minHeight: layout.height}, children: [
    jsxs('div', {style: {position: 'relative', width: layout.width, height: layout.height}, children: [
      jsxs('svg', {width: layout.width, height: layout.height, style: {position: 'absolute', inset: 0, pointerEvents: 'none'}, children: [
        jsx('defs', {children: ['3fb950', '394454'].map(color =>
          jsx('marker', {id: `arrow-${color}`, key: color, markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: 'auto', children: jsx('path', {d: 'M 0 0 L 8 4 L 0 8 z', fill: `#${color}`})}),
        )}),
        ...tasks.flatMap(task => (task.dependencies ?? []).map(dep => {
          const from = layout.positions.get(dep)
          const to = layout.positions.get(task.id)
          if (!from || !to) return null
          const color = edgeColor(dep).slice(1)
          return jsx('path', {key: `${dep}-${task.id}`, d: edgePath(from, to), fill: 'none', stroke: `#${color}`, strokeWidth: 1.6, strokeDasharray: STATUS_WEIGHTS[byId.get(dep)?.status] === 1 ? undefined : '4 4', markerEnd: `url(#arrow-${color})`})
        })),
      ]}),
      ...[...layout.columns.entries()].map(([key, group]) =>
        jsx('div', {key: `label-${key}`, style: {position: 'absolute', left: PAD_X + key * COL_GAP, top: '10px', fontSize: '11px', color: '#6e7681', whiteSpace: 'nowrap'}, children: stageNames.get(group[0]?.stageId) ?? ''}),
      ),
      ...tasks.map(task => {
        const pos = layout.positions.get(task.id)
        if (!pos) return null
        const status = STATUS_WEIGHTS[task.status] === undefined ? 'BLOCKED' : task.status
        const color = statusColor(status)
        return jsxs('div', {key: task.id, onClick: () => onSelect(task.id), style: {position: 'absolute', left: pos.x, top: pos.y, width: NODE_W, border: `1px solid ${task.id === selectedId ? '#58a6ff' : '#2a3446'}`, borderRadius: '5px', background: task.id === selectedId ? '#16202f' : '#141b28', padding: '9px 11px', boxSizing: 'border-box', cursor: 'pointer'}, children: [
          jsx('div', {style: {fontSize: '12px', fontWeight: 600, color: '#e6edf3', lineHeight: 1.35, height: '32px', overflow: 'hidden'}, children: task.title}),
          jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px'}, children: [
            jsx('button', {type: 'button', onClick: event => {event.stopPropagation(); onOwner(task.id)}, style: {background: 'none', border: 'none', padding: 0, color: '#c9d1d9', fontSize: '11px', cursor: 'pointer'}, children: `负责人：${task.owner ?? task.ownerRole ?? '未指派'}`}),
            jsx(Ring, {value: STATUS_WEIGHTS[status] * 100, color, size: 32, thickness: 4}),
          ]}),
          jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '4px', fontSize: '10px'}, children: [
            jsx('span', {style: {color}, children: status}),
            jsx('span', {style: {color: '#6e7681'}, children: dueWords(task.dueDate) || `${task.estimatedMinutes ?? 0}m`}),
          ]}),
        ]})
      }),
    ]}),
  ]})
}

function ProjectCard({project, active, onOpen}) {
  const m = computeMetrics(project.tasks)
  const lastActivity = [...project.tasks].map(task => task.updatedAt ?? 0).sort((a, b) => b - a)[0]
  return jsxs('div', {onClick: onOpen, style: {...CARD, cursor: 'pointer', borderColor: active ? '#2f81f7' : '#1f2937', background: active ? '#111a27' : '#0f141f', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0}, children: [
    jsxs('div', {style: {display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px'}, children: [
      jsx('div', {style: {fontSize: '12px', fontWeight: 600, color: '#e6edf3', lineHeight: 1.4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical'}, children: project.name}),
      jsx('div', {style: {...MUTED, textAlign: 'right', whiteSpace: 'nowrap'}, children: dayWords(lastActivity)}),
    ]}),
    jsxs('div', {style: {display: 'flex', alignItems: 'center', gap: '10px', marginTop: '2px'}, children: [
      jsx(Ring, {value: m.objectivePercent, color: m.objectivePercent === 100 ? '#3fb950' : '#58a6ff', size: 52, thickness: 5}),
      jsxs('div', {style: {display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: 1}, children: [
        jsxs('div', {style: {display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#7d8590'}, children: [jsx('span', {children: '已验证'}), jsx('span', {style: {color: '#c9d1d9', fontWeight: 600}, children: `${m.counts.VERIFIED}/${m.counts.total}`})]}),
        jsxs('div', {style: {display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#7d8590'}, children: [jsx('span', {children: '剩余'}), jsx('span', {style: {color: '#c9d1d9', fontWeight: 600}, children: `${m.remainingMinutes}m`})]}),
        jsxs('div', {style: {display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#7d8590'}, children: [jsx('span', {children: '阶段'}), jsx('span', {style: {color: '#c9d1d9', fontWeight: 600}, children: `${project.stages.length}`})]}),
      ]}),
    ]}),
    jsx(SegBar, {segments: m.segments, height: 4}),
    jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '2px'}, children: [
      jsx('span', {style: {...MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}, children: `${project.tasks.length} 个任务 · ${project.handoffs.length} 次交接`}),
      jsx('span', {style: {fontSize: '11px', color: '#58a6ff', whiteSpace: 'nowrap'}, children: '查看进度 →'}),
    ]}),
  ]})
}

function Modal({title, onClose, children}) {
  return jsx('div', {style: {position: 'fixed', inset: 0, background: 'rgba(1,4,9,0.72)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '6vh', zIndex: 40}, onMouseDown: event => {if (event.target === event.currentTarget) onClose()}, children: jsxs('div', {style: {...CARD, width: 'min(460px, 92vw)', background: '#111823'}, children: [
    jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px'}, children: [
      jsx('div', {style: TITLE, children: title}),
      jsx('button', {type: 'button', onClick: onClose, style: {background: 'none', border: 'none', color: '#7d8590', cursor: 'pointer', fontSize: '13px'}, children: '✕'}),
    ]}),
    children,
  ]})})
}

function ProjectDetail({project, metrics, stages, selectedTask, onCloseDetail, onSelectTask}) {
  const byId = new Map(project.tasks.map(task => [task.id, task]))
  return jsxs('div', {style: {display: 'flex', flexDirection: 'column'}, children: [
    jsxs('div', {style: {display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap'}, children: [
      jsxs('div', {children: [
        jsx('div', {style: {fontSize: '13px', fontWeight: 600, color: '#e6edf3'}, children: project.name}),
        jsx('div', {style: {...MUTED, marginTop: '2px'}, children: `${project.tasks.length} 个任务 · ${stages.length} 个阶段 · ${project.handoffs.length} 次交接`}),
      ]}),
      jsx('button', {type: 'button', onClick: onCloseDetail, style: {background: 'none', border: '1px solid #263041', borderRadius: '4px', color: '#7d8590', fontSize: '11px', padding: '3px 8px', cursor: 'pointer'}, children: '返回项目'}),
    ]}),
    jsxs('div', {style: {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', marginTop: '10px'}, children: [
      jsxs('div', {style: {background: '#0b1019', border: '1px solid #1f2937', borderRadius: '5px', padding: '8px 10px'}, children: [jsx('div', {style: MUTED, children: '三态加权进度'}), jsx('div', {style: {fontSize: '18px', fontWeight: 700, color: '#e6edf3'}, children: `${metrics.objectivePercent}%`})]}),
      jsxs('div', {style: {background: '#0b1019', border: '1px solid #1f2937', borderRadius: '5px', padding: '8px 10px'}, children: [jsx('div', {style: MUTED, children: '已验证'}), jsx('div', {style: {fontSize: '18px', fontWeight: 700, color: '#e6edf3'}, children: `${metrics.counts.VERIFIED}/${metrics.counts.total}`})]}),
      jsxs('div', {style: {background: '#0b1019', border: '1px solid #1f2937', borderRadius: '5px', padding: '8px 10px'}, children: [jsx('div', {style: MUTED, children: '剩余'}), jsx('div', {style: {fontSize: '18px', fontWeight: 700, color: '#e6edf3'}, children: `${metrics.remainingMinutes}m`})]}),
      jsxs('div', {style: {background: '#0b1019', border: '1px solid #1f2937', borderRadius: '5px', padding: '8px 10px'}, children: [jsx('div', {style: MUTED, children: '下一步'}), jsx('div', {style: {fontSize: '13px', fontWeight: 600, color: '#58a6ff', marginTop: '4px'}, children: metrics.gaps[0]?.task?.title ?? '已全部完成'})]}),
    ]}),
    jsx(SegBar, {segments: metrics.segments, height: 6}),
    jsx('div', {style: {display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px'}, children: stages.map(stage =>
      jsxs('div', {style: {background: '#0b1019', border: '1px solid #1f2937', borderRadius: '5px', padding: '9px 11px'}, children: [
        jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}, children: [
          jsx('div', {style: {fontSize: '12px', fontWeight: 600, color: '#c9d1d9'}, children: stage.stage.name}),
          jsx('div', {style: {fontSize: '11px', color: '#7d8590'}, children: `${stage.objectivePercent}% · 已验证 ${stage.counts.VERIFIED}/${stage.counts.total}`}),
        ]}),
        jsx('div', {style: {height: '4px', borderRadius: '3px', background: '#1f2937', marginTop: '6px', overflow: 'hidden'}, children: jsx('div', {style: {width: `${stage.objectivePercent}%`, height: '100%', background: stage.objectivePercent >= 100 ? '#3fb950' : '#58a6ff'}})}),
      ]}, stage.stage.id),
    )}),
    jsxs('div', {style: {marginTop: '12px'}, children: [
      jsx('div', {style: {...TITLE, marginBottom: '6px'}, children: '任务明细（点击查看）'}),
      jsx('div', {style: {display: 'flex', flexDirection: 'column', gap: '4px'}, children: project.tasks.map(task => {
        const status = STATUS_WEIGHTS[task.status] === undefined ? 'BLOCKED' : task.status
        return jsxs('div', {key: task.id, onClick: () => onSelectTask(task.id), style: {display: 'flex', alignItems: 'center', gap: '9px', padding: '6px 8px', background: selectedTask?.id === task.id ? '#142032' : '#0b1019', border: `1px solid ${selectedTask?.id === task.id ? '#2f81f7' : '#1f2937'}`, borderRadius: '5px', cursor: 'pointer'}, children: [
          jsx('span', {style: {width: '8px', height: '8px', borderRadius: '2px', background: statusColor(status), flexShrink: 0}}),
          jsx('span', {style: {fontSize: '12px', color: '#c9d1d9', minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}, children: task.title}),
          jsx('span', {style: {fontSize: '11px', color: '#7d8590', whiteSpace: 'nowrap'}, children: task.owner ?? task.ownerRole ?? '未指派'}),
          jsx('span', {style: {fontSize: '11px', color: statusColor(status), whiteSpace: 'nowrap', minWidth: '62px', textAlign: 'right'}, children: `${status} ${Math.round(STATUS_WEIGHTS[status] * 100)}%`}),
        ]})
      })}),
    ]}),
    selectedTask ? jsxs('div', {style: {marginTop: '12px', background: '#0b1019', border: '1px solid #263041', borderRadius: '5px', padding: '10px 12px'}, children: [
      jsxs('div', {style: {display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px'}, children: [
        jsx('div', {style: {fontSize: '12px', fontWeight: 600, color: '#e6edf3', lineHeight: 1.4}, children: selectedTask.title}),
        jsx('span', {style: {fontSize: '11px', color: statusColor(selectedTask.status), whiteSpace: 'nowrap'}, children: selectedTask.status}),
      ]}),
      jsxs('div', {style: {display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px', fontSize: '11px', color: '#7d8590'}, children: [
        jsx('span', {children: `负责人 ${selectedTask.owner ?? selectedTask.ownerRole ?? '未指派'}`}),
        jsx('span', {children: `预估 ${selectedTask.estimatedMinutes ?? 0}m`}),
        selectedTask.dueDate ? jsx('span', {children: dueWords(selectedTask.dueDate) || selectedTask.dueDate}) : null,
      ]}),
      (selectedTask.dependencies ?? []).length ? jsxs('div', {style: {marginTop: '8px', fontSize: '11px', color: '#7d8590'}, children: [
        jsx('span', {children: '依赖：'}),
        ...selectedTask.dependencies.map(dep => jsx('span', {key: dep, style: {color: '#c9d1d9', marginRight: '8px'}, children: `${byId.get(dep)?.title ?? dep}（${byId.get(dep)?.status ?? '-'}）`})),
      ]}) : null,
      (selectedTask.evidence ?? []).length ? jsxs('div', {style: {marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '4px'}, children: [
        jsx('div', {style: {...MUTED, marginBottom: '2px'}, children: `证据 ${(selectedTask.evidence ?? []).length} 条`}),
        ...selectedTask.evidence.map(ev => jsxs('div', {key: ev.id, style: {display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px'}, children: [
          jsx('span', {style: {width: '6px', height: '6px', borderRadius: '1px', background: ev.passed ? '#3fb950' : '#f85149', flexShrink: 0}}),
          jsx('span', {style: {color: '#c9d1d9', minWidth: 0, flex: 1}, children: ev.label}),
          jsx('span', {style: {color: '#7d8590', whiteSpace: 'nowrap'}, children: ev.kind}),
        ]})),
      ]}) : jsx('div', {style: {...MUTED, marginTop: '8px'}, children: '暂无证据'}),
      (project.handoffs ?? []).filter(handoff => handoff.taskId === selectedTask.id).length ? jsxs('div', {style: {marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '4px'}, children: [
        jsx('div', {style: MUTED, children: '交接记录'}),
        ...project.handoffs.filter(handoff => handoff.taskId === selectedTask.id).map(handoff => jsxs('div', {key: handoff.id, style: {fontSize: '11px', color: '#c9d1d9'}, children: [
          jsx('span', {style: {color: '#58a6ff'}, children: `${handoff.fromRole} → ${handoff.toRole}`}),
          jsx('span', {style: {color: '#7d8590', marginLeft: '8px'}, children: handoff.summary}),
        ]})),
      ]}) : null,
    ]}) : null,
  ]})
}

function AgentRow({agent, active}) {
  const info = agent.context ?? {}
  const used = info.usedTokens ?? 0
  const win = info.contextWindow ?? 0
  return jsxs('div', {style: ROW, children: [
    jsxs('div', {style: {display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1}, children: [
      jsxs('div', {style: {fontSize: '13px', fontWeight: 500}, children: [agent.label ?? agent.id, active ? jsx('span', {style: {color: '#58a6ff', fontSize: '11px', marginLeft: '8px'}, children: 'active'}) : null]}),
      jsx('div', {style: MUTED, children: `${agent.status ?? 'unknown'} · ${used}/${win} tokens (${win > 0 ? Math.round((used / win) * 100) : 0}%) · ${info.activeModel ?? '-'}`}),
    ]}),
    jsx('span', {style: {color: agent.status === 'connected' ? '#3fb950' : '#7d8590', fontSize: '12px'}, children: agent.status ?? '-'}),
  ]})
}

function TaskRow({task, detail}) {
  return jsxs('div', {style: ROW, children: [
    jsxs('div', {style: {display: 'flex', flexDirection: 'column', minWidth: 0}, children: [
      jsx('div', {style: {fontSize: '13px', fontWeight: 500}, children: task.title}),
      jsx('div', {style: MUTED, children: `${task.ownerRole ?? '-'} · ${detail ?? `${task.estimatedMinutes ?? 0}m`} · ${(task.evidence ?? []).length} evidence`}),
    ]}),
    jsx('span', {style: {color: statusColor(task.status), fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap'}, children: task.status}),
  ]})
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.projects)) return {version: 1, activeProjectId: null, projects: []}
  return {
    version: 1,
    activeProjectId: raw.activeProjectId ?? raw.projects[0]?.id ?? null,
    projects: raw.projects.map(project => ({
      ...project,
      stages: [...(project.stages ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      tasks: project.tasks ?? [],
      handoffs: project.handoffs ?? [],
    })),
  }
}

function InsightPage({ctx}) {
  const queryClient = useQueryClient()
  const [tasksSnap, setTasksSnap] = useState(null)
  const [agentsSnap, setAgentsSnap] = useState(null)
  const [usageData, setUsageData] = useState(null)
  const [folderId, setFolderId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState(null)
  const [draft, setDraft] = useState({name: '', description: '', stages: ''})
  const [selectedProjectId, setSelectedProjectId] = useState(null)
  const [selectedTaskId, setSelectedTaskId] = useState(null)
  const [ownerTaskId, setOwnerTaskId] = useState(null)
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('all')
  const [showDetails, setShowDetails] = useState(false)
  const [viewTab, setViewTab] = useState('usage')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    const snap = await loadSnapshot(ctx)
    setTasksSnap(snap.tasks.data ?? null)
    setAgentsSnap(snap.agents?.data ?? null)
    setFolderId(snap.folderId)
  }, [ctx])

  useEffect(() => {
    refresh()
    loadUsage().then(result => setUsageData(result.data))
    const timer = setInterval(refresh, 5000)
    const usageTimer = setInterval(async () => {
      const result = await loadUsage()
      setUsageData(result.data)
    }, 60000)
    return () => {
      clearInterval(timer)
      clearInterval(usageTimer)
    }
  }, [refresh])

  const flash = useCallback(text => {
    setMessage(text)
    setTimeout(() => setMessage(current => (current === text ? '' : current)), 2000)
  }, [])

  const persist = useCallback(
    async next => {
      const ok = await writeJson(ctx, folderId, TASK_FILE, next)
      if (!ok) {
        flash('写入失败：请先选择数据文件夹')
        await refresh()
      }
    },
    [ctx, folderId, flash, refresh],
  )

  const store = useMemo(() => normalizeStore(tasksSnap), [tasksSnap])
  const activeProject = store.projects.find(project => project.id === store.activeProjectId) ?? store.projects[0] ?? null
  const selectedProject = (selectedProjectId ? store.projects.find(project => project.id === selectedProjectId) : null) ?? activeProject
  const showDetail = selectedProjectId !== null && selectedProject !== null && selectedProject.id === selectedProjectId
  const metrics = useMemo(() => computeMetrics(selectedProject?.tasks ?? []), [selectedProject])
  const stages = useMemo(() => computeStages(selectedProject?.stages, selectedProject?.tasks ?? []), [selectedProject])
  const eta = useMemo(() => computeEta(selectedProject?.tasks ?? []), [selectedProject])
  const actions = useMemo(() => computeNextActions(selectedProject?.tasks ?? []), [selectedProject])
  const selectedTask = (selectedProject?.tasks ?? []).find(task => task.id === selectedTaskId) ?? null
  const runningProjects = store.projects.filter(project => computeMetrics(project.tasks).objectivePercent < 100)
  const completedProjects = store.projects.filter(project => computeMetrics(project.tasks).objectivePercent === 100)
  const listedProjects = filter === 'running' ? runningProjects : filter === 'done' ? completedProjects : store.projects
  const pageCount = Math.max(1, Math.ceil(listedProjects.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const pageProjects = listedProjects.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)

  const u = usageTotals(usageData)
  const bars = dailyBars(u.daily)
  const tokenLegendItems = tokenLegend(u)
  const skillItems = [...(usageData?.skills?.top_skills ?? [])].sort((a, b) => (b.total_count ?? 0) - (a.total_count ?? 0)).slice(0, 8).map((item, index) => ({label: item.skill, value: item.total_count ?? 0, color: COLORS[index % COLORS.length]}))
  const toolItems = toolRanks(usageData?.tools)
  const commandItems = toolRanks(usageData?.tools, name => COMMAND_TOOLS.includes(name))
  const agentRows = Object.values(agentsSnap?.agents ?? {})
  const activeAgentId = agentsSnap?.activeAgentId

  const grant = async () => {
    setBusy(true)
    try {
      await ctx.files.requestFolder()
      await queryClient.invalidateQueries({queryKey: [ID, 'snapshot']})
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const persistStore = next => {
    setTasksSnap(next)
    return persist(next)
  }

  const openProject = id => {
    setSelectedProjectId(id)
    const proj = store.projects.find(project => project.id === id)
    setSelectedTaskId(proj?.tasks.find(task => task.status !== 'VERIFIED')?.id ?? proj?.tasks[0]?.id ?? null)
  }

  const createProject = async () => {
    const name = draft.name.trim() || 'New Project'
    const stageNames = draft.stages.split(/[,\n]/).map(item => item.trim()).filter(Boolean)
    const stagesToUse = stageNames.length ? stageNames : ['Stage 1']
    const project = {
      id: uid('proj'),
      name,
      description: draft.description.trim(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      stages: stagesToUse.map((stageName, index) => ({id: uid('stage'), name: stageName, order: index + 1})),
      tasks: stagesToUse.map((stageName, index) => ({
        id: uid('task'),
        stageId: '',
        title: index === 0 ? 'Define goal & acceptance criteria' : `Work on ${stageName}`,
        status: 'PENDING',
        owner: index === 0 ? 'Hermes' : 'Codex',
        estimatedMinutes: 45,
        actualMinutes: 0,
        evidence: [],
        dependencies: [],
        updatedAt: Date.now(),
      })),
      handoffs: [],
    }
    project.tasks.forEach((task, index) => {
      task.stageId = project.stages[index].id
    })
    await persistStore({...store, activeProjectId: project.id, projects: [...store.projects, project]})
    setModal(null)
    setDraft({name: '', description: '', stages: ''})
    openProject(project.id)
    flash(`已新建 ${project.name}`)
  }

  const addTask = async () => {
    if (!selectedProject) return
    const last = selectedProject.tasks[selectedProject.tasks.length - 1]
    const task = {
      id: uid('task'),
      stageId: last?.stageId ?? selectedProject.stages[0]?.id ?? uid('stage'),
      title: `New feature #${selectedProject.tasks.length + 1}`,
      status: 'IN_PROGRESS',
      owner: 'Claude',
      estimatedMinutes: 45,
      actualMinutes: 0,
      evidence: [],
      dependencies: last ? [last.id] : [],
      updatedAt: Date.now(),
    }
    await persistStore({...store, projects: store.projects.map(project => (project.id === selectedProject.id ? {...project, tasks: [...project.tasks, task], updatedAt: Date.now()} : project))})
    flash('已新增任务')
  }

  const assignOwner = async ai => {
    if (!selectedProject || !ownerTaskId) return
    await persistStore({...store, projects: store.projects.map(project => (project.id === selectedProject.id ? {...project, tasks: project.tasks.map(task => (task.id === ownerTaskId ? {...task, owner: ai, updatedAt: Date.now()} : task))} : project))})
    setOwnerTaskId(null)
    flash(`负责人改为 ${ai}`)
  }

  const navItems = [
    {key: 'all', label: '全部', count: store.projects.length},
    {key: 'running', label: '进行中', count: runningProjects.length},
    {key: 'done', label: '已完成', count: completedProjects.length},
  ]

  return jsxs('div', {style: {padding: '16px 20px 24px', maxWidth: '1240px', background: '#080d16', minHeight: '100%'}, children: [
    jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px'}, children: [
      jsxs('div', {style: {display: 'flex', alignItems: 'center', gap: '12px'}, children: [
        jsx('div', {style: {fontSize: '20px', fontWeight: 700, color: '#e6edf3'}, children: '上下文洞察'}),
        jsx('div', {style: MUTED, children: '近 30 天 · Hermes 真实数据'}),
      ]}),
      jsxs('div', {style: {display: 'flex', gap: '8px'}, children: [
        jsx(Button, {variant: 'ghost', onClick: () => {
          refresh()
          loadUsage().then(result => setUsageData(result.data))
        }, children: 'Refresh'}),
        jsx(Button, {variant: 'ghost', disabled: busy, onClick: grant, children: 'Change folder'}),
      ]}),
    ]}),
    jsxs('div', {style: {display: 'flex', gap: '6px', marginBottom: '12px'}, children: [
      jsx('button', {type: 'button', onClick: () => setViewTab('usage'), style: {...INPUT, cursor: 'pointer', padding: '6px 16px', fontSize: '12px', borderColor: viewTab === 'usage' ? '#2f81f7' : '#263041', color: viewTab === 'usage' ? '#e6edf3' : '#7d8590', background: viewTab === 'usage' ? '#142032' : '#0b1019'}, children: '用量洞察'}),
      jsx('button', {type: 'button', onClick: () => setViewTab('tasks'), style: {...INPUT, cursor: 'pointer', padding: '6px 16px', fontSize: '12px', borderColor: viewTab === 'tasks' ? '#2f81f7' : '#263041', color: viewTab === 'tasks' ? '#e6edf3' : '#7d8590', background: viewTab === 'tasks' ? '#142032' : '#0b1019'}, children: '任务进度'}),
    ]}),
    viewTab === 'usage' ? jsxs('div', {children: [jsxs('div', {style: {display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(240px, 1fr)', gap: '10px', marginBottom: '10px'}, children: [
      jsxs('div', {style: {display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px'}, children: usageTiles(u).map(tile =>
        jsx(KpiTile, {key: tile.label, label: tile.label, value: tile.value, sub: tile.sub}),
      )}),
      jsxs('div', {style: CARD, children: [
        jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between'}, children: [jsx('div', {style: TITLE, children: '近 7 天用量'}), jsx('div', {style: MUTED, children: 'Tokens'})]}),
        bars.length ? jsx(UsageBars, {items: bars}) : jsx('div', {style: {...MUTED, paddingTop: '24px'}, children: '暂无用量数据'}),
      ]}),
    ]}),
    jsxs('div', {style: {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '10px', marginBottom: '10px'}, children: [
      jsxs('div', {style: {...CARD, display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap'}, children: [
        jsx('div', {style: {...TITLE, width: '100%'}, children: 'Token 统计'}),
        jsx(Donut, {segments: tokenLegendItems, size: 118, thickness: 16, label: compactNumber(u.tokens), sub: '总消耗'}),
        jsx(Legend, {items: tokenLegendItems.map(item => ({...item, value: `≈${compactNumber(item.value)}`}))}),
      ]}),
      jsxs('div', {style: {...CARD, display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap'}, children: [
        jsxs('div', {style: {...TITLE, width: '100%', display: 'flex', justifyContent: 'space-between'}, children: [jsx('span', {children: '任务统计'}), jsx('span', {style: MUTED, children: `三态加权 · ${metrics.objectivePercent}%`})]}),
        jsx(Donut, {segments: [...metrics.segments, {percent: metrics.remainingPercent, color: '#1f2937'}], size: 118, thickness: 16, label: `${metrics.objectivePercent}%`, sub: '已完成'}),
        jsx(Legend, {items: metrics.segments.map(seg => ({label: seg.status, percent: seg.percent, value: `${Math.round((metrics.totalWeight * seg.percent) / 100)}m`, color: seg.color}))}),
      ]}),
    ]}),
    jsxs('div', {style: {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', marginBottom: '14px'}, children: [
      jsxs('div', {style: CARD, children: [jsx(Heatmap, {days: usageHeatmapDays(u)})]}),
      jsxs('div', {style: CARD, children: [
        jsxs('div', {style: {...TITLE, marginBottom: '10px', display: 'flex', justifyContent: 'space-between'}, children: [jsx('span', {children: '技能加载'}), jsx('span', {style: MUTED, children: `${u.distinctSkills} 个技能 · ${u.skillLoads} 次加载`})]}),
        skillItems.length ? jsx(RankBars, {items: skillItems}) : jsx('div', {style: MUTED, children: '暂无技能加载'}),
      ]}),
      jsxs('div', {style: CARD, children: [
        jsxs('div', {style: {...TITLE, marginBottom: '10px', display: 'flex', justifyContent: 'space-between'}, children: [jsx('span', {children: '工具调用'}), jsx('span', {style: MUTED, children: `${toolItems.length} 个工具 · ${u.toolCalls} 次调用`})]}),
        toolItems.length ? jsx(RankBars, {items: toolItems}) : jsx('div', {style: MUTED, children: '暂无工具调用'}),
      ]}),
      jsxs('div', {style: CARD, children: [
        jsxs('div', {style: {...TITLE, marginBottom: '10px', display: 'flex', justifyContent: 'space-between'}, children: [jsx('span', {children: '命令执行'}), jsx('span', {style: MUTED, children: `${commandItems.length} 个程序 · ${commandItems.reduce((sum, item) => sum + item.value, 0)} 次执行`})]}),
        commandItems.length ? jsx(RankBars, {items: commandItems}) : jsx('div', {style: MUTED, children: '暂无命令执行'}),
      ]}),
    ]}),
    ]}) : null,
    viewTab === 'tasks' ? jsxs('div', {style: {borderTop: '1px solid #1f2937', paddingTop: '12px'}, children: [
      jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '8px'}, children: [
        jsx('div', {style: {display: 'flex', gap: '6px', flexWrap: 'wrap'}, children: navItems.map(item =>
          jsx('button', {key: item.key, type: 'button', onClick: () => {setFilter(item.key); setPage(0)}, style: {...INPUT, cursor: 'pointer', borderColor: item.key === filter ? '#2f81f7' : '#263041', color: item.key === filter ? '#e6edf3' : '#7d8590'}, children: `${item.label} ${item.count}`}),
        )}),
        jsxs('div', {style: {display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap'}, children: [
          jsx('select', {value: filter, onChange: event => {setFilter(event.target.value); setPage(0)}, style: {...INPUT, cursor: 'pointer'}, children: [
            jsx('option', {key: 'all', value: 'all', children: '全部项目'}),
            jsx('option', {key: 'running', value: 'running', children: '进行中'}),
            jsx('option', {key: 'done', value: 'done', children: '已完成'}),
          ]}),
          jsx('span', {style: MUTED, children: `第 ${safePage + 1} / ${pageCount} 页`}),
          jsx('button', {type: 'button', onClick: () => setPage(Math.max(0, safePage - 1)), disabled: safePage === 0, style: {...INPUT, cursor: 'pointer'}, children: '‹'}),
          jsx('button', {type: 'button', onClick: () => setPage(Math.min(pageCount - 1, safePage + 1)), disabled: safePage >= pageCount - 1, style: {...INPUT, cursor: 'pointer'}, children: '›'}),
          jsx(Button, {variant: 'ghost', onClick: () => setModal('project'), children: '+ 新建项目'}),
        ]}),
      ]}),
      jsx('div', {style: {display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px', marginBottom: '10px'}, children: pageProjects.length ? pageProjects.map(project =>
        jsx(ProjectCard, {key: project.id, project, active: project.id === (selectedProjectId ?? store.activeProjectId ?? ''), onOpen: () => openProject(project.id)}),
      ) : jsx('div', {style: {...CARD, ...MUTED}, children: '没有符合条件的项目'})}),
      showDetail && selectedProject ? jsxs('div', {style: CARD, children: [
        jsx(ProjectDetail, {project: selectedProject, metrics, stages, selectedTask, onCloseDetail: () => {setSelectedProjectId(null); setSelectedTaskId(null)}, onSelectTask: id => setSelectedTaskId(id)}),
        jsxs('div', {style: {display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '12px'}, children: [
          jsx(Button, {variant: 'ghost', onClick: addTask, children: '+ 新增功能节点'}),
          jsx(Button, {variant: 'ghost', onClick: () => setOwnerTaskId(selectedTaskId), disabled: !selectedTask, children: '改负责人'}),
          ownerTaskId ? jsxs('div', {style: {display: 'flex', gap: '6px', flexWrap: 'wrap'}, children: TASK_AIS.map(ai =>
            jsx('button', {key: ai, type: 'button', onClick: () => assignOwner(ai), style: {...INPUT, cursor: 'pointer'}, children: ai}),
          )}) : null,
        ]}),
      ]}) : null,
      !showDetail && selectedProject ? jsxs('div', {style: {...CARD, marginTop: '2px'}, children: [
        jsxs('div', {style: {display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap'}, children: [
          jsxs('div', {style: {display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap'}, children: [
            jsx('div', {style: TITLE, children: '任务图谱'}),
            jsx('div', {style: MUTED, children: `${selectedProject.name} · ${selectedProject.tasks.length} 个任务`}),
          ]}),
          jsx(Button, {variant: 'ghost', onClick: addTask, children: '+ 新增功能节点'}),
        ]}),
        jsx('div', {style: {marginTop: '10px'}, children: jsx(GraphBoard, {tasks: selectedProject.tasks, stages, selectedId: selectedTaskId, onSelect: id => setSelectedTaskId(id), onOwner: id => setOwnerTaskId(id)})}),
        ownerTaskId ? jsxs('div', {style: {display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap'}, children: TASK_AIS.map(ai =>
          jsx('button', {key: ai, type: 'button', onClick: () => assignOwner(ai), style: {...INPUT, cursor: 'pointer'}, children: ai}),
        )}) : null,
      ]}) : null,
    ]}) : null,
    showDetails && viewTab === 'tasks' ? jsxs('div', {style: {display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px'}, children: [
      jsxs('div', {style: CARD, children: [
        jsx('div', {style: {...TITLE, marginBottom: '8px'}, children: `Missing / Next (${metrics.gaps.length}) · ${metrics.remainingPercent}% (~${metrics.remainingMinutes}m) left · ETA ~${eta.predictedMinutes}m · 下一步 ${actions[0]?.action ?? '-'}`}),
        metrics.gaps.length ? metrics.gaps.map(g =>
          jsx(TaskRow, {key: g.task.id, task: g.task, detail: `${Math.round(g.gap)}m gap · next: ${NEXT_ACTION[g.status] ?? 'verify'}`}),
        ) : jsx('div', {style: MUTED, children: 'Nothing pending.'}),
        jsx('div', {style: {...TITLE, marginTop: '12px', marginBottom: '8px'}, children: 'Progress detail'}),
        jsx(ProgressBar, {segments: metrics.segments, value: metrics.objectivePercent}),
      ]}),
      jsxs('div', {style: CARD, children: [
        jsx('div', {style: {...TITLE, marginBottom: '8px'}, children: 'Agents · 独立上下文'}),
        agentRows.map(agent => jsx(AgentRow, {key: agent.id, agent, active: agent.id === activeAgentId})),
        jsx('div', {style: {...TITLE, marginTop: '12px', marginBottom: '8px'}, children: '阶段与证据'}),
        jsx(RankBars, {items: stages.map((item, index) => ({label: item.stage.name, value: item.objectivePercent, color: COLORS[index % COLORS.length]}))}),
      ]}),
    ]}) : null,
    viewTab === 'tasks' ? jsx('div', {style: {display: 'flex', justifyContent: 'center', marginTop: '10px'}, children: jsx(Button, {variant: 'ghost', onClick: () => setShowDetails(!showDetails), children: showDetails ? '收起明细' : '展开明细'})}) : null,
    modal === 'project' ? jsx(Modal, {title: '新建项目', onClose: () => setModal(null), children: jsxs('div', {style: {display: 'flex', flexDirection: 'column', gap: '8px'}, children: [
      jsx('input', {value: draft.name, placeholder: '项目名称', onChange: event => setDraft({...draft, name: event.target.value}), style: {...INPUT, padding: '6px 8px', fontSize: '12px'}}),
      jsx('input', {value: draft.description, placeholder: '说明（可选）', onChange: event => setDraft({...draft, description: event.target.value}), style: {...INPUT, padding: '6px 8px', fontSize: '12px'}}),
      jsx('input', {value: draft.stages, placeholder: '阶段（用逗号分隔）', onChange: event => setDraft({...draft, stages: event.target.value}), style: {...INPUT, padding: '6px 8px', fontSize: '12px'}}),
      jsxs('div', {style: {display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px'}, children: [
        jsx(Button, {variant: 'ghost', onClick: () => setModal(null), children: '取消'}),
        jsx(Button, {onClick: createProject, children: '创建'}),
      ]}),
    ]})}) : null,
    message ? jsx('div', {style: {position: 'fixed', right: '16px', bottom: '16px', background: '#141b28', border: '1px solid #2d3748', borderRadius: '5px', padding: '7px 12px', fontSize: '12px', color: '#e6edf3', zIndex: 50}, children: message}) : null,
  ]})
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
