import { randomUUID } from 'node:crypto'
import { db, transaction } from './store.mjs'

export class PlannerError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export const manages = actor => ['Secretary', 'Event lead'].includes(actor.role)
const taskById = db.prepare('SELECT * FROM tasks WHERE id = ?')
const eventById = db.prepare('SELECT * FROM events WHERE id = ?')

export function listEvents() {
  return db.prepare(`
    SELECT events.*, count(tasks.id) AS task_count FROM events
    LEFT JOIN tasks ON events.id = tasks.event_id AND tasks.deleted_at IS NULL
    GROUP BY events.id ORDER BY events.day, events.title
  `).all()
}

function todayInKolkata() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
}

function plural(count, word) {
  return count + ' ' + word + (count === 1 ? '' : 's')
}

export function buildProgress(tasks) {
  const approved = tasks.filter(task => task.status === 'approved').length
  return tasks.length ? Math.round(approved / tasks.length * 100) : 0
}

export function buildReadiness(tasks, today = todayInKolkata()) {
  if (!tasks.length) {
    return { progress: 0, status: 'In planning', reason: 'No tasks added yet.' }
  }
  const progress = buildProgress(tasks)
  const approvedCount = tasks.filter(task => task.status === 'approved').length
  const essential = tasks.filter(task => Boolean(task.essential))
  const blockedEssential = essential.filter(task => task.status === 'blocked').length
  const unassignedEssential = essential.filter(task => !task.owner_id).length
  const overdueEssential = essential.filter(task => task.due < today && task.status !== 'approved').length
  const blockedAny = tasks.filter(task => task.status === 'blocked').length
  const unapprovedEssential = essential.filter(task => task.status !== 'approved').length

  const issues = []
  if (blockedEssential) issues.push(plural(blockedEssential, 'essential task') + ' blocked')
  if (unassignedEssential) issues.push(plural(unassignedEssential, 'essential task') + ' unassigned')
  if (overdueEssential) issues.push(plural(overdueEssential, 'essential task') + ' overdue')

  let status = 'In planning'
  if (issues.length) {
    status = 'At risk'
  } else if (!unapprovedEssential && !blockedAny) {
    status = 'Ready'
  }

  const base = approvedCount + ' of ' + tasks.length + ' approved.'
  if (status === 'At risk') {
    return { progress, status, reason: base + ' ' + issues.join(', ') + '.' }
  }
  if (status === 'Ready') {
    const detail = approvedCount === tasks.length
      ? 'All tasks approved.'
      : essential.length ? 'All essential tasks approved.' : 'All tasks on track.'
    return { progress, status, reason: base + ' ' + detail }
  }
  const notes = []
  if (blockedAny) notes.push(plural(blockedAny, 'task') + ' blocked')
  if (unapprovedEssential) notes.push(plural(unapprovedEssential, 'essential task') + ' not yet approved')
  return {
    progress,
    status,
    reason: notes.length ? base + ' ' + notes.join(', ') + '.' : base
  }
}

export function getEvent(id) {
  const event = eventById.get(id)
  if (!event) throw new PlannerError(404, 'Event not found.')
  const people = db.prepare('SELECT * FROM people ORDER BY name').all()
  const tasks = db.prepare('SELECT * FROM tasks WHERE event_id = ? AND deleted_at IS NULL ORDER BY due, title').all(id)
  const activity = db.prepare(`
    SELECT activity.*, people.name, tasks.title FROM activity
    JOIN people ON people.id = activity.member_id JOIN tasks ON tasks.id = activity.task_id
    WHERE tasks.event_id = ? ORDER BY activity.id DESC
  `).all(id)
  const { progress, status, reason } = buildReadiness(tasks)
  return { event, people, tasks, activity, progress, status, reason }
}

function requireManager(actor) {
  if (!manages(actor)) throw new PlannerError(403, 'This action requires a secretary or event lead.')
}

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new PlannerError(400, label + ' must be 1–' + max + ' characters.')
  }
  return value.trim()
}

function optionalText(value, label, max) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new PlannerError(400, label + ' must be text.')
  const trimmed = value.trim()
  if (trimmed.length > max) throw new PlannerError(400, label + ' must be at most ' + max + ' characters.')
  return trimmed
}

