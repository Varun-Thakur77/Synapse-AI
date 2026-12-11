import { draftsFromNotes } from '/notes.js'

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
let eventsCache = []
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

function svgIcon(paths, className) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  if (className) svg.setAttribute('class', className)
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', d)
    svg.append(p)
  }
  return svg
}

function avatarTone(name = '') {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 8
  return 'avatar-c' + Math.abs(hash)
}

function avatarNode(name, extraClass = 'owner-avatar') {
  return node('span', (name || '?')[0].toUpperCase(), extraClass + ' ' + avatarTone(name))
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
  if (notesDialog?.open) notesDialog.close()
  if (assistant?.open) assistant.close()
  byId('workspace').hidden = true
  byId('login').hidden = false
  byId('login-form').reset()
  byId('login-error').textContent = ''
}

async function loadActions() {
  const data = await api('me/actions')
  const badge = byId('action-badge')
  const countPill = byId('action-count')
  const list = byId('action-list')
  const label = data.count === 1 ? '1 action' : data.count + ' actions'
  badge.textContent = label
  badge.hidden = false
  badge.className = 'pill ' + (data.count ? 'submitted' : 'approved')
  countPill.textContent = label
  countPill.className = 'pill ' + (data.count ? 'submitted' : 'approved')
  if (!data.items.length) {
    const empty = node('li', undefined, 'caught-up')
    empty.append(svgIcon(['M20 6L9 17l-5-5']), node('span', "You're all caught up."))
    list.replaceChildren(empty)
  } else {
    list.replaceChildren(...data.items.map(item => {
      const li = node('li')
      const btn = button(undefined, async () => {
        if (item.eventId !== eventId) await selectEvent(item.eventId, eventsCache)
        const task = snapshot?.tasks.find(t => t.id === item.id)
        if (task) showTask(task)
      }, 'action-item')
      const left = node('div', undefined, 'action-main')
      left.append(
        node('strong', item.title),
        node('div', [item.eventTitle, 'Due ' + displayDay(item.due)].join(' · '), 'action-meta')
      )
      if (item.feedback) left.append(node('div', 'Feedback: ' + item.feedback, 'action-meta'))
      const pill = node('span', item.reason, 'pill ' + (item.status === 'blocked' ? 'blocked' : item.status === 'submitted' || item.status === 'changes_requested' ? 'submitted' : 'open'))
      const right = node('span', undefined, 'action-right')
      right.append(pill, svgIcon(['M9 18l6-6-6-6'], 'action-arrow'))
      btn.append(left, right)
      li.append(btn)
      return li
    }))
  }
  byId('needs-action').hidden = false
}

