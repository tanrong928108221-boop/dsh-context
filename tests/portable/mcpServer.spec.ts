import {afterEach, describe, expect, it} from 'bun:test'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {homedir, tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMcpServer, defaultDataDir, MCP_SERVER_NAME, MCP_SERVER_VERSION} from '../../src/portable/mcpServer'

const dirs: string[] = []

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-context-mcp-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop()
    if (dir !== undefined) rmSync(dir, {recursive: true, force: true})
  }
  delete process.env.DSH_CONTEXT_DATA_DIR
})

describe('portable mcp server', () => {
  it('handles the MCP JSON-RPC lifecycle, tool discovery and protocol errors', async () => {
    const server = createMcpServer({dataDir: makeDir(), now: () => 1000})
    expect(server.listTools().length).toBe(16)
    expect(await server.handleRaw('{bad')).toContain('-32700')
    expect(await server.handleRaw('42')).toContain('-32600')
    expect(await server.handleRaw(JSON.stringify({jsonrpc: '2.0', method: 'notifications/initialized'}))).toBeNull()

    const init = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-03-26'}}))) ?? 'null') as {
      result: {protocolVersion: string; serverInfo: {name: string; version: string}; capabilities: unknown}
    }
    expect(init.result.protocolVersion).toBe('2025-03-26')
    expect(init.result.serverInfo).toEqual({name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION})
    expect(init.result.capabilities).toEqual({tools: {listChanged: false}})

    const initDefault = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 2, method: 'initialize'}))) ?? 'null') as {result: {protocolVersion: string}}
    expect(initDefault.result.protocolVersion).toBe('2025-06-18')

    const ping = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 3, method: 'ping'}))) ?? 'null') as {result: unknown}
    expect(ping.result).toEqual({})

    const list = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 4, method: 'tools/list'}))) ?? 'null') as {
      result: {tools: {name: string; annotations: {readOnlyHint: boolean}}[]}
    }
    expect(list.result.tools.map(tool => tool.name)).toContain('task_progress_get_snapshot')
    expect(list.result.tools.find(tool => tool.name === 'task_progress_get_snapshot')?.annotations.readOnlyHint).toBe(true)

    const unknownMethod = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 5, method: 'nope'}))) ?? 'null') as {error: {code: number}}
    expect(unknownMethod.error.code).toBe(-32601)

    const unknownTool = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'missing', arguments: {}}}))) ?? 'null') as {
      result: {isError: boolean; content: {text: string}[]}
    }
    expect(unknownTool.result.isError).toBe(true)
    expect(unknownTool.result.content[0].text).toContain('Unknown tool: missing')

    const badArgs = JSON.parse(
      (await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name: 'task_progress_create_project', arguments: {name: 42}}}))) ?? 'null',
    ) as {result: {isError: boolean}}
    expect(badArgs.result.isError).toBe(true)

    const ok = JSON.parse((await server.handleRaw(JSON.stringify({jsonrpc: '2.0', id: 8, method: 'tools/call', params: {name: 'task_progress_list_projects', arguments: {}}}))) ?? 'null') as {
      result: {isError: boolean; structuredContent: {projects: unknown[]}}
    }
    expect(ok.result.isError).toBe(false)
    expect(ok.result.structuredContent.projects.length).toBe(1)
  })

  it('manages task progress projects, stages, tasks, evidence, effort, statuses, handoffs and metrics', async () => {
    const server = createMcpServer({dataDir: makeDir(), now: () => 5000})
    const initial = (await server.callTool('task_progress_get_snapshot')) as {activeProjectId: string; activeMetrics: {counts: {total: number}}}
    expect(initial.activeProjectId).toBe('proj-default')
    expect(initial.activeMetrics.counts.total).toBe(4)
    const listed = (await server.callTool('task_progress_list_projects')) as {projects: {id: string; objectivePercent: number}[]}
    expect(listed.projects.length).toBe(1)

    const created = (await server.callTool('task_progress_create_project', {name: ' Universal ', description: ' Cross AI '})) as {project: {id: string; name: string; description?: string}}
    expect(created.project.name).toBe('Universal')
    expect(created.project.description).toBe('Cross AI')
    const noDesc = (await server.callTool('task_progress_create_project', {name: 'NoDesc'})) as {project: {description?: string}}
    expect(noDesc.project.description).toBeUndefined()

    await server.callTool('task_progress_select_project', {projectId: 'proj-default'})
    const stage = (await server.callTool('task_progress_add_stage', {projectId: 'proj-default', name: ' Extra ', description: ' More '})) as {
      id: string
      name: string
      order: number
      description?: string
    }
    expect(stage.name).toBe('Extra')
    expect(stage.description).toBe('More')
    const plainStage = (await server.callTool('task_progress_add_stage', {projectId: 'proj-default', name: 'Plain'})) as {order: number; description?: string}
    expect(plainStage.order).toBe(stage.order + 1)
    expect(plainStage.description).toBeUndefined()

    const task = (await server.callTool('task_progress_add_task', {
      projectId: 'proj-default',
      stageId: stage.id,
      title: 'Ship it',
      description: 'Do it',
      ownerRole: 'coder',
      estimatedMinutes: 45.4,
    })) as {id: string; estimatedMinutes: number; ownerRole: string}
    expect(task.estimatedMinutes).toBe(45)
    const defaultTask = (await server.callTool('task_progress_add_task', {projectId: 'proj-default', stageId: stage.id, title: 'Defaults'})) as {
      id: string
      ownerRole: string
      estimatedMinutes: number
      description?: string
    }
    expect(defaultTask.ownerRole).toBe('coder')
    expect(defaultTask.estimatedMinutes).toBe(30)
    expect(defaultTask.description).toBeUndefined()

    const implemented = (await server.callTool('task_progress_update_status', {projectId: 'proj-default', taskId: task.id, status: 'IMPLEMENTED'})) as {
      task: {status: string; ownerRole: string}
      handoff: {summary: string} | null
    }
    expect(implemented.task.status).toBe('IMPLEMENTED')
    expect(implemented.task.ownerRole).toBe('tester')
    expect(implemented.handoff?.summary).toContain('-> IMPLEMENTED')
    const inProgress = (await server.callTool('task_progress_update_status', {projectId: 'proj-default', taskId: defaultTask.id, status: 'IN_PROGRESS'})) as {handoff: unknown}
    expect(inProgress.handoff).toBeNull()
    const blocked = (await server.callTool('task_progress_update_status', {projectId: 'proj-default', taskId: task.id, status: 'BLOCKED', blockedReason: ' waiting '})) as {
      task: {blockedReason?: string}
    }
    expect(blocked.task.blockedReason).toBe('waiting')
    const blockedBare = (await server.callTool('task_progress_update_status', {projectId: 'proj-default', taskId: task.id, status: 'BLOCKED'})) as {task: {blockedReason?: string}}
    expect(blockedBare.task.blockedReason).toBeUndefined()

    const assigned = (await server.callTool('task_progress_assign_role', {projectId: 'proj-default', taskId: task.id, role: 'reviewer', summary: ' please review '})) as {handoff: {summary: string}}
    expect(assigned.handoff.summary).toBe('please review')
    const assignedDefault = (await server.callTool('task_progress_assign_role', {projectId: 'proj-default', taskId: task.id, role: 'deployer'})) as {handoff: {summary: string}}
    expect(assignedDefault.handoff.summary).toContain('-> deployer')
    const sameRole = (await server.callTool('task_progress_assign_role', {projectId: 'proj-default', taskId: task.id, role: 'deployer'})) as {handoff: unknown}
    expect(sameRole.handoff).toBeNull()

    const effort = (await server.callTool('task_progress_update_effort', {projectId: 'proj-default', taskId: task.id, estimatedMinutes: 60.2, actualMinutes: 25.7})) as {
      estimatedMinutes: number
      actualMinutes: number
    }
    expect(effort.estimatedMinutes).toBe(60)
    expect(effort.actualMinutes).toBe(26)
    const effortDefaults = (await server.callTool('task_progress_update_effort', {projectId: 'proj-default', taskId: task.id})) as {estimatedMinutes: number; actualMinutes: number}
    expect(effortDefaults.estimatedMinutes).toBe(60)
    expect(effortDefaults.actualMinutes).toBe(26)

    const evidence = (await server.callTool('task_progress_add_evidence', {
      projectId: 'proj-default',
      taskId: task.id,
      kind: 'test',
      label: ' bun test ',
      target: ' tests/x.spec.ts ',
      passed: false,
      authorRole: 'reviewer',
    })) as {passed: boolean; target?: string; label: string}
    expect(evidence.passed).toBe(false)
    expect(evidence.target).toBe('tests/x.spec.ts')
    expect(evidence.label).toBe('bun test')
    const evidenceDefault = (await server.callTool('task_progress_add_evidence', {projectId: 'proj-default', taskId: task.id, kind: 'note', label: 'note'})) as {passed: boolean; target?: string}
    expect(evidenceDefault.passed).toBe(true)
    expect(evidenceDefault.target).toBeUndefined()

    const handoff = (await server.callTool('task_progress_add_handoff', {projectId: 'proj-default', fromRole: 'coder', toRole: 'tester', taskId: task.id, summary: 'with task'})) as {taskId?: string}
    expect(handoff.taskId).toBe(task.id)
    const handoffGeneral = (await server.callTool('task_progress_add_handoff', {projectId: 'proj-default', fromRole: 'tester', toRole: 'reviewer', summary: 'general'})) as {taskId?: string}
    expect(handoffGeneral.taskId).toBeUndefined()

    const metrics = (await server.callTool('task_progress_get_metrics', {projectId: 'proj-default'})) as {projectId: string; counts: {total: number}; handoffs: unknown[]}
    expect(metrics.projectId).toBe('proj-default')
    expect(metrics.counts.total).toBeGreaterThan(0)
    expect(metrics.handoffs.length).toBeGreaterThan(0)
    const activeMetrics = (await server.callTool('task_progress_get_metrics')) as {projectId: string}
    expect(activeMetrics.projectId).toBe('proj-default')
    const snapshot = (await server.callTool('task_progress_get_snapshot')) as {activeMetrics: unknown}
    expect(snapshot.activeMetrics).toBeDefined()
  })

  it('manages the multi-agent registry and context snapshots', async () => {
    const server = createMcpServer({dataDir: makeDir(), now: () => 7000})
    const initial = (await server.callTool('agents_get_registry')) as {activeAgentId: string}
    expect(initial.activeAgentId).toBe('hermes')
    const selected = (await server.callTool('agents_select', {agentId: 'codex'})) as {activeAgentId: string}
    expect(selected.activeAgentId).toBe('codex')
    const updated = (await server.callTool('agents_update_context', {
      agentId: 'codex',
      usedTokens: 1234.6,
      contextWindow: 64000,
      activeModel: ' gpt-x ',
      activeSessionId: 'sess-1',
      turns: 3.2,
      toolCalls: 4.8,
    })) as {status: string; context: {usedTokens: number; contextWindow: number; activeModel: string; activeSessionId: string | null; turns: number; toolCalls: number; lastSyncAt: number | null}}
    expect(updated.status).toBe('connected')
    expect(updated.context.usedTokens).toBe(1235)
    expect(updated.context.contextWindow).toBe(64000)
    expect(updated.context.activeModel).toBe('gpt-x')
    expect(updated.context.activeSessionId).toBe('sess-1')
    expect(updated.context.turns).toBe(3)
    expect(updated.context.toolCalls).toBe(5)
    expect(updated.context.lastSyncAt).toBe(7000)
    const cleared = (await server.callTool('agents_update_context', {agentId: 'codex', activeSessionId: null})) as {context: {activeSessionId: string | null}}
    expect(cleared.context.activeSessionId).toBeNull()
    const failed = (await server.callTool('agents_set_status', {agentId: 'codex', status: 'error', lastError: ' boom '})) as {status: string; lastError?: string}
    expect(failed.status).toBe('error')
    expect(failed.lastError).toBe('boom')
    const standby = (await server.callTool('agents_set_status', {agentId: 'codex', status: 'standby'})) as {status: string; lastError?: string}
    expect(standby.status).toBe('standby')
    expect(standby.lastError).toBeUndefined()
    const persisted = (await server.callTool('agents_get_registry')) as {activeAgentId: string; agents: {codex: {status: string}}}
    expect(persisted.activeAgentId).toBe('codex')
    expect(persisted.agents.codex.status).toBe('standby')
  })

  it('falls back to defaults for malformed storage and uses the default data directory', async () => {
    const dir = makeDir()
    writeFileSync(join(dir, 'task-progress.json'), 'not-json', 'utf8')
    writeFileSync(join(dir, 'agents.json'), '{bad', 'utf8')
    const server = createMcpServer({dataDir: dir, now: () => 1000})
    const snapshot = (await server.callTool('task_progress_get_snapshot')) as {snapshot: {projects: unknown[]}}
    expect(snapshot.snapshot.projects.length).toBe(1)
    const registry = (await server.callTool('agents_get_registry')) as {activeAgentId: string}
    expect(registry.activeAgentId).toBe('hermes')

    const envDir = makeDir()
    process.env.DSH_CONTEXT_DATA_DIR = envDir
    const defaultServer = createMcpServer()
    expect(defaultServer.dataDir).toBe(envDir)
    const defaultSnapshot = (await defaultServer.callTool('task_progress_get_snapshot')) as {activeProjectId: string}
    expect(defaultSnapshot.activeProjectId).toBe('proj-default')
  })

  it('rejects invalid arguments and missing entities with explicit tool errors', async () => {
    const server = createMcpServer({dataDir: makeDir(), now: () => 1000})
    const fail = async (name: string, args: Record<string, unknown>): Promise<string> => {
      try {
        await server.callTool(name, args)
        return ''
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    }
    expect(await fail('task_progress_select_project', {projectId: 'missing'})).toContain('Project not found')
    expect(await fail('task_progress_select_project', {})).toContain('Missing or invalid string argument')
    expect(await fail('task_progress_create_project', {name: 'x', description: 5})).toContain('Invalid string argument')
    expect(await fail('task_progress_add_stage', {projectId: 'proj-default', name: 'x', description: 5})).toContain('Invalid string argument')
    expect(await fail('task_progress_add_task', {projectId: 'proj-default', stageId: 'stage-arch', title: 'x', estimatedMinutes: '5'})).toContain('Invalid number argument')
    expect(await fail('task_progress_add_task', {projectId: 'proj-default', stageId: 'nope', title: 'x'})).toContain('Stage not found')
    expect(await fail('task_progress_add_task', {projectId: 'proj-default', stageId: 'stage-arch', title: 'x', ownerRole: 'wizard'})).toContain('Invalid ownerRole')
    expect(await fail('task_progress_update_status', {projectId: 'proj-default', taskId: 'task-model', status: 'DONE'})).toContain('Invalid status')
    expect(await fail('task_progress_update_status', {projectId: 'proj-default', taskId: 'nope', status: 'PENDING'})).toContain('Task not found')
    expect(await fail('task_progress_update_status', {projectId: 'proj-default', taskId: 'task-model', status: 'PENDING', blockedReason: 1})).toContain('Invalid string argument')
    expect(await fail('task_progress_assign_role', {projectId: 'proj-default', taskId: 'task-model', role: 'wizard'})).toContain('Invalid role')
    expect(await fail('task_progress_add_evidence', {projectId: 'proj-default', taskId: 'task-model', kind: 'video', label: 'x'})).toContain('Invalid kind')
    expect(await fail('task_progress_add_evidence', {projectId: 'proj-default', taskId: 'task-model', kind: 'note', label: 'x', passed: 'yes'})).toContain('Invalid boolean argument')
    expect(await fail('task_progress_add_evidence', {projectId: 'proj-default', taskId: 'task-model', kind: 'note', label: 'x', authorRole: 'wizard'})).toContain('Invalid authorRole')
    expect(await fail('task_progress_add_handoff', {projectId: 'proj-default', fromRole: 'coder', toRole: 'tester', summary: 'x', taskId: 'nope'})).toContain('Task not found')
    expect(await fail('task_progress_get_metrics', {projectId: 'nope'})).toContain('Project not found')
    expect(await fail('agents_select', {agentId: 'claude'})).toContain('Invalid agentId')
    expect(await fail('agents_set_status', {agentId: 'hermes', status: 'busy'})).toContain('Invalid status')
    expect(await fail('agents_update_context', {agentId: 'hermes', turns: 'many'})).toContain('Invalid number argument')
    expect(await fail('agents_update_context', {agentId: 'hermes', activeSessionId: 7})).toContain('Missing or invalid string argument')
  })

  it('defaults to the Hermes plugin data folder across platforms', () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')
    const appdata = process.env.APPDATA
    const xdg = process.env.XDG_CONFIG_HOME
    try {
      process.env.DSH_CONTEXT_DATA_DIR = makeDir()
      expect(defaultDataDir()).toBe(process.env.DSH_CONTEXT_DATA_DIR)
      delete process.env.DSH_CONTEXT_DATA_DIR
      Object.defineProperty(process, 'platform', {value: 'win32', configurable: true})
      process.env.APPDATA = 'C:/Users/User/AppData/Roaming'
      expect(defaultDataDir()).toBe(join('C:/Users/User/AppData/Roaming', 'Hermes', 'plugin-files', 'data', 'dsh-context'))
      delete process.env.APPDATA
      expect(defaultDataDir()).toBe(join(homedir(), '.dsh-context'))
      Object.defineProperty(process, 'platform', {value: 'darwin', configurable: true})
      expect(defaultDataDir()).toBe(join(homedir(), 'Library', 'Application Support', 'Hermes', 'plugin-files', 'data', 'dsh-context'))
      Object.defineProperty(process, 'platform', {value: 'linux', configurable: true})
      process.env.XDG_CONFIG_HOME = '/tmp/xdg'
      expect(defaultDataDir()).toBe(join('/tmp/xdg', 'Hermes', 'plugin-files', 'data', 'dsh-context'))
      delete process.env.XDG_CONFIG_HOME
      expect(defaultDataDir()).toBe(join(homedir(), '.config', 'Hermes', 'plugin-files', 'data', 'dsh-context'))
    } finally {
      if (platform) Object.defineProperty(process, 'platform', platform)
      if (appdata === undefined) delete process.env.APPDATA
      else process.env.APPDATA = appdata
      if (xdg === undefined) delete process.env.XDG_CONFIG_HOME
      else process.env.XDG_CONFIG_HOME = xdg
    }
  })
})
