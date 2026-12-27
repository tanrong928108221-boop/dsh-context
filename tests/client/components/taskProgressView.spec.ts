// @vitest-environment jsdom
import assert from 'node:assert/strict'
import {act, createElement as h} from 'react'
import {describe, test} from 'vitest'
import {makeTaskProgressView} from '../../../src/client/components/taskProgressView'
import {createTaskProgressStore} from '../../../src/client/taskProgressStore'
import {TestClientCtx, asClientCtx} from '../helpers/harness'
import {assertElementCount, assertElementExists, assertElementMissing, assertElementText, click, makeKit, mount, query, queryAll, text, typeText} from '../helpers/kit'

const kit = makeKit()
const ctx = asClientCtx(new TestClientCtx())

function makeView(store: ReturnType<typeof createTaskProgressStore>) {
  return makeTaskProgressView(ctx, kit, store)
}

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value)
    select.dispatchEvent(new Event('change', {bubbles: true}))
  })
}

function inputByPlaceholder(container: ParentNode, placeholder: string): HTMLInputElement {
  const found = queryAll<HTMLInputElement>(container, 'input').find(input => input.getAttribute('placeholder') === placeholder)
  assert.ok(found !== undefined, `input not found: ${placeholder}`)
  return found
}

function buttonByText(container: ParentNode, label: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>(container, 'button').find(button => text(button).includes(label))
  assert.ok(found !== undefined, `button not found: ${label}`)
  return found
}

function taskItemByTitle(container: ParentNode, title: string): HTMLElement {
  const found = queryAll(container, '.lc-tp-task-item').find(item => text(item).includes(title))
  assert.ok(found !== undefined, `task item not found: ${title}`)
  return found
}