async function openWorkspace(person) {
  actor = person
  byId('login').hidden = true
  byId('workspace').hidden = false
  byId('event-board').hidden = true
  byId('no-events').hidden = true
  byId('needs-action').hidden = true
  byId('notice').textContent = ''
  byId('account-name').textContent = actor.name
  byId('account-role').textContent = actor.role
  byId('avatar').textContent = actor.name[0]
  byId('new-event').hidden = !canManage()
  byId('new-task').hidden = !canManage()
  const importNotesBtn = byId('import-notes')
  if (importNotesBtn) importNotesBtn.hidden = !canManage()
  eventsCache = await api('events')
  if (eventsCache.length) {
    await Promise.all([selectEvent(eventsCache[0].id, eventsCache), loadActions()])
  } else {
    renderNavigation([])
    byId('event-date').textContent = ''
    const noEvents = byId('no-events')
    noEvents.replaceChildren(node('p', 'No events yet.'))
    if (canManage()) {
      noEvents.append(button('Create event', () => byId('new-event').click(), 'primary'))
    }
    noEvents.hidden = false
    await loadActions()
  }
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
  const hero = byId('hero-readiness')
  if (hero) {
    hero.className = 'hero-readiness panel ' + (status === 'Ready' ? 'is-ready' : status === 'At risk' ? 'is-risk' : 'is-planning')
  }
  const ring = byId('progress-ring')
  if (ring) ring.style.setProperty('--pct', String(progress))
  const daysChip = byId('days-chip')
  if (daysChip) {
    const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
    const daysLeft = Math.round((new Date(event.day + 'T00:00:00Z') - new Date(todayIso + 'T00:00:00Z')) / 86400000)
    daysChip.textContent = daysLeft > 0 ? daysLeft + ' days to event' : daysLeft === 0 ? 'Event day is today' : Math.abs(daysLeft) + ' days past'
    daysChip.hidden = false
  }
  const counts = Object.fromEntries(Object.keys(labels).map(status => [status, tasks.filter(task => task.status === status).length]))
  byId('approved').textContent = counts.approved + ' / ' + tasks.length
  byId('review').textContent = counts.submitted
  byId('blocked').textContent = counts.blocked
  byId('people').replaceChildren(...people.map(person => {
    const item = node('li')
    const info = node('div')
    info.append(node('strong', person.name + ' · ' + person.role), node('p', person.responsibility))
    item.append(avatarNode(person.name), info)
    return item
  }))
  byId('activity').replaceChildren(...activity.map(entry => {
    const item = node('li', undefined, 'timeline-item')
    item.dataset.action = entry.action
    item.append(node('span', undefined, 'timeline-dot'))
    const head = node('div', undefined, 'timeline-head')
    head.append(avatarNode(entry.name), node('strong', entry.name + ' · ' + entry.action + ' · ' + entry.title))
    item.append(head)
    if (entry.note) item.append(node('p', entry.note, 'timeline-quote'))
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
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const matches = tasks.filter(task => {
    const statusMatch = !filter || (filter === 'mine' ? task.owner_id === actor.id : task.status === filter)
    return statusMatch && (task.title + ' ' + (ownerNames.get(task.owner_id) || '')).toLowerCase().includes(query)
  })
  byId('tasks').replaceChildren(...matches.map(task => {
    const row = node('tr')
    const title = node('td', undefined, 'task-title-cell')
    title.dataset.label = 'Task'
    title.append(node('strong', task.title))
    if (task.essential) {
      const badges = node('div', undefined, 'task-badges')
      const badge = node('span', undefined, 'essential-badge' + (task.owner_id ? '' : ' essential-unassigned'))
      badge.append(svgIcon(['M13 2L3 14h9l-1 8 10-12h-9l1-8z']), node('span', task.owner_id ? 'Essential' : 'Essential · Needs owner'))
      badges.append(badge)
      title.append(badges)
    }
    const owner = node('td')
    owner.dataset.label = 'Owner'
    const ownerWrap = node('span', undefined, 'owner-cell')
    if (task.owner_id && ownerNames.has(task.owner_id)) {
      const name = ownerNames.get(task.owner_id)
      ownerWrap.append(avatarNode(name), node('span', name))
    } else {
      ownerWrap.append(node('span', '?', 'owner-unassigned-avatar'), node('span', 'Unassigned', 'unassigned-text'))
    }
    owner.append(ownerWrap)
    const due = node('td')
    due.dataset.label = 'Due'
    const isOverdue = task.due < todayIso && task.status !== 'approved'
    due.append(node('span', displayDay(task.due), isOverdue ? 'due-overdue' : ''))
    if (isOverdue) due.append(node('span', 'overdue', 'overdue-tag'))
    const status = node('td')
    status.dataset.label = 'Status'
    status.append(node('span', labels[task.status], 'pill ' + task.status))
    const details = node('td')
    details.dataset.label = 'Action'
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
    fields.append(button('Delete task', () => setupEditor(task.title, [
      ...summary,
      node('p', 'Remove this task from the board? Readiness and task counts will update immediately.', 'task-meta'),
      field('Reason (optional)', 'reason', { type: 'textarea', max: 500, required: false })
    ], 'Confirm delete', values => api('tasks/' + task.id + '/delete', values)), 'danger'))
  }
}

function report(error) {
  byId('notice').textContent = error.message
}

const themeToggles = [...document.querySelectorAll('[data-theme-toggle]')]
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme
  const isDark = theme === 'dark'
  for (const btn of themeToggles) {
    btn.setAttribute('aria-pressed', String(isDark))
    btn.replaceChildren(
      svgIcon(isDark
        ? ['M12 3v2M12 19v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M3 12h2M19 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41', 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z']
        : ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'], 'btn-icon'),
      node('span', isDark ? 'Light mode' : 'Dark mode')
    )
  }
}
const savedTheme = localStorage.getItem('clubdesk-theme')
applyTheme(savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
for (const btn of themeToggles) {
  btn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('clubdesk-theme', next)
    applyTheme(next)
  })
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
async function runAssistant(question) {
  const submit = byId('assistant-form').querySelector('button[type=submit]')
  const answer = byId('assistant-answer')
  const note = byId('assistant-note')
  byId('assistant-status').textContent = ''
  submit.disabled = true
  try {
    const reply = await api('assistant', { eventId, question })
    const lines = reply.answer.map(line => node('p', line))
    const items = node('div', undefined, 'assistant-items')
    for (const item of reply.items || []) {
      const task = snapshot?.tasks.find(t => t.id === item.id)
      const entry = button(item.title, () => {
        if (!task) return
        assistant.close()
        showTask(task)
      }, 'assistant-item')
      entry.append(node('small', item.reason))
      items.append(entry)
    }
    answer.replaceChildren(...lines, ...(reply.items?.length ? [items] : []))
    answer.hidden = false
    note.hidden = false
  } catch (error) {
    answer.hidden = true
    note.hidden = true
    byId('assistant-status').textContent = error.message
  } finally {
    submit.disabled = false
  }
}
byId('ask-ai').addEventListener('click', () => {
  byId('assistant-context').textContent = snapshot.event.title + ' · ' + snapshot.status + ' (' + snapshot.progress + '%)'
  byId('assistant-question').value = ''
  byId('assistant-status').textContent = ''
  byId('assistant-answer').hidden = true
  byId('assistant-answer').replaceChildren()
  byId('assistant-note').hidden = true
  assistant.showModal()
})
byId('close-assistant').addEventListener('click', () => assistant.close())
byId('assistant-prompts').addEventListener('click', event => {
  const prompt = event.target.dataset.prompt
  if (!prompt) return
  byId('assistant-question').value = prompt
  runAssistant(prompt)
})
byId('assistant-form').addEventListener('submit', event => {
  event.preventDefault()
  runAssistant(byId('assistant-question').value)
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
    byId('no-events').hidden = true
    eventsCache = await api('events')
    if (data.event.id === eventId) render(data)
    else await selectEvent(data.event.id, eventsCache, data)
    await loadActions()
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
  essential.querySelector('input').checked = Boolean(draft.essential)
  const flags = node('p', undefined, 'flags')
  flags.append(...draft.flags.map(text => node('span', text, 'pill submitted')))
  const fieldsRow = node('div', undefined, 'draft-fields')
  fieldsRow.append(title, ownerLabel, due)
  const status = node('p', undefined, 'error')
  const accept = button('Approve', async () => {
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
      await loadActions()
      item.classList.add('is-leaving')
      setTimeout(() => item.remove(), 170)
    } catch (error) { status.textContent = error.message; accept.disabled = false }
  }, 'primary')
  const actionsRow = node('div', undefined, 'dialog-actions')
  actionsRow.append(button('Discard', () => item.remove()), accept)
  item.append(node('p', '“' + draft.source + '”', 'draft-quote'), flags, fieldsRow, essential, status, actionsRow)
  return item
}
if (notesDialog && byId('import-notes')) {
  byId('import-notes').addEventListener('click', () => {
    byId('notes-status').textContent = ''
    byId('draft-list').replaceChildren()
    notesDialog.showModal()
  })
  byId('close-notes')?.addEventListener('click', () => notesDialog.close())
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
