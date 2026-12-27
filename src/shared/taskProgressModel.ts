export type AgentRole = 'planner' | 'architect' | 'coder' | 'tester' | 'reviewer' | 'debugger' | 'deployer'

export type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'IMPLEMENTED' | 'TESTED' | 'VERIFIED' | 'BLOCKED'

export type EvidenceKind = 'code' | 'test' | 'build' | 'lint' | 'review' | 'deploy' | 'note'

export interface Evidence {
  readonly id: string
  readonly kind: EvidenceKind
  readonly label: string
  readonly target?: string
  readonly passed: boolean
  readonly timestamp: number
  readonly authorRole: AgentRole
}

export interface AgentHandoff {
  readonly id: string
  readonly fromRole: AgentRole
  readonly toRole: AgentRole
  readonly taskId?: string
  readonly summary: string
  readonly timestamp: number
}

export interface SubTask {
  readonly id: string
  readonly stageId: string
  readonly title: string
  readonly description?: string
  readonly status: TaskStatus
  readonly ownerRole: AgentRole
  readonly estimatedMinutes: number
  readonly actualMinutes: number
  readonly evidence: readonly Evidence[]
  readonly dependencies?: readonly string[]
  readonly updatedAt: number
  readonly blockedReason?: string
}

export interface Stage {
  readonly id: string
  readonly name: string
  readonly order: number
  readonly description?: string
}

export interface ETA {
  readonly remainingMinutes: number
  readonly predictedMinutes: number
  readonly completedMinutes: number
  readonly totalEstimatedMinutes: number
  readonly actualMinutes: number
  readonly velocityRatio: number
  readonly estimatedCompletionAt: number | null
  readonly confidence: 'high' | 'medium' | 'low'
}

export type NextActionType = 'implement' | 'test' | 'verify' | 'unblock' | 'handoff' | 'complete'

export type ActionPriority = 'high' | 'medium' | 'low'

export interface NextAction {
  readonly id: string
  readonly taskId?: string
  readonly stageId?: string
  readonly recommendedRole: AgentRole
  readonly priority: ActionPriority
  readonly actionType: NextActionType
  readonly title: string
}

export interface Project {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly sessionId?: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly stages: readonly Stage[]
  readonly tasks: readonly SubTask[]
  readonly handoffs: readonly AgentHandoff[]
}

export interface TaskProgressSnapshot {
  readonly version: number
  readonly activeProjectId: string | null
  readonly projects: readonly Project[]
}

export interface StatusCounts {
  readonly total: number
  readonly PENDING: number
  readonly IN_PROGRESS: number
  readonly IMPLEMENTED: number
  readonly TESTED: number
  readonly VERIFIED: number
  readonly BLOCKED: number
}

export interface StageProgress {
  readonly stage: Stage
  readonly counts: StatusCounts
  readonly objectivePercent: number
  readonly verifiedPercent: number
  readonly estimatedMinutes: number
  readonly actualMinutes: number
  readonly remainingMinutes: number
}

export interface ProjectMetrics {
  readonly counts: StatusCounts
  readonly objectivePercent: number
  readonly implementedPercent: number
  readonly testedPercent: number
  readonly verifiedPercent: number
  readonly eta: ETA
  readonly stageProgress: readonly StageProgress[]
  readonly nextActions: readonly NextAction[]
}

export const TASK_PROGRESS_VERSION = 1

export const AGENT_ROLES: readonly AgentRole[] = ['planner', 'architect', 'coder', 'tester', 'reviewer', 'debugger', 'deployer']

export const TASK_STATUSES: readonly TaskStatus[] = ['PENDING', 'IN_PROGRESS', 'IMPLEMENTED', 'TESTED', 'VERIFIED', 'BLOCKED']

export const EVIDENCE_KINDS: readonly EvidenceKind[] = ['code', 'test', 'build', 'lint', 'review', 'deploy', 'note']

export const STATUS_WEIGHTS: Readonly<Record<TaskStatus, number>> = {PENDING: 0, BLOCKED: 0.1, IN_PROGRESS: 0.25, IMPLEMENTED: 0.6, TESTED: 0.85, VERIFIED: 1}

const VALID_ROLE_SET = new Set<string>(AGENT_ROLES)
const VALID_STATUS_SET = new Set<string>(TASK_STATUSES)
const VALID_EVIDENCE_SET = new Set<string>(EVIDENCE_KINDS)

