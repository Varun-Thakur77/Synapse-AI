// drafts.js: turns raw meeting notes into task DRAFTS for a lead to review.
// Rule-based on purpose: it is fast, works offline, and never invents an owner
// that the notes did not state. Anything unclear becomes a visible flag.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DUE = new RegExp(`\\s*\\bby\\s+(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})\\b`, 'i')
const STOP = new Set(['the', 'a', 'an', 'to', 'for', 'of', 'and', 'on', 'in', 'by', 'with', 'from', 'is', 'be', 'we', 'our', 'it', 'their', 'if', 'at', 'as'])
const SYN = { room: 'venue', hall: 'venue', lab: 'venue' }
const VERBS = { drafting: 'Draft', preparing: 'Prepare', designing: 'Design', checking: 'Check', booking: 'Book', sending: 'Send', writing: 'Write', reserving: 'Reserve', confirming: 'Confirm', printing: 'Print', collecting: 'Collect' }
const NO_DEADLINE = 'No deadline agreed'

const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const clean = s => cap(s.replace(/^(the|a|an)\s+/i, '').replace(/[.\s]+$/, '').trim())
const stems = text => new Set((text.toLowerCase().match(/[a-z]+/g) || [])
  .filter(w => w.length > 1 && !STOP.has(w)).map(w => (SYN[w] || w).slice(0, 4)))
const similar = (title, tasks) => {
  const a = stems(title)
  return tasks.find(t => [...stems(t.title)].filter(x => a.has(x)).length >= 2)
}

function isoDue(mon, day, eventDay) {
  const month = String(MONTHS.indexOf(mon.toLowerCase().slice(0, 3)) + 1).padStart(2, '0')
  const at = year => `${year}-${month}-${day.padStart(2, '0')}`
  let year = Number(eventDay.slice(0, 4))
  if (at(year) > eventDay) year -= 1 // "Dec 21" for a January event means last December
  return at(year)
}

function pickSection(notes, title) {
  const parts = notes.split(/^##\s+/m).slice(1)
  const hit = parts.find(p => p.split('\n')[0].trim().toLowerCase() === title.toLowerCase())
  return hit ? hit.split('\n').slice(1).join(' ') : notes.replace(/^#.*$/gm, ' ')
}

const sentences = text => text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]["”]?)\s+(?=[A-Z"“])/).filter(Boolean)

