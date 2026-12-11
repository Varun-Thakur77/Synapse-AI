import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'

process.env.CLUB_DB = ':memory:'

const { myActions, reviewTask, deleteTask, createTask } = await import('../src/planner.mjs')
const { actorFor } = await import('../src/auth.mjs')

const riya = { id: 'riya', name: 'Riya', role: 'Secretary' }
const ananya = { id: 'ananya', name: 'Ananya', role: 'Event lead' }
const aditi = { id: 'aditi', name: 'Aditi', role: 'Operations' }
const rohan = { id: 'rohan', name: 'Rohan', role: 'Design and outreach' }

test('Logged-out request to actorFor returns 401', () => {
  assert.throws(() => actorFor({ headers: {} }), err => err.status === 401)
})

test('Member sees only their own open, blocked, and changes_requested tasks with feedback', () => {
  // Move build-day-03 (rohan) to changes_requested
  reviewTask('build-day-03', ananya, { decision: 'changes', feedback: 'Add venue line.' })

  const rohanActions = myActions(rohan)
  assert.ok(rohanActions.items.some(i => i.id === 'build-day-03' && i.reason === 'Changes requested' && i.feedback === 'Add venue line.'))
  // Rohan should not see Aditi's tasks or manager review items
  assert.ok(rohanActions.items.every(i => i.reason !== 'Needs your review' && i.reason !== 'Needs an owner'))
  assert.ok(!rohanActions.items.some(i => i.id === 'build-day-01'))

  const aditiActions = myActions(aditi)
  assert.ok(aditiActions.items.some(i => i.id === 'build-day-01' && i.reason === 'Blocked'))
  assert.ok(aditiActions.items.some(i => i.id === 'canva-01' && i.reason === 'Assigned to you'))
})

test('Manager sees review items (excluding own submitted tasks) and unassigned essential tasks', () => {
  // Create an unassigned essential task
  const after = createTask('canva', riya, {
    title: 'Backup projector cable',
    due: '2026-12-29',
    essential: true,
    ownerId: null
  })
  const created = after.tasks.find(t => t.title === 'Backup projector cable')

  const riyaActions = myActions(riya)
  // Unassigned essential appears as 'Needs an owner'
  assert.ok(riyaActions.items.some(i => i.id === created.id && i.reason === 'Needs an owner'))
  // Other members' submitted tasks appear as 'Needs your review'
  assert.ok(riyaActions.items.some(i => i.id === 'build-day-02' && i.reason === 'Needs your review'))
  // Riya's own submitted task (showcase-08) must NOT appear in Needs your review
  assert.ok(!riyaActions.items.some(i => i.id === 'showcase-08'))
})

test('Soft-deleted tasks are excluded from myActions', () => {
  deleteTask(riya, 'build-day-01', 'Duplicate')
  const aditiActions = myActions(aditi)
  assert.ok(!aditiActions.items.some(i => i.id === 'build-day-01'))
})

test('HTTP end-to-end: /api/me/actions 401 when logged out, 200 when logged in, and bodyless POST /api/logout returns 200', async () => {
  const port = 3199
  const child = spawn(process.execPath, ['src/server.mjs'], {
    env: { ...process.env, PORT: String(port), CLUB_DB: ':memory:' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server start timeout')), 5000)
      child.stdout.on('data', chunk => {
        if (chunk.toString().includes('http://127.0.0.1:' + port)) {
          clearTimeout(timer)
          resolve()
        }
      })
      child.stderr.on('data', chunk => {
        clearTimeout(timer)
        reject(new Error(chunk.toString()))
      })
    })

    const base = 'http://127.0.0.1:' + port
    const unauth = await fetch(base + '/api/me/actions')
    assert.equal(unauth.status, 401)

    const loginRes = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'riya@club.test', password: 'clubdesk-demo' })
    })
    assert.equal(loginRes.status, 200)
    const cookie = loginRes.headers.get('set-cookie').split(';')[0]

    const actionsRes = await fetch(base + '/api/me/actions', { headers: { Cookie: cookie } })
    assert.equal(actionsRes.status, 200)
    const actionsBody = await actionsRes.json()
    assert.ok(actionsBody.count > 0)

    // Bodyless POST /api/logout must succeed with 200 { signedOut: true }
    const logoutRes = await fetch(base + '/api/logout', {
      method: 'POST',
      headers: { Cookie: cookie }
    })
    assert.equal(logoutRes.status, 200)
    assert.deepEqual(await logoutRes.json(), { signedOut: true })
    assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/)
  } finally {
    child.kill()
  }
})

test('Frontend guards empty events and closes assistant/notes dialogs on showLogin', () => {
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.ok(js.includes('if (eventsCache.length)'))
  assert.ok(js.includes('No events yet.'))
  assert.ok(js.includes('if (assistant?.open) assistant.close()'))
  assert.ok(js.includes('if (notesDialog?.open) notesDialog.close()'))
  assert.ok(html.includes('id="needs-action"'))
  assert.ok(html.includes('id="action-badge"'))
})