export function isAgentRole(value: unknown): value is AgentRole {
  return typeof value === 'string' && VALID_ROLE_SET.has(value)
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && VALID_STATUS_SET.has(value)
}

export function isEvidenceKind(value: unknown): value is EvidenceKind {
  return typeof value === 'string' && VALID_EVIDENCE_SET.has(value)
}

export function countStatuses(tasks: readonly SubTask[]): StatusCounts {
  let PENDING = 0
  let IN_PROGRESS = 0
  let IMPLEMENTED = 0
  let TESTED = 0
  let VERIFIED = 0
  let BLOCKED = 0
  for (const task of tasks) {
    if (task.status === 'PENDING') PENDING += 1
    else if (task.status === 'IN_PROGRESS') IN_PROGRESS += 1
    else if (task.status === 'IMPLEMENTED') IMPLEMENTED += 1
    else if (task.status === 'TESTED') TESTED += 1
    else if (task.status === 'VERIFIED') VERIFIED += 1
    else BLOCKED += 1
  }
  return {total: tasks.length, PENDING, IN_PROGRESS, IMPLEMENTED, TESTED, VERIFIED, BLOCKED}
}

function taskWeightValue(task: SubTask): number {
  return task.estimatedMinutes > 0 ? task.estimatedMinutes : 1
}

export function calculateObjectivePercent(tasks: readonly SubTask[]): number {
  if (tasks.length === 0) return 0
  let totalWeight = 0
  let earnedWeight = 0
  for (const task of tasks) {
    const w = taskWeightValue(task)
    totalWeight += w
    earnedWeight += w * STATUS_WEIGHTS[task.status]
  }
  return Math.round((earnedWeight / totalWeight) * 100)
}

export function calculateMilestonePercents(tasks: readonly SubTask[]): {implementedPercent: number; testedPercent: number; verifiedPercent: number} {
  if (tasks.length === 0) return {implementedPercent: 0, testedPercent: 0, verifiedPercent: 0}
  let totalWeight = 0
  let implementedWeight = 0
  let testedWeight = 0
  let verifiedWeight = 0
  for (const task of tasks) {
    const w = taskWeightValue(task)
    totalWeight += w
    if (task.status === 'IMPLEMENTED' || task.status === 'TESTED' || task.status === 'VERIFIED') implementedWeight += w
    if (task.status === 'TESTED' || task.status === 'VERIFIED') testedWeight += w
    if (task.status === 'VERIFIED') verifiedWeight += w
  }
  return {
    implementedPercent: Math.round((implementedWeight / totalWeight) * 100),
    testedPercent: Math.round((testedWeight / totalWeight) * 100),
    verifiedPercent: Math.round((verifiedWeight / totalWeight) * 100),
  }
}

export function predictProjectEta(tasks: readonly SubTask[], now = Date.now()): ETA {
  let totalEstimatedMinutes = 0
  let actualMinutes = 0
  let completedMinutes = 0
  let remainingMinutes = 0
  let earnedForVelocity = 0
  let actualForVelocity = 0
  let progressedWithActual = 0

  for (const task of tasks) {
    const est = Math.max(0, task.estimatedMinutes)
    const act = Math.max(0, task.actualMinutes)
    const weight = STATUS_WEIGHTS[task.status]
    totalEstimatedMinutes += est
    actualMinutes += act
    completedMinutes += est * weight
    remainingMinutes += est * (1 - weight)
    if (est > 0 && act > 0 && weight > 0) {
      earnedForVelocity += est * weight
      actualForVelocity += act
      progressedWithActual += 1
    }
  }

  const rawVelocity = earnedForVelocity > 0 ? actualForVelocity / earnedForVelocity : 1
  const velocityRatio = Math.round(Math.min(2.5, Math.max(0.5, rawVelocity)) * 100) / 100
  const roundedRemaining = Math.round(remainingMinutes)
  const predictedMinutes = Math.round(remainingMinutes * velocityRatio)
  const estimatedCompletionAt = tasks.length === 0 ? null : predictedMinutes === 0 ? now : now + predictedMinutes * 60_000

  let confidence: ETA['confidence'] = 'low'
  if (progressedWithActual >= 3 && tasks.length > 0 && progressedWithActual / tasks.length >= 0.5) confidence = 'high'
  else if (progressedWithActual >= 1) confidence = 'medium'

  return {
    remainingMinutes: roundedRemaining,
    predictedMinutes,
    completedMinutes: Math.round(completedMinutes),
    totalEstimatedMinutes: Math.round(totalEstimatedMinutes),
    actualMinutes: Math.round(actualMinutes),
    velocityRatio,
    estimatedCompletionAt,
    confidence,
  }
}

