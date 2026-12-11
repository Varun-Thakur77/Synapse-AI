import test from 'node:test'
import assert from 'node:assert/strict'

process.env.CLUB_DB = ':memory:'

const { db } = await import('../src/store.mjs')
const { deleteTask, getEvent, listEvents } = await import('../src/planner.mjs')

const riya = { id: 'riya', name: 'Riya', role: 'Secretary' }
const ananya = { id: 'ananya', name: 'Ananya', role: 'Event lead' }
const aditi = { id: 'aditi', name: 'Aditi', role: 'Operations' }

test('Non-manager cannot delete a task (403)', () => {
  assert.throws(
    () => deleteTask(aditi, 'canva-09', 'Duplicate'),
    err => err.status === 403
  )
})

test('Deleting unknown task returns 404', () => {
  assert.throws(
    () => deleteTask(riya, 'no-such-task', ''),
    err => err.status === 404
  )
})

test('Deleting an approved task returns 409', () => {
  // build-day-07 is 'approved'
  assert.throws(
    () => deleteTask(ananya, 'build-day-07', 'Oops'),
    err => err.status === 409
  )
})

test('Manager soft-deletes a task, excludes it from counts/readiness, logs activity, and blocks re-delete (409)', () => {
  const before = getEvent('build-day')
  assert.equal(before.tasks.length, 10)
  assert.equal(before.progress, 40)
  assert.equal(before.status, 'At risk')

  // Delete blocked essential task build-day-01
  const after = deleteTask(riya, 'build-day-01', 'Created by mistake')
  assert.equal(after.tasks.length, 9)
  assert.ok(!after.tasks.some(t => t.id === 'build-day-01'))
  assert.equal(after.progress, 44)
  assert.equal(after.status, 'In planning')

  // listEvents task_count excludes deleted task
  const buildDaySummary = listEvents().find(e => e.id === 'build-day')
  assert.equal(buildDaySummary.task_count, 9)

  // Activity includes 'deleted' with optional reason
  assert.equal(after.activity[0].action, 'deleted')
  assert.equal(after.activity[0].note, 'Created by mistake')

  // DB row is preserved with UTC ISO deleted_at and deleted_by
  const row = db.prepare('SELECT deleted_at, deleted_by FROM tasks WHERE id = ?').get('build-day-01')
  assert.match(row.deleted_at, /^\d{4}-\d{2}-\d{2}T.*Z$/)
  assert.equal(row.deleted_by, 'riya')

  // Deleting again returns 409
  assert.throws(
    () => deleteTask(ananya, 'build-day-01', 'Again'),
    err => err.status === 409
  )
})