describe('taskProgressView', () => {
  test('full editor flow: projects, stages, actions, filters, subtasks, evidence, effort and handoffs', async () => {
    const store = createTaskProgressStore(null, () => 1000)
    const View = makeView(store)
    const m = await mount(h(View, {sessionId: 's1'}))
    assertElementText(m.container, '.lc-card-title-text', kit.t('taskProgress.title'))

    await click(buttonByText(m.container, kit.t('taskProgress.newProject')))
    await click(buttonByText(m.container, kit.t('taskProgress.create')))
    assert.equal(store.getSnapshot().projects.length, 1, 'an empty name creates nothing')
    await typeText(inputByPlaceholder(m.container, kit.t('taskProgress.projectNamePlaceholder')), 'Coverage Project')
    await typeText(inputByPlaceholder(m.container, kit.t('taskProgress.projectDescPlaceholder')), 'Coverage description')
    await click(buttonByText(m.container, kit.t('taskProgress.create')))
    assert.equal(store.getSnapshot().projects.length, 2)
    const projectSelect = query<HTMLSelectElement>(m.container, '.lc-tp-project-ctl select')
    await choose(projectSelect, 'proj-default')
    assert.equal(store.getSnapshot().activeProjectId, 'proj-default')

    await click(buttonByText(m.container, kit.t('taskProgress.resetSample')))
    assert.equal(store.getSnapshot().projects.length, 1)

    const stageRows = queryAll<HTMLButtonElement>(m.container, '.lc-tp-stage-row')
    await click(stageRows[1])
    await click(queryAll<HTMLButtonElement>(m.container, '.lc-tp-stage-row')[0])
    await click(buttonByText(m.container, kit.t('taskProgress.addStage')))
    await typeText(inputByPlaceholder(m.container, kit.t('taskProgress.addStagePlaceholder')), 'Coverage Stage')
    await click(buttonByText(m.container, kit.t('taskProgress.addStage')))
    assert.equal(store.getSnapshot().projects[0].stages.length, 4)
    assertElementCount(m.container, '.lc-tp-stage-meta', 4)

    const actionButtons = queryAll<HTMLButtonElement>(m.container, '.lc-tp-action-row button')
    assert.ok(actionButtons.length > 0)
    await click(actionButtons[0])

    const search = query<HTMLInputElement>(m.container, '.lc-fleet-search')
    await typeText(search, 'no-such-task')
    assert.ok(text(m.container).includes(kit.t('taskProgress.noTasks')))
    await typeText(query<HTMLInputElement>(m.container, '.lc-fleet-search'), '')
    const kindButtons = queryAll<HTMLButtonElement>(m.container, '.lc-kinds button')
    await click(kindButtons[2])
    await click(queryAll<HTMLButtonElement>(m.container, '.lc-kinds button')[0])

    const addTaskForm = query(m.container, '.lc-tp-add-task')
    await click(buttonByText(addTaskForm, kit.t('taskProgress.addTask')))
    await typeText(inputByPlaceholder(addTaskForm, kit.t('taskProgress.addTaskPlaceholder')), 'New coverage task')
    const addTaskSelects = queryAll<HTMLSelectElement>(addTaskForm, 'select')
    await choose(addTaskSelects[0], 'stage-qa')
    await choose(addTaskSelects[1], 'debugger')
    await typeText(query<HTMLInputElement>(addTaskForm, 'input[type="number"]'), '45')
    await click(buttonByText(addTaskForm, kit.t('taskProgress.addTask')))
    assert.ok(text(m.container).includes('New coverage task'))

    const item = taskItemByTitle(m.container, 'New coverage task')
    await click(query<HTMLButtonElement>(item, '.lc-tp-task-controls button'))
    const expanded = taskItemByTitle(m.container, 'New coverage task')
    assertElementExists(expanded, '.lc-tp-evidence-box')
    const evidenceBox = query(expanded, '.lc-tp-evidence-box')
    await click(buttonByText(evidenceBox, kit.t('taskProgress.addEvidence')))
    await typeText(inputByPlaceholder(evidenceBox, kit.t('taskProgress.evidenceLabelPlaceholder')), 'coverage evidence')
    await typeText(inputByPlaceholder(evidenceBox, kit.t('taskProgress.evidenceTargetPlaceholder')), 'tests/client/x.spec.ts')
    const evidenceSelects = queryAll<HTMLSelectElement>(evidenceBox, 'select')
    await choose(evidenceSelects[0], 'build')
    await choose(evidenceSelects[1], 'reviewer')
    await click(query<HTMLInputElement>(evidenceBox, '.lc-tp-check input[type="checkbox"]'))
    await click(buttonByText(evidenceBox, kit.t('taskProgress.addEvidence')))
    const withEvidence = taskItemByTitle(m.container, 'New coverage task')
    assertElementExists(withEvidence, '.lc-tp-evidence-row')
    assertElementText(withEvidence, '.lc-tp-ev-fail', 'FAIL')
    assertElementText(withEvidence, '.lc-tp-ev-target', 'tests/client/x.spec.ts')
    const effortInputs = queryAll<HTMLInputElement>(withEvidence, '.lc-tp-effort-row input[type="number"]')
    await typeText(effortInputs[0], '50')
    await typeText(queryAll<HTMLInputElement>(taskItemByTitle(m.container, 'New coverage task'), '.lc-tp-effort-row input[type="number"]')[1], '12')
    const rowSelects = queryAll<HTMLSelectElement>(taskItemByTitle(m.container, 'New coverage task'), '.lc-tp-task-controls select')
    await choose(rowSelects[0], 'tester')
    await choose(rowSelects[1], 'TESTED')
    await click(query<HTMLButtonElement>(taskItemByTitle(m.container, 'New coverage task'), '.lc-tp-task-controls button'))
    assertElementMissing(taskItemByTitle(m.container, 'New coverage task'), '.lc-tp-evidence-box')

    const emptyItem = taskItemByTitle(m.container, 'Verify i18n, responsive layout & coverage gate')
    await click(query<HTMLButtonElement>(emptyItem, '.lc-tp-task-controls button'))
    const expandedEmpty = taskItemByTitle(m.container, 'Verify i18n, responsive layout & coverage gate')
    assert.ok(text(query(expandedEmpty, '.lc-tp-evidence-list')).includes(kit.t('taskProgress.noEvidence')))

    const handoffCard = query(m.container, '.lc-tp-handoff-list').parentElement as HTMLElement
    await click(buttonByText(handoffCard, kit.t('taskProgress.addHandoff')))
    const handoffSelects = queryAll<HTMLSelectElement>(handoffCard, 'select')
    await choose(handoffSelects[0], 'architect')
    await choose(handoffSelects[1], 'reviewer')
    await choose(handoffSelects[2], 'task-store')
    await typeText(inputByPlaceholder(handoffCard, kit.t('taskProgress.handoffSummaryPlaceholder')), 'Coverage handoff')
    await click(buttonByText(handoffCard, kit.t('taskProgress.addHandoff')))
    assert.ok(text(query(m.container, '.lc-tp-handoff-list')).includes('Coverage handoff'))
    await m.unmount()
  })

  test('an empty project renders every empty state and keeps the description fallback', async () => {
    const store = createTaskProgressStore(null, () => 1000)
    store.createProject('Empty')
    const View = makeView(store)
    const m = await mount(h(View, {}))
    assertElementText(m.container, '.lc-card-sub', kit.t('taskProgress.subtitle'))
    assertElementCount(m.container, '.lc-tp-seg', 0)
    assertElementCount(m.container, '.lc-tp-task-item', 0)
    assert.ok(text(m.container).includes(kit.t('taskProgress.noNextActions')))
    assert.ok(text(m.container).includes(kit.t('taskProgress.noTasks')))
    assert.ok(text(m.container).includes(kit.t('taskProgress.noHandoffs')))
    await m.unmount()
  })

  test('blocked tasks offer an unblock action and a fully verified project only offers the complete action', async () => {
    const blockedStore = createTaskProgressStore(null, () => 1000)
    const blockedProject = blockedStore.createProject('Blocked Project')
    const blockedTask = blockedStore.addTask(blockedProject.id, {stageId: blockedProject.stages[0].id, title: 'Blocked task', ownerRole: 'coder', estimatedMinutes: 20})
    assert.ok(blockedTask !== null)
    blockedStore.updateTaskStatus(blockedProject.id, blockedTask.id, 'BLOCKED')
    const BlockedView = makeView(blockedStore)
    const m1 = await mount(h(BlockedView, {}))
    assertElementExists(m1.container, '.lc-tp-seg-blocked')
    assertElementText(m1.container, '.lc-tp-action-kind', kit.t('taskProgress.action.unblock'))
    await click(query(m1.container, '.lc-tp-action-row button'))
    const blockedSnapshot = blockedStore.getSnapshot()
    const activeBlocked = blockedSnapshot.projects.find(project => project.id === blockedSnapshot.activeProjectId)
    assert.equal(activeBlocked?.tasks[0].status, 'IN_PROGRESS')
    await m1.unmount()

    const verifiedStore = createTaskProgressStore(null, () => 1000)
    const verifiedProject = verifiedStore.createProject('Verified Project')
    const verifiedTask = verifiedStore.addTask(verifiedProject.id, {stageId: verifiedProject.stages[0].id, title: 'Done task', ownerRole: 'coder', estimatedMinutes: 10})
    assert.ok(verifiedTask !== null)
    verifiedStore.updateTaskStatus(verifiedProject.id, verifiedTask.id, 'VERIFIED')
    const VerifiedView = makeView(verifiedStore)
    const m2 = await mount(h(VerifiedView, {}))
    assertElementCount(m2.container, '.lc-tp-action-row', 1)
    assertElementCount(m2.container, '.lc-tp-action-row button', 0)
    assertElementText(m2.container, '.lc-tp-action-kind', kit.t('taskProgress.action.complete'))
    await m2.unmount()
  })
})