export function calculateStageProgress(stage: Stage, tasks: readonly SubTask[]): StageProgress {
  const stageTasks = tasks.filter(task => task.stageId === stage.id)
  const counts = countStatuses(stageTasks)
  const objectivePercent = calculateObjectivePercent(stageTasks)
  const {verifiedPercent} = calculateMilestonePercents(stageTasks)
  let estimatedMinutes = 0
  let actualMinutes = 0
  let remainingMinutes = 0
  for (const task of stageTasks) {
    const est = Math.max(0, task.estimatedMinutes)
    estimatedMinutes += est
    actualMinutes += Math.max(0, task.actualMinutes)
    remainingMinutes += est * (1 - STATUS_WEIGHTS[task.status])
  }
  return {stage, counts, objectivePercent, verifiedPercent, estimatedMinutes: Math.round(estimatedMinutes), actualMinutes: Math.round(actualMinutes), remainingMinutes: Math.round(remainingMinutes)}
}

function dependenciesReady(task: SubTask, byId: ReadonlyMap<string, SubTask>): boolean {
  if (task.dependencies === undefined || task.dependencies.length === 0) return true
  for (const depId of task.dependencies) {
    const dep = byId.get(depId)
    if (dep !== undefined && dep.status !== 'TESTED' && dep.status !== 'VERIFIED') return false
  }
  return true
}

export function computeNextActions(project: Project): NextAction[] {
  const byId = new Map(project.tasks.map(task => [task.id, task]))
  const actions: NextAction[] = []

  for (const task of project.tasks) {
    if (task.status === 'BLOCKED') {
      actions.push({id: `act-unblock-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: 'debugger', priority: 'high', actionType: 'unblock', title: task.title})
    } else if (task.status === 'TESTED') {
      actions.push({id: `act-verify-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: 'reviewer', priority: 'high', actionType: 'verify', title: task.title})
    } else if (task.status === 'IMPLEMENTED') {
      actions.push({id: `act-test-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: 'tester', priority: 'high', actionType: 'test', title: task.title})
    } else if (task.status === 'IN_PROGRESS') {
      actions.push({id: `act-impl-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: task.ownerRole, priority: 'medium', actionType: 'implement', title: task.title})
    } else if (task.status === 'PENDING' && dependenciesReady(task, byId)) {
      actions.push({id: `act-start-${task.id}`, taskId: task.id, stageId: task.stageId, recommendedRole: task.ownerRole, priority: 'medium', actionType: 'implement', title: task.title})
    }
  }

  const priorityOrder: Record<ActionPriority, number> = {high: 0, medium: 1, low: 2}
  actions.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority])

  if (actions.length === 0 && project.tasks.length > 0 && project.tasks.every(task => task.status === 'VERIFIED')) {
    actions.push({id: `act-complete-${project.id}`, recommendedRole: 'deployer', priority: 'low', actionType: 'complete', title: project.name})
  }

  return actions
}

export function calculateProjectMetrics(project: Project, now = Date.now()): ProjectMetrics {
  const counts = countStatuses(project.tasks)
  const objectivePercent = calculateObjectivePercent(project.tasks)
  const milestones = calculateMilestonePercents(project.tasks)
  const eta = predictProjectEta(project.tasks, now)
  const orderedStages = [...project.stages].sort((a, b) => a.order - b.order)
  const stageProgress = orderedStages.map(stage => calculateStageProgress(stage, project.tasks))
  const nextActions = computeNextActions(project)
  return {
    counts,
    objectivePercent,
    implementedPercent: milestones.implementedPercent,
    testedPercent: milestones.testedPercent,
    verifiedPercent: milestones.verifiedPercent,
    eta,
    stageProgress,
    nextActions,
  }
}

export function recommendedRoleForStatus(status: TaskStatus, fallback: AgentRole): AgentRole {
  if (status === 'IMPLEMENTED') return 'tester'
  if (status === 'TESTED') return 'reviewer'
  if (status === 'BLOCKED') return 'debugger'
  if (status === 'VERIFIED') return 'deployer'
  return fallback
}

