import {describe, expect, it} from 'bun:test'
import {createTaskProgressStore, TASK_PROGRESS_STORAGE_KEY, type StorageLike} from '../../src/client/taskProgressStore'
import {
  calculateMilestonePercents,
  calculateObjectivePercent,
  calculateProjectMetrics,
  calculateStageProgress,
  computeNextActions,
  countStatuses,
  createDefaultProject,
  createDefaultSnapshot,
  isAgentRole,
  isEvidenceKind,
  isTaskStatus,
  parseTaskProgressSnapshot,
  predictProjectEta,
  recommendedRoleForStatus,
  serializeTaskProgressSnapshot,
  STATUS_WEIGHTS,
  type Project,
  type SubTask,
} from '../../src/shared/taskProgressModel'

function makeTask(overrides: Partial<SubTask> = {}): SubTask {
  return {id: 't1', stageId: 's1', title: 'Sample Task', status: 'PENDING', ownerRole: 'coder', estimatedMinutes: 60, actualMinutes: 0, evidence: [], updatedAt: 1000, ...overrides}
}

function makeMemoryStorage(): StorageLike & {map: Map<string, string>} {
  const map = new Map<string, string>()
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

describe('taskProgressModel', () => {
  it('validates roles, statuses, and evidence kinds', () => {
    expect(isAgentRole('coder')).toBe(true)
    expect(isAgentRole('unknown')).toBe(false)
    expect(isTaskStatus('IMPLEMENTED')).toBe(true)
    expect(isTaskStatus('TESTED')).toBe(true)
    expect(isTaskStatus('VERIFIED')).toBe(true)
    expect(isTaskStatus('DONE')).toBe(false)
    expect(isEvidenceKind('test')).toBe(true)
    expect(isEvidenceKind('magic')).toBe(false)
  })

  it('strictly distinguishes IMPLEMENTED, TESTED, and VERIFIED in weights and percents', () => {
    expect(STATUS_WEIGHTS.IMPLEMENTED).toBeLessThan(STATUS_WEIGHTS.TESTED)
    expect(STATUS_WEIGHTS.TESTED).toBeLessThan(STATUS_WEIGHTS.VERIFIED)

    const tasks: SubTask[] = [
      makeTask({id: 't1', status: 'IMPLEMENTED', estimatedMinutes: 100}),
      makeTask({id: 't2', status: 'TESTED', estimatedMinutes: 100}),
      makeTask({id: 't3', status: 'VERIFIED', estimatedMinutes: 100}),
      makeTask({id: 't4', status: 'BLOCKED', estimatedMinutes: 100}),
      makeTask({id: 't5', status: 'IN_PROGRESS', estimatedMinutes: 100}),
      makeTask({id: 't6', status: 'PENDING', estimatedMinutes: 0}),
    ]

    const counts = countStatuses(tasks)
    expect(counts).toEqual({total: 6, PENDING: 1, IN_PROGRESS: 1, IMPLEMENTED: 1, TESTED: 1, VERIFIED: 1, BLOCKED: 1})

    const milestones = calculateMilestonePercents(tasks)
    expect(milestones.implementedPercent).toBeGreaterThan(milestones.testedPercent)
    expect(milestones.testedPercent).toBeGreaterThan(milestones.verifiedPercent)
    expect(milestones.verifiedPercent).toBe(20)

    expect(calculateObjectivePercent([])).toBe(0)
    expect(calculateMilestonePercents([])).toEqual({implementedPercent: 0, testedPercent: 0, verifiedPercent: 0})
    expect(calculateObjectivePercent(tasks)).toBe(56)
  })

  it('predicts ETA and confidence accurately', () => {
    const emptyEta = predictProjectEta([], 10_000)
    expect(emptyEta.estimatedCompletionAt).toBeNull()
    expect(emptyEta.confidence).toBe('low')

    const lowTasks = [makeTask({id: 'a', status: 'PENDING', estimatedMinutes: 40})]
    expect(predictProjectEta(lowTasks, 10_000).confidence).toBe('low')

    const medTasks = [
      makeTask({id: 'a', status: 'IMPLEMENTED', estimatedMinutes: 50, actualMinutes: 60}),
      makeTask({id: 'b', status: 'PENDING', estimatedMinutes: 50}),
      makeTask({id: 'c', status: 'PENDING', estimatedMinutes: 50}),
    ]
    const medEta = predictProjectEta(medTasks, 10_000)
    expect(medEta.confidence).toBe('medium')
    expect(medEta.velocityRatio).toBe(2)

    const highTasks = [
      makeTask({id: 'a', status: 'VERIFIED', estimatedMinutes: 40, actualMinutes: 40}),
      makeTask({id: 'b', status: 'VERIFIED', estimatedMinutes: 40, actualMinutes: 40}),
      makeTask({id: 'c', status: 'VERIFIED', estimatedMinutes: 40, actualMinutes: 40}),
    ]
    const highEta = predictProjectEta(highTasks, 10_000)
    expect(highEta.confidence).toBe('high')
    expect(highEta.predictedMinutes).toBe(0)
    expect(highEta.estimatedCompletionAt).toBe(10_000)
  })

  it('computes stage progress, next actions, and role recommendations', () => {
    const project: Project = {
      id: 'p1',
      name: 'Demo',
      createdAt: 1,
      updatedAt: 2,
      stages: [
        {id: 's1', name: 'Stage 1', order: 1},
        {id: 's2', name: 'Stage 2', order: 2},
      ],
      tasks: [
        makeTask({id: 't1', stageId: 's1', status: 'BLOCKED', title: 'Blocked task'}),
        makeTask({id: 't2', stageId: 's1', status: 'TESTED', title: 'Tested task'}),
        makeTask({id: 't3', stageId: 's1', status: 'IMPLEMENTED', title: 'Impl task'}),
        makeTask({id: 't4', stageId: 's2', status: 'IN_PROGRESS', title: 'Active task'}),
        makeTask({id: 't5', stageId: 's2', status: 'PENDING', dependencies: ['t1'], title: 'Blocked dep'}),
        makeTask({id: 't6', stageId: 's2', status: 'PENDING', title: 'Ready task'}),
      ],
      handoffs: [],
    }

    const stage1 = calculateStageProgress(project.stages[0], project.tasks)
    expect(stage1.counts.total).toBe(3)
    const actions = computeNextActions(project)
    expect(actions.map(a => a.actionType)).toEqual(['unblock', 'verify', 'test', 'implement', 'implement'])
    expect(actions[0].recommendedRole).toBe('debugger')
    expect(actions[1].recommendedRole).toBe('reviewer')
    expect(actions[2].recommendedRole).toBe('tester')

    const completeProject: Project = {...project, tasks: [makeTask({id: 'done1', stageId: 's1', status: 'VERIFIED'})]}
    const completeActions = computeNextActions(completeProject)
    expect(completeActions).toHaveLength(1)
    expect(completeActions[0].actionType).toBe('complete')

    const depsProject: Project = {
      ...project,
      tasks: [makeTask({id: 'done', stageId: 's1', status: 'VERIFIED'}), makeTask({id: 'waiting', stageId: 's1', status: 'PENDING', dependencies: ['done', 'missing']})],
    }
    expect(computeNextActions(depsProject).map(a => a.taskId)).toEqual(['waiting'])

    const metrics = calculateProjectMetrics(project, 5000)
    expect(metrics.stageProgress).toHaveLength(2)

    expect(recommendedRoleForStatus('IMPLEMENTED', 'coder')).toBe('tester')
    expect(recommendedRoleForStatus('TESTED', 'coder')).toBe('reviewer')
    expect(recommendedRoleForStatus('BLOCKED', 'coder')).toBe('debugger')
    expect(recommendedRoleForStatus('VERIFIED', 'coder')).toBe('deployer')
    expect(recommendedRoleForStatus('PENDING', 'coder')).toBe('coder')
  })

  it('serializes and parses snapshots safely', () => {
    const snap = createDefaultSnapshot(12_345)
    const raw = serializeTaskProgressSnapshot(snap)
    const parsed = parseTaskProgressSnapshot(raw)
    expect(parsed).not.toBeNull()
    expect(parsed?.projects[0].id).toBe(snap.projects[0].id)

    expect(parseTaskProgressSnapshot(null)).toBeNull()
    expect(parseTaskProgressSnapshot('')).toBeNull()
    expect(parseTaskProgressSnapshot('not-json')).toBeNull()
    expect(parseTaskProgressSnapshot(JSON.stringify({version: 99, projects: []}))).toBeNull()
    expect(parseTaskProgressSnapshot(JSON.stringify({version: 1, projects: [{bad: true}]}))).toBeNull()

    const fallbackActive = parseTaskProgressSnapshot(JSON.stringify({version: 1, activeProjectId: 'missing', projects: [createDefaultProject(1000)]}))
    expect(fallbackActive?.activeProjectId).toBe('proj-default')
  })
})

describe('taskProgressStore', () => {
  it('persists mutations to storage and notifies subscribers', () => {
    const storage = makeMemoryStorage()
    let clock = 1000
    const store = createTaskProgressStore(storage, () => {
      clock += 100
      return clock
    })

    let notifications = 0
    const unsubscribe = store.subscribe(() => {
      notifications += 1
    })

    const initial = store.getSnapshot()
    expect(initial.projects).toHaveLength(1)

    const proj = store.createProject('New AI Project', 'Desc', 'sess-1')
    expect(store.getSnapshot().activeProjectId).toBe(proj.id)
    expect(storage.map.has(TASK_PROGRESS_STORAGE_KEY)).toBe(true)

    store.selectProject('proj-default')
    expect(store.getSnapshot().activeProjectId).toBe('proj-default')
    store.selectProject('non-existent')

    const stage = store.addStage(proj.id, 'Build', 'Build phase')
    expect(stage).not.toBeNull()
    expect(store.addStage(proj.id, '   ')).toBeNull()

    const task = store.addTask(proj.id, {stageId: stage!.id, title: 'Implement parser', description: 'Core parser', ownerRole: 'coder', estimatedMinutes: 45})
    expect(task).not.toBeNull()
    expect(store.addTask(proj.id, {stageId: 'bad', title: 'X', ownerRole: 'coder', estimatedMinutes: 10})).toBeNull()
    expect(store.addTask(proj.id, {stageId: stage!.id, title: '  ', ownerRole: 'coder', estimatedMinutes: 10})).toBeNull()

    store.updateTaskStatus(proj.id, task!.id, 'IMPLEMENTED')
    let updatedProj = store.getSnapshot().projects.find(p => p.id === proj.id)!
    expect(updatedProj.tasks[0].status).toBe('IMPLEMENTED')
    expect(updatedProj.tasks[0].ownerRole).toBe('tester')
    expect(updatedProj.handoffs.length).toBeGreaterThanOrEqual(1)

    store.updateTaskStatus(proj.id, task!.id, 'BLOCKED', 'Missing fixture')
    updatedProj = store.getSnapshot().projects.find(p => p.id === proj.id)!
    expect(updatedProj.tasks[0].blockedReason).toBe('Missing fixture')

    store.assignTaskRole(proj.id, task!.id, 'coder', 'Take back for fix')
    store.assignTaskRole(proj.id, task!.id, 'coder')
    store.updateTaskEffort(proj.id, task!.id, 50, 25)

    const ev = store.addEvidence(proj.id, task!.id, {kind: 'test', label: 'Unit tests green', target: 'tests/shared/taskProgress.spec.ts', passed: true, authorRole: 'tester'})
    expect(ev).not.toBeNull()
    expect(store.addEvidence(proj.id, task!.id, {kind: 'note', label: ' ', passed: true, authorRole: 'tester'})).toBeNull()

    const ho = store.addHandoff(proj.id, {fromRole: 'coder', toRole: 'reviewer', taskId: task!.id, summary: 'Ready for review'})
    expect(ho).not.toBeNull()
    expect(store.addHandoff(proj.id, {fromRole: 'coder', toRole: 'reviewer', summary: '   '})).toBeNull()

    store.deleteProject(proj.id)
    expect(store.getSnapshot().projects).toHaveLength(1)
    store.deleteProject('non-existent')
    store.deleteProject('proj-default')
    expect(store.getSnapshot().projects).toHaveLength(1)

    store.resetToDefault()
    expect(notifications).toBeGreaterThan(5)
    unsubscribe()
    store.dispose()
  })

  it('handles null or throwing storage gracefully', () => {
    const nullStore = createTaskProgressStore(null, () => 5000)
    expect(nullStore.getSnapshot().projects).toHaveLength(1)
    nullStore.dispose()

    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('quota')
      },
    }
    const safeStore = createTaskProgressStore(throwingStorage, () => 5000)
    safeStore.createProject('Fallback')
    expect(safeStore.getSnapshot().projects).toHaveLength(2)
    safeStore.dispose()
  })

  it('handles throwing localStorage access and cross-tab storage events', () => {
    const prevLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get: () => {
          throw new Error('blocked')
        },
      })
      const throwingStore = createTaskProgressStore()
      expect(throwingStore.getSnapshot().projects).toHaveLength(1)
      throwingStore.dispose()

      const storage = makeMemoryStorage()
      let listener: ((event: StorageEvent) => void) | undefined
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
          addEventListener: (type: string, fn: (event: StorageEvent) => void) => {
            if (type === 'storage') listener = fn
          },
          removeEventListener: () => {},
        },
      })
      const store = createTaskProgressStore(storage, () => 5000)
      const snapshot = createDefaultSnapshot(9000)
      const fire = (key: string, newValue: string | null): void => {
        listener?.({key, newValue} as StorageEvent)
      }
      fire('other-key', null)
      fire(TASK_PROGRESS_STORAGE_KEY, 'not-json')
      expect(store.getSnapshot().projects).toHaveLength(1)
      const remote = {...snapshot, projects: [...snapshot.projects, {...createDefaultProject(9000), id: 'remote-proj', name: 'Remote'}]}
      let notified = 0
      store.subscribe(() => {
        notified += 1
      })
      fire(TASK_PROGRESS_STORAGE_KEY, serializeTaskProgressSnapshot(remote))
      expect(store.getSnapshot().projects).toHaveLength(2)
      expect(notified).toBe(1)
      store.dispose()
    } finally {
      if (prevLocal === undefined) delete (globalThis as {localStorage?: unknown}).localStorage
      else Object.defineProperty(globalThis, 'localStorage', prevLocal)
      if (prevWindow === undefined) delete (globalThis as {window?: unknown}).window
      else Object.defineProperty(globalThis, 'window', prevWindow)
    }
  })
})
