import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dataDirectory = new URL('../data/', import.meta.url)
mkdirSync(dataDirectory, { recursive: true })
const databasePath = process.env.CLUB_DB || fileURLToPath(new URL('club.sqlite', dataDirectory))
export const db = new DatabaseSync(databasePath)
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, goal TEXT NOT NULL, day TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, responsibility TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
    title TEXT NOT NULL, owner_id TEXT REFERENCES people(id), due TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('open','blocked','submitted','changes_requested','approved')),
    essential INTEGER NOT NULL CHECK(essential IN (0,1)), note TEXT NOT NULL,
    feedback TEXT NOT NULL DEFAULT '',
    deleted_at TEXT,
    deleted_by TEXT REFERENCES people(id)
  );
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
    member_id TEXT NOT NULL REFERENCES people(id), action TEXT NOT NULL,
    note TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tasks_by_event ON tasks(event_id);
  CREATE INDEX IF NOT EXISTS activity_by_task ON activity(task_id);
`)

export function transaction(work) {
  db.exec('BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const taskSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get()
if (taskSchema && (!taskSchema.sql.includes("'changes_requested'") || !taskSchema.sql.includes('feedback'))) {
  const columns = db.prepare('PRAGMA table_info(tasks)').all().map(col => col.name)
  const feedbackExpr = columns.includes('feedback') ? 'feedback' : "''"
  const deletedAtExpr = columns.includes('deleted_at') ? 'deleted_at' : 'NULL'
  const deletedByExpr = columns.includes('deleted_by') ? 'deleted_by' : 'NULL'
  db.exec('PRAGMA foreign_keys = OFF;')
  try {
    transaction(() => {
      db.exec(`
        CREATE TABLE tasks_new (
          id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id),
          title TEXT NOT NULL, owner_id TEXT REFERENCES people(id), due TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('open','blocked','submitted','changes_requested','approved')),
          essential INTEGER NOT NULL CHECK(essential IN (0,1)), note TEXT NOT NULL,
          feedback TEXT NOT NULL DEFAULT '',
          deleted_at TEXT,
          deleted_by TEXT REFERENCES people(id)
        );
        INSERT INTO tasks_new (id, event_id, title, owner_id, due, status, essential, note, feedback, deleted_at, deleted_by)
        SELECT id, event_id, title, owner_id, due, status, essential, note, ${feedbackExpr}, ${deletedAtExpr}, ${deletedByExpr} FROM tasks;
        DROP TABLE tasks;
        ALTER TABLE tasks_new RENAME TO tasks;
        CREATE INDEX IF NOT EXISTS tasks_by_event ON tasks(event_id);
      `)
    })
  } finally {
    db.exec('PRAGMA foreign_keys = ON;')
  }
}

const taskCols = db.prepare('PRAGMA table_info(tasks)').all().map(col => col.name)
if (!taskCols.includes('deleted_at')) db.exec('ALTER TABLE tasks ADD COLUMN deleted_at TEXT;')
if (!taskCols.includes('deleted_by')) db.exec('ALTER TABLE tasks ADD COLUMN deleted_by TEXT REFERENCES people(id);')

if (!db.prepare('SELECT 1 FROM events LIMIT 1').get()) {
  const fixture = process.env.CLUB_FIXTURE || new URL('../fixtures/club.json', import.meta.url)
  const { people, events } = JSON.parse(readFileSync(fixture, 'utf8'))
  const insertEvent = db.prepare('INSERT INTO events VALUES (?,?,?,?)')
  const insertPerson = db.prepare('INSERT INTO people VALUES (?,?,?,?)')
  const insertTask = db.prepare('INSERT INTO tasks (id, event_id, title, owner_id, due, status, essential, note) VALUES (?,?,?,?,?,?,?,?)')
  const insertActivity = db.prepare('INSERT INTO activity (task_id, member_id, action, note, created_at) VALUES (?,?,?,?,?)')
  transaction(() => {
    for (const person of people) {
      insertPerson.run(person.id, person.name, person.role, person.responsibility)
    }
    for (const event of events) {
      insertEvent.run(event.id, event.title, event.goal, event.day)
      for (const task of event.tasks) {
        insertTask.run(task.id, event.id, task.title, task.ownerId, task.due, task.status, Number(task.essential), task.note)
        if (task.ownerId && task.note) {
          const recordedAt = task.id === 'build-day-01' ? '2026-12-16T18:45:00.000Z' : '2026-12-16T10:00:00+05:30'
          insertActivity.run(task.id, task.ownerId, 'imported', task.note, recordedAt)
        }
      }
    }
  })
}

// Older copies of the board had a lead but no secretary account.
db.prepare("INSERT OR IGNORE INTO people VALUES ('riya', 'Riya', 'Secretary', 'Coordinates the club calendar and follows up on decisions.')").run()
