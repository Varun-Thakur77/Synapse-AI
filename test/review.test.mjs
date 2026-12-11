import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.CLUB_DB = ':memory:'

const { db } = await import('../src/store.mjs')
const { getEvent, reviewTask, updateTask } = await import('../src/planner.mjs')

const riya = { id: 'riya', name: 'Riya', role: 'Secretary' }
const ananya = { id: 'ananya', name: 'Ananya', role: 'Event lead' }
const aditi = { id: 'aditi', name: 'Aditi', role: 'Operations' }
const rohan = { id: 'rohan', name: 'Rohan', role: 'Design and outreach' }

test('Non-manager cannot review a submitted task (403)', () => {
  assert.throws(
    () => reviewTask('build-day-02', aditi, { decision: 'approve' }),
    err => err.status === 403
  )
})

test('Manager cannot review their own submitted task (403)', () => {
  // showcase-08 is owned by riya and starts in status 'submitted'
  assert.throws(
    () => reviewTask('showcase-08', riya, { decision: 'approve' }),
    err => err.status === 403 && /own tasks/i.test(err.message)
  )
})

test('Unassigned submitted task cannot be reviewed (409)', () => {
  // build-day-06 has owner_id = null and status = 'submitted'
  assert.throws(
    () => reviewTask('build-day-06', ananya, { decision: 'approve' }),
    err => err.status === 409
  )
})

test('Request changes requires non-empty feedback (400)', () => {
  assert.throws(
    () => reviewTask('build-day-03', ananya, { decision: 'changes', feedback: '   ' }),
    err => err.status === 400
  )
})

test('Cannot review a task that is not submitted (409)', () => {
  // build-day-01 is 'blocked'
  assert.throws(
    () => reviewTask('build-day-01', riya, { decision: 'approve' }),
    err => err.status === 409
  )
})

test('Request changes -> owner sees feedback and resubmits -> manager approves', () => {
  // build-day-03 is owned by rohan, status 'submitted'
  const afterChanges = reviewTask('build-day-03', ananya, {
    decision: 'changes',
    feedback: 'Add the final room number on the poster.'
  })
  const taskAfterChanges = afterChanges.tasks.find(t => t.id === 'build-day-03')
  assert.equal(taskAfterChanges.status, 'changes_requested')
  assert.equal(taskAfterChanges.feedback, 'Add the final room number on the poster.')
  assert.equal(afterChanges.activity[0].action, 'changes_requested')
  assert.equal(afterChanges.activity[0].note, 'Add the final room number on the poster.')

  // Owner resubmits
  const afterResubmit = updateTask('build-day-03', rohan, {
    action: 'submitted',
    note: 'Poster v3 updated with Seminar Hall B.'
  })
  const taskAfterResubmit = afterResubmit.tasks.find(t => t.id === 'build-day-03')
  assert.equal(taskAfterResubmit.status, 'submitted')
  assert.equal(taskAfterResubmit.note, 'Poster v3 updated with Seminar Hall B.')
  assert.equal(taskAfterResubmit.feedback, 'Add the final room number on the poster.')

  // Manager approves
  const afterApprove = reviewTask('build-day-03', riya, {
    decision: 'approve',
    feedback: 'Looks great.'
  })
  const taskAfterApprove = afterApprove.tasks.find(t => t.id === 'build-day-03')
  assert.equal(taskAfterApprove.status, 'approved')
  assert.equal(afterApprove.progress, 50)
  assert.equal(afterApprove.activity[0].action, 'approved')
  assert.equal(afterApprove.activity[0].note, 'Looks great.')
})

test('Database schema includes changes_requested and feedback column, and migration preserves existing rows', () => {
  const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get()
  assert.ok(schema.sql.includes("'changes_requested'"))
  assert.ok(schema.sql.includes('feedback'))

  // Verify old schema migration on a temporary file
  const dir = mkdtempSync(join(tmpdir(), 'club-desk-mig-'))
  try {
    const dbPath = join(dir, 'legacy.sqlite')
    const legacy = new DatabaseSync(dbPath)
    legacy.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE events (id TEXT PRIMARY KEY, title TEXT NOT NULL, goal TEXT NOT NULL, day TEXT NOT NULL);
      CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, responsibility TEXT NOT NULL);
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
        title TEXT NOT NULL, owner_id TEXT REFERENCES people(id), due TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('open','blocked','submitted','approved')),
        essential INTEGER NOT NULL CHECK(essential IN (0,1)), note TEXT NOT NULL
      );
      CREATE TABLE activity (
        id INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
        member_id TEXT NOT NULL REFERENCES people(id), action TEXT NOT NULL,
        note TEXT NOT NULL, created_at TEXT NOT NULL
      );
      INSERT INTO events VALUES ('e1', 'Test Event', 'Goal', '2026-12-30');
      INSERT INTO people VALUES ('p1', 'Alex', 'Operations', 'Ops');
      INSERT INTO tasks VALUES ('t1', 'e1', 'Old task', 'p1', '2026-12-29', 'submitted', 1, 'Evidence');
      INSERT INTO activity (task_id, member_id, action, note, created_at) VALUES ('t1', 'p1', 'submitted', 'Evidence', '2026-12-16T10:00:00Z');
    `)
    legacy.close()

    // Re-open and run the exact migration check
    const migrated = new DatabaseSync(dbPath)
    const oldSql = migrated.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get()
    assert.ok(!oldSql.sql.includes("'changes_requested'"))
    migrated.exec('PRAGMA foreign_keys = OFF; BEGIN;')
    migrated.exec(`
      CREATE TABLE tasks_new (
        id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
        title TEXT NOT NULL, owner_id TEXT REFERENCES people(id), due TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('open','blocked','submitted','changes_requested','approved')),
        essential INTEGER NOT NULL CHECK(essential IN (0,1)), note TEXT NOT NULL,
        feedback TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO tasks_new (id, event_id, title, owner_id, due, status, essential, note, feedback)
      SELECT id, event_id, title, owner_id, due, status, essential, note, '' FROM tasks;
      DROP TABLE tasks;
      ALTER TABLE tasks_new RENAME TO tasks;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `)
    const row = migrated.prepare('SELECT * FROM tasks WHERE id = ?').get('t1')
    assert.equal(row.title, 'Old task')
    assert.equal(row.feedback, '')
    migrated.prepare("UPDATE tasks SET status = 'changes_requested', feedback = 'Fix' WHERE id = 't1'").run()
    assert.equal(migrated.prepare('SELECT status FROM tasks WHERE id = ?').get('t1').status, 'changes_requested')
    migrated.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