function dayValue(day) {
  const date = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day)
  if (!date || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== day) {
    throw new PlannerError(400, 'Enter a valid date.')
  }
  return day
}

function log(taskId, actor, action, note) {
  db.prepare('INSERT INTO activity (task_id, member_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(taskId, actor.id, action, note, new Date().toISOString())
}

export function createEvent(actor, { title, goal, day } = {}) {
  requireManager(actor)
  const id = randomUUID()
  db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)').run(
    id, requiredText(title, 'Event name', 90), requiredText(goal, 'Event goal', 280), dayValue(day)
  )
  return getEvent(id)
}

const personById = db.prepare('SELECT id, name FROM people WHERE id = ?')

function resolveOwner(ownerId) {
  if (ownerId === undefined || ownerId === null || ownerId === '') return null
  if (typeof ownerId !== 'string' || !ownerId.trim()) {
    throw new PlannerError(400, 'Choose a valid team member.')
  }
  const person = personById.get(ownerId.trim())
  if (!person) throw new PlannerError(400, 'Choose a valid team member.')
  return person
}

export function createTask(eventId, actor, { title, due, essential, ownerId } = {}) {
  requireManager(actor)
  if (!eventById.get(eventId)) throw new PlannerError(404, 'Event not found.')
  if (typeof essential !== 'boolean') throw new PlannerError(400, 'Specify whether the task is essential.')
  const owner = resolveOwner(ownerId)
  const id = randomUUID()
  return transaction(() => {
    db.prepare("INSERT INTO tasks (id, event_id, title, owner_id, due, status, essential, note) VALUES (?, ?, ?, ?, ?, 'open', ?, '')").run(
      id, eventId, requiredText(title, 'Task name', 120), owner ? owner.id : null, dayValue(due), Number(essential)
    )
    log(id, actor, 'created', '')
    if (owner) log(id, actor, 'assigned', 'Assigned to ' + owner.name)
    return getEvent(eventId)
  })
}

export function assignTask(actor, taskId, ownerId) {
  requireManager(actor)
  return transaction(() => {
    const task = taskById.get(taskId)
    if (!task || task.deleted_at) throw new PlannerError(404, 'Task not found.')
    if (!['open', 'changes_requested'].includes(task.status)) {
      throw new PlannerError(409, 'Only open or changes-requested tasks can be reassigned.')
    }
    const owner = resolveOwner(ownerId)
    db.prepare('UPDATE tasks SET owner_id = ? WHERE id = ?').run(owner ? owner.id : null, taskId)
    if (owner) {
      log(taskId, actor, task.owner_id ? 'reassigned' : 'assigned', 'Assigned to ' + owner.name)
    } else {
      log(taskId, actor, 'unassigned', 'Task unassigned')
    }
    return getEvent(task.event_id)
  })
}

export function updateTask(id, actor, { action, note } = {}) {
  if (!['submitted', 'blocked'].includes(action)) {
    throw new PlannerError(400, 'Choose a valid task action.')
  }
  return transaction(() => {
    const task = taskById.get(id)
    if (!task || task.deleted_at) throw new PlannerError(404, 'Task not found.')
    if (task.owner_id !== actor.id) throw new PlannerError(403, 'Only the assigned owner can update this task.')
    if (task.status === 'approved') throw new PlannerError(409, 'This task is already approved.')
    if (task.status === 'submitted') throw new PlannerError(409, 'This task is already submitted.')
    const detail = requiredText(note, action === 'blocked' ? 'Blocker' : 'Evidence', 1000)
    db.prepare('UPDATE tasks SET status = ?, note = ? WHERE id = ?').run(action, detail, id)
    log(id, actor, action, detail)
    return getEvent(task.event_id)
  })
}

