import {IconChecklistOutlineRegular} from '@deepseek-ai/dsh-client-ui-primitives'
import {createElement as h, useMemo, useRef, useState, useSyncExternalStore, type ReactElement} from 'react'
import {AGENT_ROLES, TASK_STATUSES, calculateProjectMetrics, type AgentRole, type EvidenceKind, type NextAction, type SubTask, type TaskStatus} from '../../shared/taskProgressModel'
import {IconCheck, IconClock, IconPlus, IconSearch} from '../primitives'
import type {ClientCtx, SessionStandardProps} from '../services'
import {taskProgressStore, type TaskProgressStore} from '../taskProgressStore'
import type {ViewKit} from '../viewkit'
import {makeErrorBoundary} from './errorBoundary'
import {useConversationSurface} from './useConversationSurface'

const EVIDENCE_KINDS: readonly EvidenceKind[] = ['code', 'test', 'build', 'lint', 'review', 'deploy', 'note']

const STATUS_BADGE_CLS: Readonly<Record<TaskStatus, string>> = {
  PENDING: 'lc-tp-badge-pending',
  IN_PROGRESS: 'lc-tp-badge-progress',
  IMPLEMENTED: 'lc-tp-badge-implemented',
  TESTED: 'lc-tp-badge-tested',
  VERIFIED: 'lc-tp-badge-verified',
  BLOCKED: 'lc-tp-badge-blocked',
}

function nextActionTargetStatus(action: NextAction): TaskStatus | null {
  if (action.actionType === 'implement') return 'IMPLEMENTED'
  if (action.actionType === 'test') return 'TESTED'
  if (action.actionType === 'verify') return 'VERIFIED'
  if (action.actionType === 'unblock') return 'IN_PROGRESS'
  return null
}

