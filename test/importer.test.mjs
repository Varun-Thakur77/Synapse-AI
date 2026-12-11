import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { draftsFromNotes, SAMPLE_NOTES } from '../public/notes.js'

const people = [
  { id: 'ananya', name: 'Ananya' },
  { id: 'aditi', name: 'Aditi' },
  { id: 'meera', name: 'Meera' },
  { id: 'rohan', name: 'Rohan' },
  { id: 'dev', name: 'Dev' },
  { id: 'riya', name: 'Riya' }
]

const buildDay = { id: 'build-day', title: 'Winter Build Day', day: '2026-12-26' }

test('draftsFromNotes extracts drafts, matches owners, parses dates, and skips non-task lines', () => {
  const { drafts, skipped } = draftsFromNotes(SAMPLE_NOTES, {
    event: buildDay,
    people,
    tasks: []
  })
  assert.ok(drafts.length >= 4)
  assert.ok(skipped.some(line => line.includes('60 seats')))

  const poster = drafts.find(d => /poster/i.test(d.title))
  assert.ok(poster)
  assert.equal(poster.ownerId, 'rohan')
  assert.equal(poster.due, '2026-12-21')

  const review = drafts.find(d => /registration form/i.test(d.title))
  assert.ok(review)
  assert.equal(review.ownerId, 'ananya')
})

test('draftsFromNotes detects essential keywords (must, essential, critical, venue, required)', () => {
  const notes = [
    'Aditi must confirm the venue by Dec 20.',
    'Rohan will print flyers by Dec 22.'
  ].join(' ')
  const { drafts } = draftsFromNotes(notes, { event: buildDay, people, tasks: [] })
  assert.equal(drafts.length, 2)
  assert.equal(drafts[0].essential, true)
  assert.equal(drafts[0].ownerId, 'aditi')
  assert.equal(drafts[1].essential, false)
  assert.equal(drafts[1].ownerId, 'rohan')
})

test('draftsFromNotes returns 0 drafts for empty or whitespace-only notes', () => {
  assert.deepEqual(draftsFromNotes('', { event: buildDay, people }), { drafts: [], skipped: [] })
  assert.deepEqual(draftsFromNotes('   \n  ', { event: buildDay, people }), { drafts: [], skipped: [] })
})

test('draftsFromNotes returns 0 drafts for random non-task text', () => {
  const result = draftsFromNotes('Hello kaise ho sab', { event: buildDay, people, tasks: [] })
  assert.equal(result.drafts.length, 0)
  assert.deepEqual(result.skipped, ['Hello kaise ho sab'])
})

test('Unassigned essential draft can be created via createTask and empty due returns 400', async () => {
  process.env.CLUB_DB = ':memory:'
  const { createTask } = await import('../src/planner.mjs')
  const riya = { id: 'riya', name: 'Riya', role: 'Secretary' }

  // Unassigned essential task succeeds with owner_id = null
  const after = createTask('build-day', riya, {
    title: 'Check accessibility',
    due: '2026-12-26',
    essential: true,
    ownerId: null
  })
  const created = after.tasks.find(t => t.title === 'Check accessibility' && t.essential === 1)
  assert.ok(created)
  assert.equal(created.owner_id, null)
  assert.equal(after.status, 'At risk')

  // Empty due date fails with 400
  assert.throws(
    () => createTask('build-day', riya, {
      title: 'Missing date task',
      due: '',
      essential: false,
      ownerId: null
    }),
    err => err.status === 400
  )
})

test('public/index.html contains all notes importer elements', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  for (const id of ['import-notes', 'notes-dialog', 'notes-form', 'notes-text', 'close-notes', 'notes-status', 'draft-list']) {
    assert.ok(html.includes(`id="${id}"`), `Missing id="${id}" in public/index.html`)
  }
})