export function reviewTask(id, actor, { decision, feedback } = {}) {
  requireManager(actor)
  if (!['approve', 'changes'].includes(decision)) {
    throw new PlannerError(400, 'Choose approve or request changes.')
  }
  return transaction(() => {
    const task = taskById.get(id)
    if (!task || task.deleted_at) throw new PlannerError(404, 'Task not found.')
    if (!task.owner_id) throw new PlannerError(409, 'Assign an owner before reviewing this task.')
    if (task.owner_id === actor.id) throw new PlannerError(403, 'Managers cannot review their own tasks.')
    if (task.status !== 'submitted') throw new PlannerError(409, 'Only submitted tasks can be reviewed.')
    const nextStatus = decision === 'approve' ? 'approved' : 'changes_requested'
    const detail = decision === 'changes'
      ? requiredText(feedback, 'Feedback', 1000)
      : optionalText(feedback, 'Feedback', 1000)
    db.prepare('UPDATE tasks SET status = ?, feedback = ? WHERE id = ?').run(nextStatus, detail, id)
    log(id, actor, nextStatus, detail)
    return getEvent(task.event_id)
  })
}

export function deleteTask(actor, taskId, reason) {
  requireManager(actor)
  return transaction(() => {
    const task = taskById.get(taskId)
    if (!task) throw new PlannerError(404, 'Task not found.')
    if (task.deleted_at) throw new PlannerError(409, 'This task is already deleted.')
    if (task.status === 'approved') throw new PlannerError(409, 'Approved tasks cannot be deleted.')
    const detail = optionalText(reason, 'Reason', 500)
    db.prepare('UPDATE tasks SET deleted_at = ?, deleted_by = ? WHERE id = ?').run(
      new Date().toISOString(), actor.id, taskId
    )
    log(taskId, actor, 'deleted', detail)
    return getEvent(task.event_id)
  })
}