export function createDefaultProject(now = Date.now()): Project {
  const stages: Stage[] = [
    {id: 'stage-arch', name: 'Architecture & Model', order: 1},
    {id: 'stage-impl', name: 'Implementation', order: 2},
    {id: 'stage-qa', name: 'Testing & Verification', order: 3},
  ]
  const tasks: SubTask[] = [
    {
      id: 'task-model',
      stageId: 'stage-arch',
      title: 'Define objective progress model & 3-state workflow',
      status: 'VERIFIED',
      ownerRole: 'architect',
      estimatedMinutes: 45,
      actualMinutes: 40,
      evidence: [
        {id: 'ev-1', kind: 'code', label: 'taskProgressModel.ts schema & metrics', passed: true, timestamp: now - 3_600_000, authorRole: 'architect'},
        {id: 'ev-2', kind: 'test', label: 'bun test tests/shared/taskProgress.spec.ts', passed: true, timestamp: now - 1_800_000, authorRole: 'tester'},
      ],
      updatedAt: now - 1_800_000,
    },
    {
      id: 'task-store',
      stageId: 'stage-impl',
      title: 'Implement localStorage persistence store',
      status: 'TESTED',
      ownerRole: 'coder',
      estimatedMinutes: 30,
      actualMinutes: 35,
      evidence: [{id: 'ev-3', kind: 'test', label: 'Cross-tab sync & fallback storage verified', passed: true, timestamp: now - 900_000, authorRole: 'tester'}],
      dependencies: ['task-model'],
      updatedAt: now - 900_000,
    },
    {
      id: 'task-ui',
      stageId: 'stage-impl',
      title: 'Build Task Progress view & summary card',
      status: 'IMPLEMENTED',
      ownerRole: 'coder',
      estimatedMinutes: 60,
      actualMinutes: 50,
      evidence: [{id: 'ev-4', kind: 'build', label: 'bun run build client bundle emitted', passed: true, timestamp: now - 300_000, authorRole: 'coder'}],
      dependencies: ['task-store'],
      updatedAt: now - 300_000,
    },
    {
      id: 'task-e2e',
      stageId: 'stage-qa',
      title: 'Verify i18n, responsive layout & coverage gate',
      status: 'PENDING',
      ownerRole: 'reviewer',
      estimatedMinutes: 30,
      actualMinutes: 0,
      evidence: [],
      dependencies: ['task-ui'],
      updatedAt: now - 300_000,
    },
  ]
  const handoffs: AgentHandoff[] = [
    {id: 'ho-1', fromRole: 'architect', toRole: 'coder', taskId: 'task-store', summary: 'Data model frozen with strict IMPLEMENTED / TESTED / VERIFIED separation.', timestamp: now - 2_400_000},
    {id: 'ho-2', fromRole: 'coder', toRole: 'tester', taskId: 'task-store', summary: 'localStorage store implemented; ready for unit tests.', timestamp: now - 1_200_000},
  ]
  return {
    id: 'proj-default',
    name: 'dsh-context AI Task Progress',
    description: 'Objective AI project progress tracking with strict 3-state verification.',
    createdAt: now - 7_200_000,
    updatedAt: now,
    stages,
    tasks,
    handoffs,
  }
}

