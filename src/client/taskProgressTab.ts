import type {Translate} from './i18n'
import type {ClientCtx} from './services'

const TASK_PROGRESS_ORDER = 35

export function watchTaskProgressTab(ctx: ClientCtx, view: (props: {sessionId?: string} & Record<string, unknown>) => unknown, t: Translate, ns: string): () => void {
  const dispose = ctx.slots.inject('conversation.view', () =>
    ctx.slots.register({name: 'conversation.view', id: 'task-progress', order: TASK_PROGRESS_ORDER, locale: ns, label: () => t('tab.taskProgress')}, view),
  )
  return typeof dispose === 'function' ? (dispose as () => void) : () => {}
}
