import test from 'node:test'
import assert from 'node:assert/strict'

process.env.CLUB_DB = ':memory:'

const { assignTask, createTask, reviewTask } = await import('../src/planner.mjs')

const riya = { id: 'riya', name: 'Riya', role: 'Secretary' }
const ananya = { id: 'ananya', name: 'Ananya', role: 'Event lead' }
const aditi = { id: 'aditi', name: 'Aditi', role: 'Operations' }

test('createTask accepts optional valid ownerId and logs assignment', () => {
  const after = createTask('canva', riya, {
    title: 'Arrange extension cords',
    due: '2026-12-29',
    essential: false,
    ownerId: 'aditi'
  })
  const created = after.tasks.find(t => t.title === 'Arrange extension cords')
  assert.equal(created.owner_id, 'aditi')
  assert.equal(after.activity[0].action, 'assigned')
  assert.equal(after.activity[0].note, 'Assigned to Aditi')
})

test('createTask rejects unknown ownerId with 400', () => {
  assert.throws(
    () => createTask('canva', riya, {
      title: 'Bad owner task',
      due: '2026-12-29',
      essential: false,
      ownerId: 'nobody-here'
    }),
    err => err.status === 400
  )
})

test('Non-manager cannot assign or reassign a task (403)', () => {
  assert.throws(
    () => assignTask(aditi, 'canva-09', 'aditi'),
    err => err.status === 403
  )
})

test('Manager can assign, reassign, and unassign an open task', () => {
  // canva-09 ("Print practice briefs") starts unassigned and open
  const assigned = assignTask(riya, 'canva-09', 'rohan')
  assert.equal(assigned.tasks.find(t => t.id === 'canva-09').owner_id, 'rohan')
  assert.equal(assigned.activity[0].action, 'assigned')
  assert.equal(assigned.activity[0].note, 'Assigned to Rohan')

  const reassigned = assignTask(ananya, 'canva-09', 'meera')
  assert.equal(reassigned.tasks.find(t => t.id === 'canva-09').owner_id, 'meera')
  assert.equal(reassigned.activity[0].action, 'reassigned')
  assert.equal(reassigned.activity[0].note, 'Assigned to Meera')

  const unassigned = assignTask(riya, 'canva-09', '')
  assert.equal(unassigned.tasks.find(t => t.id === 'canva-09').owner_id, null)
  assert.equal(unassigned.activity[0].action, 'unassigned')
})

test('Cannot reassign submitted or approved tasks (409), but can reassign changes_requested', () => {
  // build-day-02 is 'submitted', build-day-07 is 'approved'
  assert.throws(
    () => assignTask(riya, 'build-day-02', 'aditi'),
    err => err.status === 409
  )
  assert.throws(
    () => assignTask(riya, 'build-day-07', 'aditi'),
    err => err.status === 409
  )

  // Move build-day-02 to changes_requested, then reassign
  reviewTask('build-day-02', ananya, { decision: 'changes', feedback: 'Need updated link.' })
  const reassigned = assignTask(riya, 'build-day-02', 'aditi')
  assert.equal(reassigned.tasks.find(t => t.id === 'build-day-02').owner_id, 'aditi')
})