export function askAssistant(eventId, actor, question, today = new Date().toISOString().slice(0, 10)) {
  if (typeof eventId !== 'string' || !eventId.trim()) {
    throw new PlannerError(400, 'Choose an event first.')
  }
  const prompt = requiredText(question, 'Question', 400).toLowerCase()
  const { event, people, tasks } = getEvent(eventId)
  const ownerNames = new Map(people.map(p => [p.id, p.name]))
  const daysLeft = Math.round((new Date(event.day + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000)
  const daysText = daysLeft > 0 ? daysLeft + ' days until event day.' : daysLeft === 0 ? 'Event day is today.' : Math.abs(daysLeft) + ' days past event day.'

  let intent = null
  if (prompt === 'risk' || /\b(risk|blocked|blocker|overdue|unassigned|behind)\b/.test(prompt)) intent = 'risk'
  else if (prompt === 'review' || /\b(review|submitted|approve|sign-?off|pending)\b/.test(prompt)) intent = 'review'
  else if (prompt === 'today' || /\b(today|first|priority|priorities|next|urgent|now|focus)\b/.test(prompt)) intent = 'today'
  else if (prompt === 'workload' || /\b(workload|overloaded|who|busy|capacity|team)\b/.test(prompt)) intent = 'workload'

  if (!intent) {
    return {
      answer: [
        'Try one of these questions:',
        '• risk — blocked, unassigned, or overdue tasks',
        '• review — submitted tasks waiting for sign-off',
        '• today — top 3–5 priorities right now',
        '• workload — active tasks per team member'
      ],
      items: [],
      suggestions: ['risk', 'review', 'today', 'workload']
    }
  }

  if (intent === 'risk') {
    const blockedEss = tasks.filter(t => t.essential && t.status === 'blocked')
    const unassignedEss = tasks.filter(t => t.essential && !t.owner_id)
    const overdue = tasks.filter(t => t.due < today && t.status !== 'approved')
    const seen = new Set()
    const items = []
    const pushItem = (t, reason) => {
      if (seen.has(t.id)) return
      seen.add(t.id)
      items.push({ id: t.id, title: t.title, reason })
    }
    for (const t of blockedEss) pushItem(t, 'Essential · Blocked (' + (ownerNames.get(t.owner_id) || 'Unassigned') + ')')
    for (const t of unassignedEss) pushItem(t, 'Essential · Unassigned (due ' + t.due + ')')
    for (const t of overdue) pushItem(t, 'Overdue (due ' + t.due + ', ' + t.status + ')')
    return {
      answer: [
        daysText,
        blockedEss.length + ' blocked essential, ' + unassignedEss.length + ' unassigned essential, ' + overdue.length + ' overdue.'
      ],
      items
    }
  }

  if (intent === 'review') {
    const submitted = tasks.filter(t => t.status === 'submitted')
    const items = submitted.map(t => ({
      id: t.id,
      title: t.title,
      reason: 'Submitted by ' + (ownerNames.get(t.owner_id) || 'Unassigned') + ' · due ' + t.due
    }))
    return {
      answer: [
        submitted.length
          ? plural(submitted.length, 'task') + ' awaiting review:'
          : 'No tasks are awaiting review right now.'
      ],
      items
    }
  }

  if (intent === 'today') {
    const rank = t => {
      if (t.essential && t.status === 'blocked') return 1
      if (t.essential && !t.owner_id) return 2
      if (t.due < today && t.status !== 'approved') return 3
      if (t.status === 'submitted') return 4
      return 5
    }
    const pending = tasks.filter(t => t.status !== 'approved')
      .sort((a, b) => rank(a) - rank(b) || Number(b.essential) - Number(a.essential) || a.due.localeCompare(b.due))
      .slice(0, 5)
    const items = pending.map(t => {
      const r = rank(t)
      const label = r === 1 ? 'Blocked essential'
        : r === 2 ? 'Unassigned essential'
        : r === 3 ? 'Overdue (due ' + t.due + ')'
        : r === 4 ? 'Awaiting review (' + (ownerNames.get(t.owner_id) || 'Unassigned') + ')'
        : 'Due ' + t.due + ' (' + (ownerNames.get(t.owner_id) || 'Unassigned') + ')'
      return { id: t.id, title: t.title, reason: label }
    })
    return {
      answer: [
        items.length
          ? 'Top ' + items.length + ' priorities for ' + event.title + ' (' + daysText + '):'
          : 'All tasks for ' + event.title + ' are approved!'
      ],
      items
    }
  }

  // intent === 'workload'
  const activeStatuses = new Set(['open', 'blocked', 'changes_requested'])
  const activeTasks = tasks.filter(t => activeStatuses.has(t.status))
  const counts = people.map(p => ({
    person: p,
    count: activeTasks.filter(t => t.owner_id === p.id).length
  })).sort((a, b) => b.count - a.count || a.person.name.localeCompare(b.person.name))
  const unassignedCount = activeTasks.filter(t => !t.owner_id).length
  const answer = counts.map(c => c.person.name + ': ' + plural(c.count, 'active task'))
  if (unassignedCount) answer.push('Unassigned: ' + plural(unassignedCount, 'active task'))
  const top = counts[0]
  const items = top && top.count > 0
    ? activeTasks.filter(t => t.owner_id === top.person.id).map(t => ({
      id: t.id,
      title: t.title,
      reason: top.person.name + ' · ' + t.status + ' · due ' + t.due
    }))
    : []
  return { answer, items }
}

export function myActions(actor) {
  const rows = db.prepare(`
    SELECT tasks.*, events.title AS event_title, events.day AS event_day
    FROM tasks
    JOIN events ON events.id = tasks.event_id
    WHERE tasks.deleted_at IS NULL
    ORDER BY tasks.due, tasks.title
  `).all()

  const items = []
  const seen = new Set()
  const addItem = (row, reason) => {
    if (seen.has(row.id)) return
    seen.add(row.id)
    items.push({
      id: row.id,
      eventId: row.event_id,
      eventTitle: row.event_title,
      title: row.title,
      due: row.due,
      status: row.status,
      essential: Boolean(row.essential),
      reason,
      feedback: row.feedback || ''
    })
  }

  for (const row of rows) {
    if (row.owner_id === actor.id && ['open', 'changes_requested', 'blocked'].includes(row.status)) {
      const reason = row.status === 'changes_requested'
        ? 'Changes requested'
        : row.status === 'blocked'
          ? 'Blocked'
          : 'Assigned to you'
      addItem(row, reason)
    }
  }

  if (manages(actor)) {
    for (const row of rows) {
      if (row.status === 'submitted' && row.owner_id && row.owner_id !== actor.id) {
        addItem(row, 'Needs your review')
      } else if (row.essential && !row.owner_id && row.status !== 'approved') {
        addItem(row, 'Needs an owner')
      }
    }
  }

  return { count: items.length, items }
}