export function createDefaultSnapshot(now = Date.now()): TaskProgressSnapshot {
  const project = createDefaultProject(now)
  return {version: TASK_PROGRESS_VERSION, activeProjectId: project.id, projects: [project]}
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function parseEvidence(raw: unknown): Evidence | null {
  const obj = asObj(raw)
  if (obj === null || typeof obj.id !== 'string' || typeof obj.label !== 'string') return null
  if (!isEvidenceKind(obj.kind) || !isAgentRole(obj.authorRole)) return null
  if (typeof obj.passed !== 'boolean' || typeof obj.timestamp !== 'number') return null
  return {id: obj.id, kind: obj.kind, label: obj.label, ...(typeof obj.target === 'string' ? {target: obj.target} : {}), passed: obj.passed, timestamp: obj.timestamp, authorRole: obj.authorRole}
}

function parseSubTask(raw: unknown): SubTask | null {
  const obj = asObj(raw)
  if (obj === null || typeof obj.id !== 'string' || typeof obj.stageId !== 'string' || typeof obj.title !== 'string') return null
  if (!isTaskStatus(obj.status) || !isAgentRole(obj.ownerRole)) return null
  const estimatedMinutes = typeof obj.estimatedMinutes === 'number' && Number.isFinite(obj.estimatedMinutes) ? Math.max(0, obj.estimatedMinutes) : 0
  const actualMinutes = typeof obj.actualMinutes === 'number' && Number.isFinite(obj.actualMinutes) ? Math.max(0, obj.actualMinutes) : 0
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0
  const evidence = Array.isArray(obj.evidence) ? obj.evidence.map(parseEvidence).filter((e): e is Evidence => e !== null) : []
  const dependencies = Array.isArray(obj.dependencies) ? obj.dependencies.filter((d): d is string => typeof d === 'string') : undefined
  return {
    id: obj.id,
    stageId: obj.stageId,
    title: obj.title,
    ...(typeof obj.description === 'string' ? {description: obj.description} : {}),
    status: obj.status,
    ownerRole: obj.ownerRole,
    estimatedMinutes,
    actualMinutes,
    evidence,
    ...(dependencies !== undefined && dependencies.length > 0 ? {dependencies} : {}),
    updatedAt,
    ...(typeof obj.blockedReason === 'string' ? {blockedReason: obj.blockedReason} : {}),
  }
}

function parseStage(raw: unknown): Stage | null {
  const obj = asObj(raw)
  if (obj === null || typeof obj.id !== 'string' || typeof obj.name !== 'string' || typeof obj.order !== 'number') return null
  return {id: obj.id, name: obj.name, order: obj.order, ...(typeof obj.description === 'string' ? {description: obj.description} : {})}
}

function parseHandoff(raw: unknown): AgentHandoff | null {
  const obj = asObj(raw)
  if (obj === null || typeof obj.id !== 'string' || typeof obj.summary !== 'string' || typeof obj.timestamp !== 'number') return null
  if (!isAgentRole(obj.fromRole) || !isAgentRole(obj.toRole)) return null
  return {id: obj.id, fromRole: obj.fromRole, toRole: obj.toRole, ...(typeof obj.taskId === 'string' ? {taskId: obj.taskId} : {}), summary: obj.summary, timestamp: obj.timestamp}
}

function parseProject(raw: unknown): Project | null {
  const obj = asObj(raw)
  if (obj === null || typeof obj.id !== 'string' || typeof obj.name !== 'string') return null
  if (!Array.isArray(obj.stages) || !Array.isArray(obj.tasks)) return null
  const stages = obj.stages.map(parseStage).filter((s): s is Stage => s !== null)
  const tasks = obj.tasks.map(parseSubTask).filter((t): t is SubTask => t !== null)
  const handoffs = Array.isArray(obj.handoffs) ? obj.handoffs.map(parseHandoff).filter((h): h is AgentHandoff => h !== null) : []
  const createdAt = typeof obj.createdAt === 'number' ? obj.createdAt : 0
  const updatedAt = typeof obj.updatedAt === 'number' ? obj.updatedAt : createdAt
  return {
    id: obj.id,
    name: obj.name,
    ...(typeof obj.description === 'string' ? {description: obj.description} : {}),
    ...(typeof obj.sessionId === 'string' ? {sessionId: obj.sessionId} : {}),
    createdAt,
    updatedAt,
    stages,
    tasks,
    handoffs,
  }
}

export function parseTaskProgressSnapshot(raw: string | null): TaskProgressSnapshot | null {
  if (raw === null || raw === '') return null
  try {
    const parsed = JSON.parse(raw) as unknown
    const obj = asObj(parsed)
    if (obj === null || obj.version !== TASK_PROGRESS_VERSION || !Array.isArray(obj.projects)) return null
    const projects = obj.projects.map(parseProject).filter((p): p is Project => p !== null)
    if (projects.length === 0) return null
    const activeProjectId = typeof obj.activeProjectId === 'string' && projects.some(p => p.id === obj.activeProjectId) ? obj.activeProjectId : projects[0].id
    return {version: TASK_PROGRESS_VERSION, activeProjectId, projects}
  } catch {
    return null
  }
}

export function serializeTaskProgressSnapshot(snapshot: TaskProgressSnapshot): string {
  return JSON.stringify(snapshot)
}
