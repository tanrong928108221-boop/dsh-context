// @vitest-environment jsdom
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {describe, test} from 'vitest'
import {makeTaskProgressCard} from '../../../src/client/components/taskProgressCard'
import {createTaskProgressStore} from '../../../src/client/taskProgressStore'
import {assertElementCount, assertElementMissing, assertElementText, click, makeKit, mount, query} from '../helpers/kit'

const kit = makeKit()

describe('taskProgressCard', () => {
  test('renders the active project metrics, segment bar, pills and the top next action', async () => {
    const store = createTaskProgressStore(null, () => 1000)
    const Card = makeTaskProgressCard(kit, store)
    const m = await mount(h(Card, {}))
    assertElementText(m.container, '.lc-card-title-text', kit.t('taskProgress.title'))
    assertElementText(m.container, '.lc-card-sub', 'dsh-context AI Task Progress')
    assertElementText(m.container, '.lc-tp-card-pct strong', '65%')
    assertElementCount(m.container, '.lc-tp-seg', 3, 'VERIFIED, TESTED and IMPLEMENTED segments')
    assertElementCount(m.container, '.lc-tp-pill', 4)
    assert.ok(query(m.container, '.lc-tp-pill-verified').textContent?.includes('1'))
    assert.ok(query(m.container, '.lc-tp-pill-pending').textContent?.includes('1'))
    assertElementText(m.container, '.lc-tp-card-next-title', 'Implement localStorage persistence store')
    assertElementText(m.container, '.lc-tp-card-next-role', kit.t('taskProgress.role.reviewer'))
    assertElementMissing(m.container, '.lc-tp-open-btn')
    await m.unmount()
  })

  test('compact card with an empty project hides segments and actions and relays the open button', async () => {
    const store = createTaskProgressStore(null, () => 1000)
    store.createProject('Empty')
    const Card = makeTaskProgressCard(kit, store)
    let opened = 0
    const m = await mount(
      h(Card, {
        compact: true,
        onOpen: () => {
          opened += 1
        },
      }),
    )
    assert.ok(query(m.container, '.lc-tp-card').className.includes('lc-tp-card-compact'))
    assertElementText(m.container, '.lc-card-sub', 'Empty')
    assertElementCount(m.container, '.lc-tp-seg', 0)
    assertElementCount(m.container, '.lc-tp-card-next', 0)
    assertElementText(m.container, '.lc-tp-card-pct strong', '0%')
    await click(query(m.container, '.lc-tp-open-btn'))
    assert.equal(opened, 1)
    await m.unmount()
  })
})
