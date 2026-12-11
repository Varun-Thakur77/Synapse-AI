import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.CLUB_DB = ':memory:'

const { askAssistant, createTask, deleteTask } = await import('../src/planner.mjs')
const { actorFor } = await import('../src/auth.mjs')

const riya = { id: 'riya', name: 'Riya', role: 'Secretary' }

test('Logged-out request fails authentication with 401', () => {
  assert.throws(
    () => actorFor({ headers: {} }),
    err => err.status === 401
  )
})

test('Assistant answers risk question with blocked/unassigned/overdue tasks and days left', () => {
  const res = askAssistant('build-day', riya, 'risk', '2026-12-24')
  assert.ok(res.answer.some(line => /2 days until event day/i.test(line)))
  assert.ok(res.items.some(i => i.id === 'build-day-01' && /Blocked/i.test(i.reason)))
  assert.ok(res.items.some(i => i.id === 'build-day-05' && /Overdue/i.test(i.reason)))
})

test('Assistant answers review question with submitted tasks and owners', () => {
  const res = askAssistant('build-day', riya, 'What needs review?', '2026-12-11')
  assert.ok(res.answer[0].includes('5 tasks awaiting review'))
  assert.equal(res.items.length, 5)
  assert.ok(res.items.some(i => i.id === 'build-day-02' && /Meera/i.test(i.reason)))
})

test('Assistant answers today question with 3-5 prioritized tasks', () => {
  const res = askAssistant('build-day', riya, 'today', '2026-12-11')
  assert.ok(res.items.length >= 3 && res.items.length <= 5)
  assert.equal(res.items[0].id, 'build-day-01')
  assert.match(res.items[0].reason, /Blocked essential/i)
})

test('Assistant answers workload question sorted by highest active count first', () => {
  const res = askAssistant('canva', riya, 'Who is overloaded?', '2026-12-11')
  assert.match(res.answer[0], /^Aditi: 2 active tasks/)
  assert.ok(res.items.every(i => /Aditi/.test(i.reason)))
})

test('Assistant returns supported suggestions for unknown questions', () => {
  const res = askAssistant('build-day', riya, 'Tell me a joke', '2026-12-11')
  assert.equal(res.items.length, 0)
  assert.ok(res.answer[0].includes('Try one of these questions'))
  assert.deepEqual(res.suggestions, ['risk', 'review', 'today', 'workload'])
})

test('Assistant excludes soft-deleted tasks', () => {
  const after = createTask('canva', riya, {
    title: 'Temporary deleted risk task',
    due: '2026-12-10',
    essential: true,
    ownerId: null
  })
  const created = after.tasks.find(t => t.title === 'Temporary deleted risk task')
  deleteTask(riya, created.id, 'Not needed')

  const res = askAssistant('canva', riya, 'risk', '2026-12-11')
  assert.ok(!res.items.some(i => i.id === created.id))
})

test('UI has Planning assistant label, 4 prompt buttons, answer container, and data note', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  assert.ok(html.includes('>Planning assistant</button>'))
  assert.ok(html.includes('data-prompt="risk"'))
  assert.ok(html.includes('data-prompt="review"'))
  assert.ok(html.includes('data-prompt="today"'))
  assert.ok(html.includes('data-prompt="workload"'))
  assert.ok(html.includes("Based on this event's task data."))
  assert.ok(!js.includes('connected yet'))
})

