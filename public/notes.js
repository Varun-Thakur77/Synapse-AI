// notes.js: turns raw meeting notes into task DRAFTS for a lead to review.
// Rule-based on purpose: it is fast, works offline, and never invents an owner
// that the notes did not state. Anything unclear becomes a visible flag.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DUE = new RegExp(`\\s*\\bby\\s+(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})\\b`, 'i')
const STOP = new Set(['the', 'a', 'an', 'to', 'for', 'of', 'and', 'on', 'in', 'by', 'with', 'from', 'is', 'be', 'we', 'our', 'it', 'their', 'if', 'at', 'as'])
const SYN = { room: 'venue', hall: 'venue', lab: 'venue' }
const VERBS = { drafting: 'Draft', preparing: 'Prepare', designing: 'Design', checking: 'Check', booking: 'Book', sending: 'Send', writing: 'Write', reserving: 'Reserve', confirming: 'Confirm', printing: 'Print', collecting: 'Collect' }
const ESSENTIAL = /\b(must|essential|critical|venue|required)\b/i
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

export function draftsFromNotes(notes, { event, people, tasks = [] }) {
  if (typeof notes !== 'string' || !notes.trim()) return { drafts: [], skipped: [] }
  const NAME = people.map(p => p.name).join('|')
  const P = NAME ? `\\b(${NAME})\\b` : '(?!)'
  const who = name => (name && people.find(p => p.name.toLowerCase() === name.toLowerCase())?.id) || null
  const R = {
    noDeadline: /^no deadline\b/i,
    nobody: /^nobody (?:has )?volunteered to (?:own|do|take|handle|lead) (.+)$/i,
    belongs: new RegExp(`^(.+?) belongs to ${P}$`, 'i'),
    review: new RegExp(`^${P} sent (.+?) to ${P} for review`, 'i'),
    modal: new RegExp(`^${P} (?:will|can|should|must|is going to) (.+)$`, 'i'),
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
      flags: [...flags],
      source,
      essential: ESSENTIAL.test(source)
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

export const SAMPLE_NOTES = `# Raw club notes

## Winter Build Day
We agreed to 60 seats. Aditi says Seminar Hall B is tentatively held. The facilities office still needs to send the booking confirmation. Rohan can design the poster by Dec 21, but don't publish it until the room is confirmed. Meera sent the registration form to Ananya for review. Nobody volunteered to own the accessibility check.

## Canva Workshop
Aditi will check computer lab availability by Dec 25. Meera can draft the registration form, but the speaker hasn't shared their final topic. Rohan said "I can help with slides if someone sends the outline." Speaker confirmation belongs to Ananya.

## Project Showcase
Ask departments for five demos each. Dev is drafting the judging criteria. Depending on how many projects come in, we might need a second room. No deadline was agreed for the room decision.
`