function draftsFromNotes(notes, { event, people, tasks = [] }) {
  const NAME = people.map(p => p.name).join('|')
  const P = `\\b(${NAME})\\b`
  const who = name => (name && people.find(p => p.name.toLowerCase() === name.toLowerCase())?.id) || null
  const R = {
    noDeadline: /^no deadline\b/i,
    nobody: /^nobody (?:has )?volunteered to (?:own|do|take|handle|lead) (.+)$/i,
    belongs: new RegExp(`^(.+?) belongs to ${P}$`, 'i'),
    review: new RegExp(`^${P} sent (.+?) to ${P} for review`, 'i'),
    modal: new RegExp(`^${P} (?:will|can|should|is going to) (.+)$`, 'i'),
    doing: new RegExp(`^${P} is (\\w+ing) (.+)$`, 'i'),
    tentative: new RegExp(`^(?:${P} says )?(.+?) is tentatively (?:held|booked|reserved|planned)`, 'i'),
    waiting: /^(.+?) still needs? to (.+)$/i,
    imperative: /^(?:ask|send|collect|book|reserve|check|confirm|prepare|draft|design|print|share|invite|order|email|call|test)\b/i,
    maybe: /^(?:depending on (.+?),\s*)?(?:\w+ )?(?:might|may|could) need (.+)$/i
  }
  const drafts = []
  const skipped = []
  let last = null

  const add = (text, source, ownerName, flags = []) => {
    const m = text.match(DUE)
    drafts.push(last = {
      title: clean(m ? text.replace(DUE, '') : text),
      ownerId: who(ownerName),
      due: m ? isoDue(m[1], m[2], event.day) : null,
      flags: [...flags], source, essential: false
    })
  }

  for (const raw of sentences(pickSection(notes, event.title))) {
    const s = raw.replace(/["“”]/g, '')
      .replace(new RegExp(`^${P} said I (can|will) `, 'i'), '$1 $2 ')
      .replace(/[.!?]+$/, '').trim()
    const [main, ...rest] = s.split(/,?\s+but\s+/i)
    const tail = rest.join(' but ')
    const before = drafts.length
    let m

    if (R.noDeadline.test(main)) {
      if (last) last.flags.push(NO_DEADLINE)
      else skipped.push(raw)
      continue
    }
    if ((m = main.match(R.nobody))) add(m[1], raw, null, ['Nobody has volunteered to own this'])
    else if ((m = main.match(R.belongs))) add(m[1], raw, m[2])
    else if ((m = main.match(R.review))) add('Review ' + m[2], raw, m[3])
    else if ((m = main.match(R.modal))) {
      const cond = m[2].match(/\s+if (.+)$/i)
      add(cond ? m[2].slice(0, cond.index) : m[2], raw, m[1], cond ? [`Conditional: only if ${cond[1]}`] : [])
    } else if ((m = main.match(R.doing))) add((VERBS[m[2].toLowerCase()] || cap(m[2])) + ' ' + m[3], raw, m[1])
    else if ((m = main.match(R.tentative))) {
      add('Confirm ' + m[2], raw, null, ['Only tentative so far: needs written confirmation', ...(m[1] ? [`Reported by ${m[1]}, no owner agreed`] : [])])
    } else if ((m = main.match(R.waiting))) {
      const other = m[1].replace(/^the /i, '')
      // "tentatively held" + "still needs to send the confirmation" describe one open item
      if (last?.flags.some(f => /tentative/i.test(f)) && /confirmation/i.test(m[2])) last.flags.push(`Waiting on ${other}: ${m[2]}`)
      else add('Follow up: ' + m[2], raw, m[1], [`Waiting on ${other}`])
    } else if (R.imperative.test(main)) add(main, raw, null)
    else if ((m = main.match(R.maybe))) {
      add('Decide whether we need ' + m[2], raw, null, ['Only a possibility so far, nothing decided', ...(m[1] ? [`Depends on ${m[1]}`] : [])])
    } else skipped.push(raw)

    if (tail && drafts.length > before) {
      last.flags.push(/\b(don't|do not|until)\b/i.test(tail) ? `Dependency: ${cap(tail)}` : `Heads-up: ${cap(tail)}`)
    }
  }

  for (const d of drafts) {
    if (!d.due) {
      d.due = event.day
      d.flags.push(d.flags.includes(NO_DEADLINE) ? 'Due date set to event day: pick a real one' : 'No date in the notes: due date set to event day')
    }
    if (!d.ownerId && !d.flags.some(f => /owner|volunteer/i.test(f))) d.flags.unshift('No owner named in the notes')
    const dup = similar(d.title, tasks)
    if (dup) d.flags.push(`Looks like existing task “${dup.title}” (${dup.status})`)
  }
  return { drafts, skipped }
}

const SAMPLE_NOTES = `# Raw club notes

## Winter Build Day
We agreed to 60 seats. Aditi says Seminar Hall B is tentatively held. The facilities office still needs to send the booking confirmation. Rohan can design the poster by Dec 21, but don't publish it until the room is confirmed. Meera sent the registration form to Ananya for review. Nobody volunteered to own the accessibility check.

## Canva Workshop
Aditi will check computer lab availability by Dec 25. Meera can draft the registration form, but the speaker hasn't shared their final topic. Rohan said "I can help with slides if someone sends the outline." Speaker confirmation belongs to Ananya.

## Project Showcase
Ask departments for five demos each. Dev is drafting the judging criteria. Depending on how many projects come in, we might need a second room. No deadline was agreed for the room decision.
`

const byId = id => document.getElementById(id)
const editor = byId('editor')
const fields = byId('editor-fields')
const actions = byId('editor-actions')
const labels = { open: 'Open', blocked: 'Blocked', submitted: 'Awaiting review', changes_requested: 'Changes requested', approved: 'Approved' }
const dayFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const displayDay = day => dayFormat.format(new Date(day))
const activityTimeFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata'
})
const displayActivityTime = value => activityTimeFormat.format(new Date(value))
let actor
let eventId
let snapshot
let view = 'board'
let save

function node(tag, text, className) {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = text
  if (className) item.className = className
  return item
}

function button(text, handler, className) {
  const item = node('button', text, className)
  item.type = 'button'
  item.addEventListener('click', handler)
  return item
}

async function api(path, data) {
  const response = await fetch('/api/' + path, data === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  })
  const payload = await response.json()
  if (!response.ok) {
    const error = new Error(payload.error)
    error.status = response.status
    if (error.status === 401 && path !== 'login' && path !== 'session') showLogin()
    throw error
  }
  return payload
}

const canManage = () => ['Secretary', 'Event lead'].includes(actor?.role)

function showLogin() {
  actor = undefined
  eventId = undefined
  snapshot = undefined
  if (editor.open) editor.close()
  byId('workspace').hidden = true
  byId('login').hidden = false
  byId('login-form').reset()
  byId('login-error').textContent = ''
}

async function openWorkspace(person) {
  actor = person
  byId('login').hidden = true
  byId('workspace').hidden = false
  byId('event-board').hidden = true
  byId('notice').textContent = ''
  byId('account-name').textContent = actor.name
  byId('account-role').textContent = actor.role
  byId('avatar').textContent = actor.name[0]
  byId('new-event').hidden = !canManage()
  byId('new-task').hidden = !canManage()
  const importNotesBtn = byId('import-notes')
  if (importNotesBtn) importNotesBtn.hidden = !canManage()
  const events = await api('events')
  await selectEvent(events[0].id, events)
}

function renderNavigation(events) {
  byId('event-list').replaceChildren(...events.map(event => {
    const item = button(event.title, () => selectEvent(event.id, events).catch(report))
    if (event.id === eventId) item.setAttribute('aria-current', 'true')
    item.append(node('small', displayDay(event.day)))
    return item
  }))
}

async function selectEvent(id, events, data) {
  eventId = id
  renderNavigation(events)
  byId('notice').textContent = ''
  byId('task-search').value = ''
  byId('task-filter').value = ''
  byId('event-board').hidden = true
  showView('board')
  const next = data || await api('events/' + id)
  if (eventId !== id) return
  render(next)
  byId('event-board').hidden = false
}

function showView(next) {
  view = next
  for (const tab of byId('views').querySelectorAll('button')) {
    const active = tab.dataset.view === view
    tab.setAttribute('aria-pressed', String(active))
    byId(tab.dataset.view).hidden = !active
  }
}

function render(data) {
  snapshot = data
  const { event, tasks, people, activity, progress, status, reason } = data
  byId('event-title').textContent = event.title
  byId('event-date').textContent = displayDay(event.day)
  byId('goal').textContent = event.goal
  byId('event-status').textContent = status
  const statusClass = status === 'Ready' ? 'approved' : status === 'At risk' ? 'blocked' : 'open'
  byId('event-status').className = 'pill ' + statusClass
  byId('progress').textContent = progress + '%'
  byId('progress-bar').value = progress
  byId('progress-bar').setAttribute('aria-label', 'Event readiness')
  byId('readiness-reason').textContent = reason || ''
  const counts = Object.fromEntries(Object.keys(labels).map(status => [status, tasks.filter(task => task.status === status).length]))
  byId('approved').textContent = counts.approved + ' / ' + tasks.length
  byId('review').textContent = counts.submitted
  byId('blocked').textContent = counts.blocked
  byId('people').replaceChildren(...people.map(person => {
    const item = node('li')
    item.append(node('strong', person.name + ' · ' + person.role), node('p', person.responsibility))
    return item
  }))
  byId('activity').replaceChildren(...activity.map(entry => {
    const item = node('li')
    item.append(node('strong', entry.name + ' · ' + entry.action + ' · ' + entry.title))
    if (entry.note) item.append(node('p', entry.note))
    const time = node('time', displayActivityTime(entry.created_at))
    time.dateTime = entry.created_at
    item.append(time)
    return item
  }))
  if (!activity.length) byId('activity').append(node('li', 'Event activity will appear here.'))
  renderTasks()
}

function renderTasks() {
  if (!snapshot) return
  const { tasks, people } = snapshot
  const filter = byId('task-filter').value
  const query = byId('task-search').value.trim().toLowerCase()
  const ownerNames = new Map(people.map(person => [person.id, person.name]))
  const matches = tasks.filter(task => {
    const statusMatch = !filter || (filter === 'mine' ? task.owner_id === actor.id : task.status === filter)
    return statusMatch && (task.title + ' ' + (ownerNames.get(task.owner_id) || '')).toLowerCase().includes(query)
  })
  byId('tasks').replaceChildren(...matches.map(task => {
    const row = node('tr')
    const title = node('td')
    title.append(node('strong', task.title))
    if (task.essential) {
      title.append(node('small', task.owner_id ? 'Essential' : 'Essential · Needs owner', task.owner_id ? '' : 'essential-unassigned'))
    }
    const owner = node('td')
    if (task.owner_id && ownerNames.has(task.owner_id)) {
      owner.textContent = ownerNames.get(task.owner_id)
    } else {
      owner.append(node('span', 'Unassigned', 'pill unassigned'))
    }
    const due = node('td', displayDay(task.due))
    const status = node('td')
    status.append(node('span', labels[task.status], 'pill ' + task.status))
    const details = node('td')
    const open = button('Open', () => showTask(task), 'quiet')
    open.setAttribute('aria-label', 'Open task ' + task.title)
    details.append(open)
    row.append(title, owner, due, status, details)
    return row
  }))
  byId('empty').hidden = matches.length > 0
  byId('empty').textContent = tasks.length ? 'No tasks match these filters.' : 'This event has no tasks yet.'
}

function field(label, name, options = {}) {
  const { type = 'text', value = '', max, required = true } = options
  const wrapper = node('label', label)
  const input = node(type === 'textarea' ? 'textarea' : 'input')
  if (type !== 'textarea') input.type = type
  input.name = name
  input.value = value
  input.required = required
  if (max) input.maxLength = max
  wrapper.append(input)
  return wrapper
}

function ownerSelect(label, name, selectedId = '') {
  const wrapper = node('label', label)
  const select = node('select')
  select.name = name
  select.append(
    new Option('Unassigned', ''),
    ...snapshot.people.map(person => new Option(person.name + ' · ' + person.role, person.id))
  )
  select.value = selectedId || ''
  wrapper.append(select)
  return wrapper
}

function setupEditor(title, contents, submitLabel, onSave) {
  byId('editor-title').textContent = title
  byId('editor-error').textContent = ''
  fields.replaceChildren(...contents)
  actions.replaceChildren(button(onSave ? 'Cancel' : 'Close', () => editor.close()))
  save = onSave
  if (onSave) {
    const submit = node('button', submitLabel, 'primary')
    submit.type = 'submit'
    actions.append(submit)
  }
  if (!editor.open) editor.showModal()
}

function showTask(task) {
  const person = snapshot.people.find(person => person.id === task.owner_id)
  const summary = [
    node('p', [labels[task.status], person?.name || 'Unassigned', 'Due ' + displayDay(task.due)].join(' · '), 'task-meta'),
    node('p', task.note || 'No update yet.', 'task-note')
  ]
  if (task.feedback) summary.push(node('p', 'Review feedback: ' + task.feedback, 'task-feedback'))
  setupEditor(task.title, summary)
  if (task.status === 'approved') return
  const actionForm = (label, controls, ready, submit) => {
    fields.append(button(label, () => setupEditor(task.title, [...summary, ...controls], ready, submit), 'task-action'))
  }
  if (task.owner_id === actor.id && task.status !== 'submitted') {
    actionForm(task.status === 'changes_requested' ? 'Resubmit work' : 'Submit work', [
      field('Evidence link or note', 'note', { type: 'textarea', max: 1000, value: task.status === 'changes_requested' ? task.note : '' })
    ], 'Submit for review', values => api('tasks/' + task.id, { ...values, action: 'submitted' }))
    actionForm(task.status === 'blocked' ? 'Update blocker' : 'Mark blocked', [
      field('What is blocking this task?', 'note', { type: 'textarea', max: 1000, value: task.status === 'blocked' ? task.note : '' })
    ], 'Save blocker', values => api('tasks/' + task.id, { ...values, action: 'blocked' }))
  }
  if (canManage() && ['open', 'changes_requested'].includes(task.status)) {
    actionForm(task.owner_id ? 'Reassign owner' : 'Assign owner', [
      ownerSelect('Assign to', 'ownerId', task.owner_id)
    ], 'Assign', values => api('tasks/' + task.id + '/assignment', { ownerId: values.ownerId || null }))
  }
  if (canManage() && task.status === 'submitted' && task.owner_id && task.owner_id !== actor.id) {
    actionForm('Approve', [
      field('Approval note (optional)', 'feedback', { type: 'textarea', max: 1000, required: false })
    ], 'Approve task', values => api('tasks/' + task.id + '/review', { ...values, decision: 'approve' }))
    actionForm('Request changes', [
      field('What needs to be changed?', 'feedback', { type: 'textarea', max: 1000 })
    ], 'Send feedback', values => api('tasks/' + task.id + '/review', { ...values, decision: 'changes' }))
  }
  if (canManage()) {
    actionForm('Delete task', [
      node('p', 'Remove this task from the board? Readiness and task counts will update immediately.', 'task-meta'),
      field('Reason (optional)', 'reason', { type: 'textarea', max: 500, required: false })
    ], 'Confirm delete', values => api('tasks/' + task.id + '/delete', values))
  }
}

function report(error) {
  byId('notice').textContent = error.message
}

byId('login-form').addEventListener('submit', async event => {
  event.preventDefault()
  const submit = event.currentTarget.querySelector('button')
  const details = Object.fromEntries(new FormData(event.currentTarget))
  byId('login-error').textContent = ''
  submit.disabled = true
  try { await openWorkspace(await api('login', details)) }
  catch (error) { byId('login-error').textContent = error.message; report(error) }
  finally { submit.disabled = false }
})
byId('demo-accounts').addEventListener('click', event => {
  const id = event.target.dataset.account
  if (!id) return
  const form = byId('login-form')
  form.elements.email.value = id + '@club.test'
  form.elements.password.value = 'clubdesk-demo'
  form.requestSubmit()
})
byId('sign-out').addEventListener('click', async () => {
  try { await api('logout', {}); showLogin() } catch (error) { report(error) }
})
byId('views').addEventListener('click', event => {
  if (event.target.dataset.view) showView(event.target.dataset.view)
})
byId('task-search').addEventListener('input', renderTasks)
byId('task-filter').addEventListener('change', renderTasks)
byId('close-editor').addEventListener('click', () => editor.close())
const assistant = byId('assistant')
byId('ask-ai').addEventListener('click', () => {
  const manager = canManage()
  byId('assistant-context').textContent = snapshot.event.title + (manager ? ' · Event planning' : ' · My tasks')
  byId('assistant-question').value = manager
    ? 'What should we do first to get this event ready?'
    : 'Break down my next task into simple steps.'
  byId('assistant-status').textContent = ''
  assistant.showModal()
})
byId('close-assistant').addEventListener('click', () => assistant.close())
byId('assistant-form').addEventListener('submit', event => {
  event.preventDefault()
  byId('assistant-status').textContent = 'Couldn’t generate a suggestion. The planning assistant isn’t connected yet.'
})
byId('new-event').addEventListener('click', () => setupEditor('New event', [
  field('Event name', 'title', { max: 90 }), field('Event date', 'day', { type: 'date' }),
  field('Event goal', 'goal', { type: 'textarea', max: 280 })
], 'Create event', values => api('events', values)))
byId('new-task').addEventListener('click', () => {
  const id = eventId
  setupEditor('Add task', [
    field('Task name', 'title', { max: 120 }), field('Due date', 'due', { type: 'date', value: snapshot.event.day }),
    ownerSelect('Assign to', 'ownerId', ''),
    field('Essential for event day', 'essential', { type: 'checkbox', required: false })
  ], 'Create task', values => api('events/' + id + '/tasks', {
    ...values,
    ownerId: values.ownerId || null,
    essential: Boolean(values.essential)
  }))
})
byId('editor-form').addEventListener('submit', async event => {
  event.preventDefault()
  if (!save) return
  const submit = actions.querySelector('[type=submit]')
  byId('editor-error').textContent = ''
  submit.disabled = true
  byId('close-editor').disabled = true
  actions.firstElementChild.disabled = true
  try {
    const data = await save(Object.fromEntries(new FormData(event.currentTarget)))
    if (data.event.id === eventId) render(data)
    else await selectEvent(data.event.id, await api('events'), data)
    editor.close()
  } catch (error) { byId('editor-error').textContent = error.message }
  finally {
    submit.disabled = false
    byId('close-editor').disabled = false
    actions.firstElementChild.disabled = false
  }
})
editor.addEventListener('cancel', event => {
  if (byId('close-editor').disabled) event.preventDefault()
})

// ---- Meeting notes -> task drafts (lead reviews every draft before it reaches the board) ----
const notesDialog = byId('notes-dialog')
function draftCard(draft) {
  const item = node('li', undefined, 'draft')
  const title = field('Task', 'title', { value: draft.title, max: 120 })
  const due = field('Due', 'due', { type: 'date', value: draft.due })
  const ownerLabel = node('label', 'Owner')
  const select = node('select')
  select.append(new Option('Unassigned', ''), ...snapshot.people.map(person => new Option(person.name, person.id)))
  select.value = draft.ownerId || ''
  ownerLabel.append(select)
  const essential = field('Essential for event day', 'essential', { type: 'checkbox', required: false })
  const flags = node('p', undefined, 'flags')
  flags.append(...draft.flags.map(text => node('span', text, 'pill submitted')))
  const fieldsRow = node('div', undefined, 'draft-fields')
  fieldsRow.append(title, ownerLabel, due)
  const status = node('p', undefined, 'error')
  const accept = button('Add to board', async () => {
    accept.disabled = true
    status.textContent = ''
    try {
      const data = await api('events/' + eventId + '/tasks', {
        title: title.querySelector('input').value,
        due: due.querySelector('input').value,
        essential: essential.querySelector('input').checked,
        ownerId: select.value || null
      })
      if (data.event.id === eventId) render(data)
      item.remove()
    } catch (error) { status.textContent = error.message; accept.disabled = false }
  }, 'primary')
  const actionsRow = node('div', undefined, 'dialog-actions')
  actionsRow.append(button('Dismiss', () => item.remove()), accept)
  item.append(node('p', '“' + draft.source + '”', 'task-meta'), flags, fieldsRow, essential, status, actionsRow)
  return item
}
if (notesDialog && byId('import-notes')) {
  byId('import-notes').addEventListener('click', () => {
    byId('notes-status').textContent = ''
    byId('draft-list').replaceChildren()
    notesDialog.showModal()
  })
  byId('close-notes')?.addEventListener('click', () => notesDialog.close())
  byId('load-sample')?.addEventListener('click', () => { byId('notes-text').value = SAMPLE_NOTES })
  byId('notes-form')?.addEventListener('submit', event => {
    event.preventDefault()
    const { drafts, skipped } = draftsFromNotes(byId('notes-text').value, snapshot)
    byId('draft-list').replaceChildren(...drafts.map(draftCard))
    byId('notes-status').textContent = drafts.length
      ? drafts.length + ' drafts for ' + snapshot.event.title + '. Nothing reaches the board until you approve it.' +
      (skipped.length ? ' No action found in: ' + skipped.join(' ') : '')
      : 'No tasks found in these notes for ' + snapshot.event.title + '.'
  })
}

try { await openWorkspace(await api('session')) }
catch (error) {
  if (error.status === 401) showLogin()
  else if (actor) report(error)
  else { showLogin(); byId('login-error').textContent = error.message }
}
