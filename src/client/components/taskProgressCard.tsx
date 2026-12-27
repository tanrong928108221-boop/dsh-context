import {IconChecklistOutlineRegular} from '@deepseek-ai/dsh-client-ui-primitives'
import {createElement as h, useMemo, useSyncExternalStore, type ReactElement} from 'react'
import {calculateProjectMetrics, type TaskStatus} from '../../shared/taskProgressModel'
import {taskProgressStore, type TaskProgressStore} from '../taskProgressStore'
import type {ViewKit} from '../viewkit'

export interface TaskProgressCardProps {
  readonly compact?: boolean
  readonly onOpen?: () => void
}

const SEGMENTS: readonly {status: TaskStatus; cls: string}[] = [
  {status: 'VERIFIED', cls: 'lc-tp-seg-verified'},
  {status: 'TESTED', cls: 'lc-tp-seg-tested'},
  {status: 'IMPLEMENTED', cls: 'lc-tp-seg-implemented'},
  {status: 'IN_PROGRESS', cls: 'lc-tp-seg-progress'},
  {status: 'BLOCKED', cls: 'lc-tp-seg-blocked'},
]

export function makeTaskProgressCard(kit: ViewKit, store: TaskProgressStore = taskProgressStore): (props: TaskProgressCardProps) => ReactElement {
  const {t, fmt} = kit

  return function TaskProgressCard(props: TaskProgressCardProps): ReactElement {
    kit.useLocaleTick()
    const snapshot = useSyncExternalStore(
      listener => store.subscribe(listener),
      () => store.getSnapshot(),
    )
    const project = useMemo(() => snapshot.projects.find(p => p.id === snapshot.activeProjectId) ?? snapshot.projects[0], [snapshot])
    const metrics = useMemo(() => calculateProjectMetrics(project), [project])
    const totalTasks = metrics.counts.total
    const topAction = metrics.nextActions.at(0)

    return (
      <div className={`lc-card lc-tp-card${props.compact ? ' lc-tp-card-compact' : ''}`}>
        <div className="lc-card-title">
          <span className="lc-card-title-text">
            <IconChecklistOutlineRegular size={14} />
            {t('taskProgress.title')}
          </span>
          <span className="lc-card-sub">{project.name}</span>
          {props.onOpen !== undefined ? (
            <button type="button" className="lc-gran-btn lc-tp-open-btn" onClick={props.onOpen}>
              {t('taskProgress.openView')}
            </button>
          ) : null}
        </div>
        <div className="lc-tp-card-top">
          <div className="lc-tp-card-pct">
            <strong>{metrics.objectivePercent}%</strong>
            <span>{t('taskProgress.objectiveProgress')}</span>
          </div>
          <div className="lc-tp-card-kpis">
            <span>{t('taskProgress.verifiedRate', {n: metrics.verifiedPercent})}</span>
            <span>{t('taskProgress.etaShort', {m: fmt(metrics.eta.predictedMinutes)})}</span>
          </div>
        </div>
        <div className="lc-tp-bar" role="progressbar" aria-valuenow={metrics.objectivePercent} aria-valuemin={0} aria-valuemax={100}>
          {totalTasks > 0
            ? SEGMENTS.map(seg => {
                const count = metrics.counts[seg.status]
                if (count === 0) return null
                return <div key={seg.status} className={`lc-tp-seg ${seg.cls}`} style={{width: `${(count / totalTasks) * 100}%`}} />
              })
            : null}
        </div>
        <div className="lc-tp-pills">
          <span className="lc-tp-pill lc-tp-pill-verified">
            {t('taskProgress.status.VERIFIED')} {metrics.counts.VERIFIED}
          </span>
          <span className="lc-tp-pill lc-tp-pill-tested">
            {t('taskProgress.status.TESTED')} {metrics.counts.TESTED}
          </span>
          <span className="lc-tp-pill lc-tp-pill-implemented">
            {t('taskProgress.status.IMPLEMENTED')} {metrics.counts.IMPLEMENTED}
          </span>
          <span className="lc-tp-pill lc-tp-pill-pending">
            {t('taskProgress.status.PENDING')} {metrics.counts.PENDING + metrics.counts.IN_PROGRESS}
          </span>
        </div>
        {topAction !== undefined ? (
          <div className="lc-tp-card-next">
            <span className="lc-tp-card-next-tag">{t(`taskProgress.action.${topAction.actionType}`)}</span>
            <span className="lc-tp-card-next-title">{topAction.title}</span>
            <span className="lc-tp-card-next-role">{t(`taskProgress.role.${topAction.recommendedRole}`)}</span>
          </div>
        ) : null}
      </div>
    )
  }
}
