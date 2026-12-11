import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.CLUB_DB = ':memory:'

const { buildProgress, buildReadiness, createEvent, getEvent } = await import('../src/planner.mjs')

test('buildProgress counts only approved tasks, not submitted, blocked, open, or changes_requested', () => {
  const tasks = [
    { status: 'approved', essential: 1, owner_id: 'a', due: '2026-12-20' },
    { status: 'submitted', essential: 1, owner_id: 'b', due: '2026-12-20' },
    { status: 'changes_requested', essential: 0, owner_id: 'e', due: '2026-12-20' },
    { status: 'open', essential: 0, owner_id: 'c', due: '2026-12-20' },
    { status: 'blocked', essential: 0, owner_id: 'd', due: '2026-12-20' }
  ]
  assert.equal(buildProgress(tasks), 20)
})

test('buildReadiness handles zero-task events safely', () => {
  const result = buildReadiness([], '2026-12-11')
  assert.deepEqual(result, {
    progress: 0,
    status: 'In planning',
    reason: 'No tasks added yet.'
  })
})

test('buildReadiness marks At risk when an essential task is blocked', () => {
  const tasks = [
    { status: 'blocked', essential: 1, owner_id: 'aditi', due: '2026-12-25' },
    { status: 'approved', essential: 0, owner_id: 'ananya', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.progress, 50)
  assert.equal(result.status, 'At risk')
  assert.equal(result.reason, '1 of 2 approved. 1 essential task blocked.')
})

test('buildReadiness marks At risk when an essential task is unassigned', () => {
  const tasks = [
    { status: 'open', essential: 1, owner_id: null, due: '2026-12-25' },
    { status: 'approved', essential: 0, owner_id: 'ananya', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.status, 'At risk')
  assert.equal(result.reason, '1 of 2 approved. 1 essential task unassigned.')
})

test('buildReadiness marks At risk when an essential task is overdue and unapproved', () => {
  const tasks = [
    { status: 'submitted', essential: 1, owner_id: 'dev', due: '2026-12-10' },
    { status: 'approved', essential: 0, owner_id: 'ananya', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.status, 'At risk')
  assert.equal(result.reason, '1 of 2 approved. 1 essential task overdue.')
})

test('buildReadiness marks Ready when all essential tasks are approved and none are blocked', () => {
  const tasks = [
    { status: 'approved', essential: 1, owner_id: 'aditi', due: '2026-12-25' },
    { status: 'open', essential: 0, owner_id: 'meera', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.progress, 50)
  assert.equal(result.status, 'Ready')
  assert.equal(result.reason, '1 of 2 approved. All essential tasks approved.')
})

test('buildReadiness marks In planning when essential tasks are awaiting sign-off', () => {
  const tasks = [
    { status: 'submitted', essential: 1, owner_id: 'aditi', due: '2026-12-25' },
    { status: 'approved', essential: 0, owner_id: 'meera', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.progress, 50)
  assert.equal(result.status, 'In planning')
  assert.equal(result.reason, '1 of 2 approved. 1 essential task not yet approved.')
})

test('buildReadiness marks Ready with 100% when all tasks are approved', () => {
  const tasks = [
    { status: 'approved', essential: 1, owner_id: 'aditi', due: '2026-12-25' },
    { status: 'approved', essential: 0, owner_id: 'meera', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.progress, 100)
  assert.equal(result.status, 'Ready')
  assert.equal(result.reason, '2 of 2 approved. All tasks approved.')
})

test('buildReadiness keeps In planning when non-essential task is blocked even if essential tasks are approved', () => {
  const tasks = [
    { status: 'approved', essential: 1, owner_id: 'aditi', due: '2026-12-25' },
    { status: 'blocked', essential: 0, owner_id: 'meera', due: '2026-12-25' }
  ]
  const result = buildReadiness(tasks, '2026-12-11')
  assert.equal(result.progress, 50)
  assert.equal(result.status, 'In planning')
  assert.equal(result.reason, '1 of 2 approved. 1 task blocked.')
})

test('Zero-task created event returns 0% In planning safely via getEvent', () => {
  const created = createEvent({ id: 'riya', role: 'Secretary' }, {
    title: 'Orientation', goal: 'Welcome new members', day: '2027-02-10'
  })
  assert.equal(created.progress, 0)
  assert.equal(created.status, 'In planning')
  assert.equal(created.reason, 'No tasks added yet.')
})

test('Winter Build Day returns 40% At risk with reason', () => {
  const data = getEvent('build-day')
  assert.equal(data.progress, 40)
  assert.equal(data.status, 'At risk')
  assert.equal(data.reason, '4 of 10 approved. 1 essential task blocked.')
})

test('Canva Workshop and Project Showcase return accurate readiness', () => {
  const canva = getEvent('canva')
  assert.equal(canva.progress, 20)
  assert.equal(canva.status, 'At risk')
  assert.equal(canva.reason, '2 of 10 approved. 1 essential task blocked.')

  const showcase = getEvent('showcase')
  assert.equal(showcase.progress, 10)
  assert.equal(showcase.status, 'At risk')
  assert.equal(showcase.reason, '1 of 10 approved. 1 essential task blocked.')
})

test('public/app.js core DOM IDs exist in public/index.html and style.css defines At risk styling', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8')

  const requiredIds = [
    'login', 'workspace', 'event-board', 'event-status', 'progress',
    'progress-bar', 'readiness-reason', 'approved', 'review', 'blocked',
    'activity', 'tasks', 'editor', 'assistant'
  ]
  for (const id of requiredIds) {
    assert.ok(html.includes(`id="${id}"`), `Missing id="${id}" in index.html`)
  }
  assert.ok(js.includes("timeZone: 'Asia/Kolkata'"))
  assert.ok(js.includes("status === 'At risk' ? 'blocked'"))
  assert.ok(css.includes('.pill.blocked'))
  assert.ok(css.includes('#readiness-reason'))
})

test('Activity timestamp converts 2026-12-16T18:45:00.000Z to 17 Dec 2026 in Asia/Kolkata while date-only stays 26 Dec 2026 in UTC', () => {
  const dayFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  const activityTimeFormat = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata'
  })
  assert.equal(dayFormat.format(new Date('2026-12-26')), '26 Dec 2026')
  const formattedActivity = activityTimeFormat.format(new Date('2026-12-16T18:45:00.000Z'))
  assert.match(formattedActivity, /^17 Dec 2026/)
})
