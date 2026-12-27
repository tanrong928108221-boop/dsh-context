// @vitest-environment jsdom
import assert from 'node:assert/strict'
import {describe, test, vi} from 'vitest'
import {watchTaskProgressTab} from '../../src/client/taskProgressTab'
import {TestClientCtx, asClientCtx} from './helpers/harness'

const view = (): null => null

describe('taskProgressTab', () => {
  test('registers the Task Progress view with order and label and dispose withdraws it', () => {
    const ctx = new TestClientCtx()
    const t = (key: string): string => `label:${key}`
    const dispose = watchTaskProgressTab(asClientCtx(ctx), view, t, 'dsh-context')
    const entries = ctx.slots.of('conversation.view')
    assert.equal(entries.length, 1)
    assert.equal(entries[0].registration.name, 'conversation.view')
    assert.equal(entries[0].registration.id, 'task-progress')
    assert.equal(entries[0].registration.order, 35)
    assert.equal(entries[0].registration.locale, 'dsh-context')
    assert.equal(entries[0].registration.label?.(), 'label:tab.taskProgress')
    assert.equal(entries[0].component, view)
    dispose()
    assert.deepEqual(ctx.slots.of('conversation.view'), [])
    ctx.dispose()
  })

  test('a slot service returning no disposer still yields a callable cleanup', () => {
    const ctx = new TestClientCtx()
    vi.spyOn(ctx.slots, 'inject').mockReturnValue(undefined)
    const dispose = watchTaskProgressTab(asClientCtx(ctx), view, key => key, 'dsh-context')
    assert.equal(typeof dispose, 'function')
    assert.doesNotThrow(() => {
      dispose()
    })
    ctx.dispose()
  })
})