export function makeTaskProgressView(_ctx: ClientCtx, kit: ViewKit, store: TaskProgressStore = taskProgressStore): (props: SessionStandardProps) => ReactElement {
  const {t, fmt, fmtTime} = kit
  const ErrorBoundary = makeErrorBoundary(t)

  function TaskProgressBody(_props: SessionStandardProps): ReactElement {
    kit.useLocaleTick()
    const rootRef = useRef<HTMLDivElement | null>(null)
    useConversationSurface(rootRef)

    const snapshot = useSyncExternalStore(
      listener => store.subscribe(listener),
      () => store.getSnapshot(),
    )
    const project = useMemo(() => snapshot.projects.find(p => p.id === snapshot.activeProjectId) ?? snapshot.projects[0], [snapshot])
    const metrics = useMemo(() => calculateProjectMetrics(project), [project])

    const [selectedStageId, setSelectedStageId] = useState<string>('ALL')
    const [statusFilter, setStatusFilter] = useState<TaskStatus | 'ALL'>('ALL')
    const [searchQuery, setSearchQuery] = useState('')
    const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null)

    const [showNewProject, setShowNewProject] = useState(false)
    const [newProjectName, setNewProjectName] = useState('')
    const [newProjectDesc, setNewProjectDesc] = useState('')

    const [newStageName, setNewStageName] = useState('')
    const [newTaskTitle, setNewTaskTitle] = useState('')
    const [newTaskStageId, setNewTaskStageId] = useState('')
    const [newTaskRole, setNewTaskRole] = useState<AgentRole>('coder')
    const [newTaskEstimate, setNewTaskEstimate] = useState('30')

    const [evKind, setEvKind] = useState<EvidenceKind>('test')
    const [evLabel, setEvLabel] = useState('')
    const [evTarget, setEvTarget] = useState('')
    const [evRole, setEvRole] = useState<AgentRole>('tester')
    const [evPassed, setEvPassed] = useState(true)

    const [hoFrom, setHoFrom] = useState<AgentRole>('coder')
    const [hoTo, setHoTo] = useState<AgentRole>('tester')
    const [hoTaskId, setHoTaskId] = useState('')
    const [hoSummary, setHoSummary] = useState('')

    const effectiveStageId = useMemo(() => {
      if (newTaskStageId !== '' && project.stages.some(s => s.id === newTaskStageId)) return newTaskStageId
      return project.stages[0]?.id ?? ''
    }, [newTaskStageId, project.stages])

    const stageNameById = useMemo(() => new Map(project.stages.map(s => [s.id, s.name])), [project.stages])
    const taskTitleById = useMemo(() => new Map(project.tasks.map(tk => [tk.id, tk.title])), [project.tasks])

    const filteredTasks = useMemo(() => {
      const q = searchQuery.trim().toLowerCase()
      return project.tasks.filter(task => {
        if (selectedStageId !== 'ALL' && task.stageId !== selectedStageId) return false
        if (statusFilter !== 'ALL' && task.status !== statusFilter) return false
        if (q !== '' && !task.title.toLowerCase().includes(q) && !(task.description ?? '').toLowerCase().includes(q)) return false
        return true
      })
    }, [project.tasks, selectedStageId, statusFilter, searchQuery])

    const handleCreateProject = (): void => {
      if (newProjectName.trim() === '') return
      store.createProject(newProjectName, newProjectDesc)
      setNewProjectName('')
      setNewProjectDesc('')
      setShowNewProject(false)
      setSelectedStageId('ALL')
    }

    const handleAddStage = (): void => {
      if (newStageName.trim() === '') return
      const created = store.addStage(project.id, newStageName)
      if (created !== null) {
        setNewStageName('')
        setNewTaskStageId(created.id)
      }
    }

    const handleAddTask = (): void => {
      if (newTaskTitle.trim() === '' || effectiveStageId === '') return
      const est = Number(newTaskEstimate)
      const created = store.addTask(project.id, {stageId: effectiveStageId, title: newTaskTitle, ownerRole: newTaskRole, estimatedMinutes: Number.isFinite(est) && est >= 0 ? est : 30})
      if (created !== null) setNewTaskTitle('')
    }

    const handleAddEvidence = (task: SubTask): void => {
      if (evLabel.trim() === '') return
      const created = store.addEvidence(project.id, task.id, {kind: evKind, label: evLabel, target: evTarget, passed: evPassed, authorRole: evRole})
      if (created !== null) {
        setEvLabel('')
        setEvTarget('')
      }
    }

    const handleAddHandoff = (): void => {
      if (hoSummary.trim() === '') return
      const created = store.addHandoff(project.id, {fromRole: hoFrom, toRole: hoTo, ...(hoTaskId !== '' ? {taskId: hoTaskId} : {}), summary: hoSummary})
      if (created !== null) setHoSummary('')
    }

    const totalTasks = metrics.counts.total

    return (
      <div className="lc-root lc-tp-root" ref={rootRef}>
        <div className="lc-card lc-tp-header-card">
          <div className="lc-card-title">
            <span className="lc-card-title-text">
              <IconChecklistOutlineRegular size={14} />
              {t('taskProgress.title')}
            </span>
            <span className="lc-card-sub">{project.description ?? t('taskProgress.subtitle')}</span>
            <div className="lc-tp-project-ctl">
              <select
                className="lc-tp-select"
                aria-label={t('taskProgress.selectProject')}
                value={project.id}
                onChange={e => {
                  store.selectProject(e.target.value)
                  setSelectedStageId('ALL')
                }}
              >
                {snapshot.projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="lc-gran-btn"
                onClick={() => {
                  setShowNewProject(v => !v)
                }}
              >
                <IconPlus size={12} /> {t('taskProgress.newProject')}
              </button>
              <button
                type="button"
                className="lc-gran-btn"
                onClick={() => {
                  store.resetToDefault()
                }}
              >
                {t('taskProgress.resetSample')}
              </button>
            </div>
          </div>

          {showNewProject ? (
            <div className="lc-tp-inline-form">
              <input
                type="text"
                className="lc-tp-input"
                placeholder={t('taskProgress.projectNamePlaceholder')}
                value={newProjectName}
                onChange={e => {
                  setNewProjectName(e.target.value)
                }}
              />
              <input
                type="text"
                className="lc-tp-input"
                placeholder={t('taskProgress.projectDescPlaceholder')}
                value={newProjectDesc}
                onChange={e => {
                  setNewProjectDesc(e.target.value)
                }}
              />
              <button type="button" className="lc-gran-btn lc-gran-on" onClick={handleCreateProject}>
                {t('taskProgress.create')}
              </button>
            </div>
          ) : null}

          <div className="lc-tp-kpi-grid">
            <div className="lc-tp-kpi">
              <span className="lc-tp-kpi-label">{t('taskProgress.objectiveProgress')}</span>
              <strong className="lc-tp-kpi-val">{metrics.objectivePercent}%</strong>
              <span className="lc-tp-kpi-sub">{t('taskProgress.taskSummary', {done: metrics.counts.VERIFIED, total: totalTasks})}</span>
            </div>
            <div className="lc-tp-kpi">
              <span className="lc-tp-kpi-label">{t('taskProgress.threeStateTitle')}</span>
              <strong className="lc-tp-kpi-val">
                {metrics.implementedPercent}% / {metrics.testedPercent}% / {metrics.verifiedPercent}%
              </strong>
              <span className="lc-tp-kpi-sub">{t('taskProgress.threeStateLegend')}</span>
            </div>
            <div className="lc-tp-kpi">
              <span className="lc-tp-kpi-label">{t('taskProgress.effortTitle')}</span>
              <strong className="lc-tp-kpi-val">
                {fmt(metrics.eta.actualMinutes)} / {fmt(metrics.eta.totalEstimatedMinutes)}m
              </strong>
              <span className="lc-tp-kpi-sub">{t('taskProgress.remainingMinutes', {m: fmt(metrics.eta.remainingMinutes)})}</span>
            </div>
            <div className="lc-tp-kpi">
              <span className="lc-tp-kpi-label">{t('taskProgress.etaTitle')}</span>
              <strong className="lc-tp-kpi-val">
                <IconClock size={13} /> {fmt(metrics.eta.predictedMinutes)}m
              </strong>
              <span className="lc-tp-kpi-sub">
                {t(`taskProgress.confidence.${metrics.eta.confidence}`)} · ×{metrics.eta.velocityRatio.toFixed(2)}
                {metrics.eta.estimatedCompletionAt !== null ? ` · ${fmtTime(metrics.eta.estimatedCompletionAt)}` : ''}
              </span>
            </div>
          </div>

          <div className="lc-tp-bar lc-tp-bar-lg" role="progressbar" aria-valuenow={metrics.objectivePercent} aria-valuemin={0} aria-valuemax={100}>
            {totalTasks > 0 ? (
              <>
                {metrics.counts.VERIFIED > 0 ? <div className="lc-tp-seg lc-tp-seg-verified" style={{width: `${(metrics.counts.VERIFIED / totalTasks) * 100}%`}} /> : null}
                {metrics.counts.TESTED > 0 ? <div className="lc-tp-seg lc-tp-seg-tested" style={{width: `${(metrics.counts.TESTED / totalTasks) * 100}%`}} /> : null}
                {metrics.counts.IMPLEMENTED > 0 ? <div className="lc-tp-seg lc-tp-seg-implemented" style={{width: `${(metrics.counts.IMPLEMENTED / totalTasks) * 100}%`}} /> : null}
                {metrics.counts.IN_PROGRESS > 0 ? <div className="lc-tp-seg lc-tp-seg-progress" style={{width: `${(metrics.counts.IN_PROGRESS / totalTasks) * 100}%`}} /> : null}
                {metrics.counts.BLOCKED > 0 ? <div className="lc-tp-seg lc-tp-seg-blocked" style={{width: `${(metrics.counts.BLOCKED / totalTasks) * 100}%`}} /> : null}
              </>
            ) : null}
          </div>
        </div>

        <div className="lc-cols">
          <div className="lc-card lc-col flex-1 min-w-[min(320px,100%)]">
            <div className="lc-card-title">
              <span className="lc-card-title-text">{t('taskProgress.stagesTitle')}</span>
              <span className="lc-card-sub">{fmt(metrics.stageProgress.length)}</span>
            </div>
            <div className="lc-tp-stage-list">
              <button
                type="button"
                className={`lc-tp-stage-row${selectedStageId === 'ALL' ? ' lc-tp-stage-active' : ''}`}
                onClick={() => {
                  setSelectedStageId('ALL')
                }}
              >
                <span>{t('taskProgress.allStages')}</span>
                <span>{metrics.objectivePercent}%</span>
              </button>
              {metrics.stageProgress.map(sp => (
                <button
                  key={sp.stage.id}
                  type="button"
                  className={`lc-tp-stage-row${selectedStageId === sp.stage.id ? ' lc-tp-stage-active' : ''}`}
                  onClick={() => {
                    setSelectedStageId(sp.stage.id)
                  }}
                >
                  <span className="lc-tp-stage-name">
                    {sp.stage.order}. {sp.stage.name}
                  </span>
                  <span className="lc-tp-stage-meta">
                    {sp.counts.VERIFIED}/{sp.counts.total} · {sp.objectivePercent}% · {fmt(sp.remainingMinutes)}m
                  </span>
                </button>
              ))}
            </div>
            <div className="lc-tp-inline-form">
              <input
                type="text"
                className="lc-tp-input"
                placeholder={t('taskProgress.addStagePlaceholder')}
                value={newStageName}
                onChange={e => {
                  setNewStageName(e.target.value)
                }}
              />
              <button type="button" className="lc-gran-btn" onClick={handleAddStage}>
                <IconPlus size={12} /> {t('taskProgress.addStage')}
              </button>
            </div>
          </div>

          <div className="lc-card lc-col flex-1 min-w-[min(320px,100%)]">
            <div className="lc-card-title">
              <span className="lc-card-title-text">{t('taskProgress.nextActionsTitle')}</span>
              <span className="lc-card-sub">{fmt(metrics.nextActions.length)}</span>
            </div>
            {metrics.nextActions.length === 0 ? (
              <div className="lc-tp-empty">{t('taskProgress.noNextActions')}</div>
            ) : (
              <div className="lc-tp-action-list">
                {metrics.nextActions.slice(0, 6).map(action => {
                  const targetStatus = nextActionTargetStatus(action)
                  return (
                    <div key={action.id} className="lc-tp-action-row">
                      <span className={`lc-tp-prio lc-tp-prio-${action.priority}`}>{t(`taskProgress.priority.${action.priority}`)}</span>
                      <span className="lc-tp-action-kind">{t(`taskProgress.action.${action.actionType}`)}</span>
                      <span className="lc-tp-action-title">{action.title}</span>
                      <span className="lc-tp-role-chip">{t(`taskProgress.role.${action.recommendedRole}`)}</span>
                      {action.taskId !== undefined && targetStatus !== null ? (
                        <button
                          type="button"
                          className="lc-gran-btn"
                          onClick={() => {
                            store.updateTaskStatus(project.id, action.taskId as string, targetStatus)
                          }}
                        >
                          <IconCheck size={11} /> {t(`taskProgress.status.${targetStatus}`)}
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="lc-card">
          <div className="lc-card-title">
            <span className="lc-card-title-text">{t('taskProgress.tasksTitle')}</span>
            <div className="lc-tp-toolbar">
              <div className="lc-searchbox">
                <IconSearch size={13} />
                <input
                  type="search"
                  className="lc-fleet-search"
                  placeholder={t('taskProgress.searchTasks')}
                  value={searchQuery}
                  onChange={e => {
                    setSearchQuery(e.target.value)
                  }}
                />
              </div>
              <div className="lc-kinds">
                <button
                  type="button"
                  className={`lc-gran-btn${statusFilter === 'ALL' ? ' lc-gran-on' : ''}`}
                  onClick={() => {
                    setStatusFilter('ALL')
                  }}
                >
                  {t('taskProgress.allStatuses')}
                </button>
                {TASK_STATUSES.map(st => (
                  <button
                    key={st}
                    type="button"
                    className={`lc-gran-btn${statusFilter === st ? ' lc-gran-on' : ''}`}
                    onClick={() => {
                      setStatusFilter(st)
                    }}
                  >
                    {t(`taskProgress.status.${st}`)} ({metrics.counts[st]})
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="lc-tp-inline-form lc-tp-add-task">
            <input
              type="text"
              className="lc-tp-input"
              placeholder={t('taskProgress.addTaskPlaceholder')}
              value={newTaskTitle}
              onChange={e => {
                setNewTaskTitle(e.target.value)
              }}
            />
            <select
              className="lc-tp-select"
              value={effectiveStageId}
              onChange={e => {
                setNewTaskStageId(e.target.value)
              }}
            >
              {project.stages.map(st => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
            <select
              className="lc-tp-select"
              value={newTaskRole}
              onChange={e => {
                setNewTaskRole(e.target.value as AgentRole)
              }}
            >
              {AGENT_ROLES.map(role => (
                <option key={role} value={role}>
                  {t(`taskProgress.role.${role}`)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              className="lc-tp-input lc-tp-input-num"
              value={newTaskEstimate}
              onChange={e => {
                setNewTaskEstimate(e.target.value)
              }}
              aria-label={t('taskProgress.estimatedMinutes')}
            />
            <button type="button" className="lc-gran-btn lc-gran-on" onClick={handleAddTask}>
              <IconPlus size={12} /> {t('taskProgress.addTask')}
            </button>
          </div>

          <div className="lc-tp-task-list">
            {filteredTasks.length === 0 ? (
              <div className="lc-tp-empty">{t('taskProgress.noTasks')}</div>
            ) : (
              filteredTasks.map(task => {
                const isExpanded = expandedTaskId === task.id
                return (
                  <div key={task.id} className="lc-tp-task-item">
                    <div className="lc-tp-task-row">
                      <span className={`lc-tp-badge ${STATUS_BADGE_CLS[task.status]}`}>{t(`taskProgress.status.${task.status}`)}</span>
                      <div className="lc-tp-task-main">
                        <div className="lc-tp-task-title">{task.title}</div>
                        <div className="lc-tp-task-meta">
                          <span>{stageNameById.get(task.stageId) ?? task.stageId}</span>
                          <span>
                            {fmt(task.actualMinutes)} / {fmt(task.estimatedMinutes)}m
                          </span>
                          <span>{t('taskProgress.evidenceCount', {n: task.evidence.length})}</span>
                        </div>
                      </div>
                      <div className="lc-tp-task-controls">
                        <select
                          className="lc-tp-select"
                          aria-label={t('taskProgress.ownerRole')}
                          value={task.ownerRole}
                          onChange={e => {
                            store.assignTaskRole(project.id, task.id, e.target.value as AgentRole)
                          }}
                        >
                          {AGENT_ROLES.map(role => (
                            <option key={role} value={role}>
                              {t(`taskProgress.role.${role}`)}
                            </option>
                          ))}
                        </select>
                        <select
                          className="lc-tp-select"
                          aria-label={t('taskProgress.taskStatus')}
                          value={task.status}
                          onChange={e => {
                            store.updateTaskStatus(project.id, task.id, e.target.value as TaskStatus)
                          }}
                        >
                          {TASK_STATUSES.map(st => (
                            <option key={st} value={st}>
                              {t(`taskProgress.status.${st}`)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="lc-gran-btn"
                          onClick={() => {
                            setExpandedTaskId(isExpanded ? null : task.id)
                          }}
                        >
                          {isExpanded ? t('taskProgress.hideEvidence') : t('taskProgress.showEvidence')}
                        </button>
                      </div>
                    </div>

                    {isExpanded ? (
                      <div className="lc-tp-evidence-box">
                        <div className="lc-tp-effort-row">
                          <label>
                            {t('taskProgress.estimatedMinutes')}
                            <input
                              type="number"
                              min={0}
                              className="lc-tp-input lc-tp-input-num"
                              value={task.estimatedMinutes}
                              onChange={e => {
                                store.updateTaskEffort(project.id, task.id, Number(e.target.value), task.actualMinutes)
                              }}
                            />
                          </label>
                          <label>
                            {t('taskProgress.actualMinutes')}
                            <input
                              type="number"
                              min={0}
                              className="lc-tp-input lc-tp-input-num"
                              value={task.actualMinutes}
                              onChange={e => {
                                store.updateTaskEffort(project.id, task.id, task.estimatedMinutes, Number(e.target.value))
                              }}
                            />
                          </label>
                        </div>
                        <div className="lc-tp-evidence-list">
                          {task.evidence.length === 0 ? (
                            <div className="lc-tp-empty">{t('taskProgress.noEvidence')}</div>
                          ) : (
                            task.evidence.map(ev => (
                              <div key={ev.id} className="lc-tp-evidence-row">
                                <span className={`lc-tp-ev-pass${ev.passed ? ' lc-tp-ev-ok' : ' lc-tp-ev-fail'}`}>{ev.passed ? 'PASS' : 'FAIL'}</span>
                                <span className="lc-tp-ev-kind">{t(`taskProgress.evidence.${ev.kind}`)}</span>
                                <span className="lc-tp-ev-label">{ev.label}</span>
                                {ev.target !== undefined ? <code className="lc-tp-ev-target">{ev.target}</code> : null}
                                <span className="lc-tp-role-chip">{t(`taskProgress.role.${ev.authorRole}`)}</span>
                                <span className="lc-tp-time">{fmtTime(ev.timestamp)}</span>
                              </div>
                            ))
                          )}
                        </div>
                        <div className="lc-tp-inline-form">
                          <select
                            className="lc-tp-select"
                            value={evKind}
                            onChange={e => {
                              setEvKind(e.target.value as EvidenceKind)
                            }}
                          >
                            {EVIDENCE_KINDS.map(kind => (
                              <option key={kind} value={kind}>
                                {t(`taskProgress.evidence.${kind}`)}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            className="lc-tp-input"
                            placeholder={t('taskProgress.evidenceLabelPlaceholder')}
                            value={evLabel}
                            onChange={e => {
                              setEvLabel(e.target.value)
                            }}
                          />
                          <input
                            type="text"
                            className="lc-tp-input"
                            placeholder={t('taskProgress.evidenceTargetPlaceholder')}
                            value={evTarget}
                            onChange={e => {
                              setEvTarget(e.target.value)
                            }}
                          />
                          <select
                            className="lc-tp-select"
                            value={evRole}
                            onChange={e => {
                              setEvRole(e.target.value as AgentRole)
                            }}
                          >
                            {AGENT_ROLES.map(role => (
                              <option key={role} value={role}>
                                {t(`taskProgress.role.${role}`)}
                              </option>
                            ))}
                          </select>
                          <label className="lc-tp-check">
                            <input
                              type="checkbox"
                              checked={evPassed}
                              onChange={e => {
                                setEvPassed(e.target.checked)
                              }}
                            />
                            {t('taskProgress.evidencePassed')}
                          </label>
                          <button
                            type="button"
                            className="lc-gran-btn lc-gran-on"
                            onClick={() => {
                              handleAddEvidence(task)
                            }}
                          >
                            <IconPlus size={12} /> {t('taskProgress.addEvidence')}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>
        </div>

        <div className="lc-card">
          <div className="lc-card-title">
            <span className="lc-card-title-text">{t('taskProgress.handoffsTitle')}</span>
            <span className="lc-card-sub">{fmt(project.handoffs.length)}</span>
          </div>
          <div className="lc-tp-inline-form">
            <select
              className="lc-tp-select"
              value={hoFrom}
              onChange={e => {
                setHoFrom(e.target.value as AgentRole)
              }}
            >
              {AGENT_ROLES.map(role => (
                <option key={role} value={role}>
                  {t(`taskProgress.role.${role}`)}
                </option>
              ))}
            </select>
            <span className="lc-tp-arrow">→</span>
            <select
              className="lc-tp-select"
              value={hoTo}
              onChange={e => {
                setHoTo(e.target.value as AgentRole)
              }}
            >
              {AGENT_ROLES.map(role => (
                <option key={role} value={role}>
                  {t(`taskProgress.role.${role}`)}
                </option>
              ))}
            </select>
            <select
              className="lc-tp-select"
              value={hoTaskId}
              onChange={e => {
                setHoTaskId(e.target.value)
              }}
            >
              <option value="">{t('taskProgress.handoffAnyTask')}</option>
              {project.tasks.map(tk => (
                <option key={tk.id} value={tk.id}>
                  {tk.title}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="lc-tp-input"
              placeholder={t('taskProgress.handoffSummaryPlaceholder')}
              value={hoSummary}
              onChange={e => {
                setHoSummary(e.target.value)
              }}
            />
            <button type="button" className="lc-gran-btn lc-gran-on" onClick={handleAddHandoff}>
              <IconPlus size={12} /> {t('taskProgress.addHandoff')}
            </button>
          </div>
          <div className="lc-tp-handoff-list">
            {project.handoffs.length === 0 ? (
              <div className="lc-tp-empty">{t('taskProgress.noHandoffs')}</div>
            ) : (
              project.handoffs.map(ho => (
                <div key={ho.id} className="lc-tp-handoff-row">
                  <span className="lc-tp-role-chip">{t(`taskProgress.role.${ho.fromRole}`)}</span>
                  <span className="lc-tp-arrow">→</span>
                  <span className="lc-tp-role-chip">{t(`taskProgress.role.${ho.toRole}`)}</span>
                  {ho.taskId !== undefined ? <span className="lc-tp-handoff-task">{taskTitleById.get(ho.taskId) ?? ho.taskId}</span> : null}
                  <span className="lc-tp-handoff-summary">{ho.summary}</span>
                  <span className="lc-tp-time">{fmtTime(ho.timestamp)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    )
  }

  return function TaskProgressView(props: SessionStandardProps): ReactElement {
    return h(ErrorBoundary, null, h(TaskProgressBody, props))
  }
}
