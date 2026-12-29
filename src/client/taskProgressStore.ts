import {
  createDefaultSnapshot,
  parseTaskProgressSnapshot,
  recommendedRoleForStatus,
  serializeTaskProgressSnapshot,
  type AgentHandoff,
  type AgentRole,
  type Evidence,
  type Project,
  type Stage,
  type SubTask,
  type TaskProgressSnapshot,
  type TaskStatus,
} from '../shared/taskProgressModel'

export const TASK_PROGRESS_STORAGE_KEY = 'dsh-context:task-progress:v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface AddTaskInput {
  readonly stageId: string
  readonly title: string
  readonly description?: string
  readonly ownerRole: AgentRole
  readonly estimatedMinutes: number
}

export interface TaskProgressStore {
  subscribe(listener: () => void): () => void
  getSnapshot(): TaskProgressSnapshot
  selectProject(projectId: string): void
  createProject(name: string, description?: string, sessionId?: string): Project
  deleteProject(projectId: string): void
  addStage(projectId: string, name: string, description?: string): Stage | null
  addTask(projectId: string, input: AddTaskInput): SubTask | null
  updateTaskStatus(projectId: string, taskId: string, status: TaskStatus, blockedReason?: string): void
  assignTaskRole(projectId: string, taskId: string, role: AgentRole, summary?: string): void
  updateTaskEffort(projectId: string, taskId: string, estimatedMinutes: number, actualMinutes: number): void
  addEvidence(projectId: string, taskId: string, input: Omit<Evidence, 'id' | 'timestamp'>): Evidence | null
  addHandoff(projectId: string, input: Omit<AgentHandoff, 'id' | 'timestamp'>): AgentHandoff | null
  resetToDefault(): void
  dispose(): void
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function makeId(prefix: string, now: number): string {
  return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function createTaskProgressStore(storage: StorageLike | null = defaultStorage(), nowFn: () => number = Date.now): TaskProgressStore {
  const listeners = new Set<() => void>()

  const loadSnapshot = (): TaskProgressSnapshot => {
    if (storage === null) return createDefaultSnapshot(nowFn())
    try {
      const raw = storage.getItem(TASK_PROGRESS_STORAGE_KEY)
      return parseTaskProgressSnapshot(raw) ?? createDefaultSnapshot(nowFn())
    } catch {
      return createDefaultSnapshot(nowFn())
    }
  }

  let snapshot = loadSnapshot()

  const persist = (next: TaskProgressSnapshot): void => {
    snapshot = next
    if (storage !== null) {
      try {
        storage.setItem(TASK_PROGRESS_STORAGE_KEY, serializeTaskProgressSnapshot(next))
      } catch {}
    }
    for (const listener of listeners) listener()
  }

  const updateProject = (projectId: string, updater: (project: Project, now: number) => Project): void => {
    const now = nowFn()
    const target = snapshot.projects.find(project => project.id === projectId)
    if (target === undefined) return
    const updated = updater(target, now)
    persist({...snapshot, projects: snapshot.projects.map(project => (project.id === projectId ? updated : project))})
  }

  const onStorage = (event: StorageEvent): void => {
    if (event.key !== TASK_PROGRESS_STORAGE_KEY) return
    const parsed = parseTaskProgressSnapshot(event.newValue)
    if (parsed === null) return
    snapshot = parsed
    for (const listener of listeners) listener()
  }

  const win = typeof globalThis.window !== 'undefined' ? globalThis.window : undefined
  const canListenStorage = win !== undefined && typeof win.addEventListener === 'function'
  if (canListenStorage) win.addEventListener('storage', onStorage)

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot() {
      return snapshot
    },
    selectProject(projectId) {
      if (snapshot.activeProjectId === projectId || !snapshot.projects.some(p => p.id === projectId)) return
      persist({...snapshot, activeProjectId: projectId})
    },
    createProject(name, description, sessionId) {
      const now = nowFn()
      const trimmed = name.trim() || 'Untitled Project'
      const stage: Stage = {id: makeId('stage', now), name: 'Stage 1', order: 1}
      const project: Project = {
        id: makeId('proj', now),
        name: trimmed,
        ...(description !== undefined && description.trim() !== '' ? {description: description.trim()} : {}),
        ...(sessionId !== undefined && sessionId !== '' ? {sessionId} : {}),
        createdAt: now,
        updatedAt: now,
        stages: [stage],
        tasks: [],
        handoffs: [],
      }
      persist({...snapshot, activeProjectId: project.id, projects: [...snapshot.projects, project]})
      return project
    },
    deleteProject(projectId) {
      const remaining = snapshot.projects.filter(p => p.id !== projectId)
      if (remaining.length === snapshot.projects.length) return
      if (remaining.length === 0) {
        persist(createDefaultSnapshot(nowFn()))
        return
      }
      const activeProjectId = snapshot.activeProjectId === projectId ? remaining[0].id : snapshot.activeProjectId
      persist({...snapshot, activeProjectId, projects: remaining})
    },
    addStage(projectId, name, description) {
      const trimmed = name.trim()
      if (trimmed === '') return null
      let created: Stage | null = null
      updateProject(projectId, (project, now) => {
        const maxOrder = project.stages.reduce((max, s) => Math.max(max, s.order), 0)
        created = {id: makeId('stage', now), name: trimmed, order: maxOrder + 1, ...(description !== undefined && description.trim() !== '' ? {description: description.trim()} : {})}
        return {...project, updatedAt: now, stages: [...project.stages, created]}
      })
      return created
    },
    addTask(projectId, input) {
      const trimmed = input.title.trim()
      if (trimmed === '') return null
      let created: SubTask | null = null
      updateProject(projectId, (project, now) => {
        if (!project.stages.some(s => s.id === input.stageId)) return project
        created = {
          id: makeId('task', now),
          stageId: input.stageId,
          title: trimmed,
          ...(input.description !== undefined && input.description.trim() !== '' ? {description: input.description.trim()} : {}),
          status: 'PENDING',
          ownerRole: input.ownerRole,
          estimatedMinutes: Math.max(0, Math.round(input.estimatedMinutes)),
          actualMinutes: 0,
          evidence: [],
          updatedAt: now,
        }
        return {...project, updatedAt: now, tasks: [...project.tasks, created]}
      })
      return created
    },
    updateTaskStatus(projectId, taskId, status, blockedReason) {
      updateProject(projectId, (project, now) => {
        const target = project.tasks.find(task => task.id === taskId)
        const nextRole = target === undefined ? undefined : recommendedRoleForStatus(status, target.ownerRole)
        const handoff: AgentHandoff | null =
          target !== undefined && nextRole !== undefined && nextRole !== target.ownerRole
            ? {id: makeId('ho', now), fromRole: target.ownerRole, toRole: nextRole, taskId: target.id, summary: `${target.title}: ${target.status} -> ${status}`, timestamp: now}
            : null
        const tasks = project.tasks.map(task =>
          task.id === taskId
            ? {
                ...task,
                status,
                ownerRole: nextRole ?? task.ownerRole,
                updatedAt: now,
                ...(status === 'BLOCKED' && blockedReason !== undefined && blockedReason.trim() !== '' ? {blockedReason: blockedReason.trim()} : {blockedReason: undefined}),
              }
            : task,
        )
        return {...project, updatedAt: now, tasks, handoffs: handoff === null ? project.handoffs : [handoff, ...project.handoffs]}
      })
    },
    assignTaskRole(projectId, taskId, role, summary) {
      updateProject(projectId, (project, now) => {
        const target = project.tasks.find(task => task.id === taskId)
        const handoff: AgentHandoff | null =
          target !== undefined && target.ownerRole !== role
            ? {
                id: makeId('ho', now),
                fromRole: target.ownerRole,
                toRole: role,
                taskId: target.id,
                summary: summary !== undefined && summary.trim() !== '' ? summary.trim() : `${target.title}: ${target.ownerRole} -> ${role}`,
                timestamp: now,
              }
            : null
        const tasks = project.tasks.map(task => (task.id === taskId && task.ownerRole !== role ? {...task, ownerRole: role, updatedAt: now} : task))
        return {...project, updatedAt: now, tasks, handoffs: handoff === null ? project.handoffs : [handoff, ...project.handoffs]}
      })
    },
    updateTaskEffort(projectId, taskId, estimatedMinutes, actualMinutes) {
      updateProject(projectId, (project, now) => ({
        ...project,
        updatedAt: now,
        tasks: project.tasks.map(task =>
          task.id === taskId ? {...task, estimatedMinutes: Math.max(0, Math.round(estimatedMinutes)), actualMinutes: Math.max(0, Math.round(actualMinutes)), updatedAt: now} : task,
        ),
      }))
    },
    addEvidence(projectId, taskId, input) {
      const trimmed = input.label.trim()
      if (trimmed === '') return null
      let created: Evidence | null = null
      updateProject(projectId, (project, now) => {
        const tasks = project.tasks.map(task => {
          if (task.id !== taskId) return task
          created = {
            id: makeId('ev', now),
            kind: input.kind,
            label: trimmed,
            ...(input.target !== undefined && input.target.trim() !== '' ? {target: input.target.trim()} : {}),
            passed: input.passed,
            timestamp: now,
            authorRole: input.authorRole,
          }
          return {...task, updatedAt: now, evidence: [...task.evidence, created]}
        })
        return {...project, updatedAt: now, tasks}
      })
      return created
    },
    addHandoff(projectId, input) {
      const trimmed = input.summary.trim()
      if (trimmed === '') return null
      let created: AgentHandoff | null = null
      updateProject(projectId, (project, now) => {
        created = {
          id: makeId('ho', now),
          fromRole: input.fromRole,
          toRole: input.toRole,
          ...(input.taskId !== undefined && input.taskId !== '' ? {taskId: input.taskId} : {}),
          summary: trimmed,
          timestamp: now,
        }
        return {...project, updatedAt: now, handoffs: [created, ...project.handoffs]}
      })
      return created
    },
    resetToDefault() {
      persist(createDefaultSnapshot(nowFn()))
    },
    dispose() {
      if (canListenStorage) win.removeEventListener('storage', onStorage)
      listeners.clear()
    },
  }
}

export const taskProgressStore = createTaskProgressStore()
