// @vitest-environment jsdom
import assert from 'node:assert/strict'
import {describe, test} from 'vitest'
import {click, query} from '../helpers/kit'
import {mountRich} from './contextViewHarness'

describe('ContextView task progress entry', () => {
  test('the embedded progress card opens the Task Progress tab', async () => {
    const tab = document.createElement('button')
    tab.setAttribute('role', 'tab')
    tab.textContent = 'Task Progress'
    let clicks = 0
    tab.addEventListener('click', () => {
      clicks += 1
    })
    document.body.appendChild(tab)
    const m = await mountRich('sv-tp')
    try {
      await click(query(m.container, '.lc-tp-open-btn'))
      assert.equal(clicks, 1)
    } finally {
      tab.remove()
      await m.unmount()
    }
  })
})
