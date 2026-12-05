/**
 * THE PAYROLL SERVER'S ENGLISH, READ IN THE READER'S LANGUAGE (scripts 128 and 130).
 *
 * The payroll procedures and the API write their refusals and some payslip line notes in English. An Arabic screen used
 * to show them as they came. The sentences of the pay basis and line edit flows are recognised here, word for word, and
 * given back in the page's language through its own keys; anything not recognised is shown as the server wrote it (the
 * caller isolates its direction). Names, dates and lists from the server are isolated (first-strong isolate), so a Latin
 * name or a date keeps its order inside an Arabic sentence.
 *
 *   - payrollServerText: the refusals (readiness for a run with the people who hold it back, a run out of date at Approve
 *     or at "Send to review" - its list cut "and N more", or cut at 900 characters by Approve -, a change saved after the
 *     last generation, a run regenerated after the Owner's list was read, nobody changes their own pay, a line changed
 *     meanwhile, edits computed differently, a change saved and not regenerated, production's own send-to-review
 *     refusals, the live server's and the stand-in's).
 *   - payslipLineNote: the notes the generator writes on its lines (statutory, advance, unpaid days, sick pay tiers, short
 *     days, prorated salary, tips) - the employee prints them too.
 *   - payslipNotes: the payslip's own notes (its warnings, and the live supplemental generator's standing "Off-cycle
 *     payment" note, which is no warning).
 *   - sisProblemsText: the SIS card's "branch has no SIS branch" sentences (one or several, joined by a space) and the
 *     "link was off" sentence of an attempt in its log.
 *
 * Pure: the words come in through `t` (the page passes i18next's), so `npm test` checks every pattern with Node alone.
 */

export type Translate = (key: string, options?: Record<string, unknown>) => string

/** A server value inside a translated sentence, in its own direction (Unicode first-strong isolate). */
export function iso(text: string | number | null | undefined): string {
  return `\u2068${text ?? '—'}\u2069`
}

/** The stale sources as the run page names them (payroll.run.source.*); "the run" is a run-wide input. */
const SOURCES = new Set([
  'Missing', 'NotInRun', 'Employee', 'Salary', 'Attendance', 'Roster', 'Leave', 'Overtime', 'Tips',
  'Expenses', 'Adjustments', 'Advances', 'Separation', 'Payout', 'Basis', 'LineEdits', 'Settings',
])

/** Approve (scripts 103 to 128) cuts the list at this many characters, wherever that falls. */
const STALE_CUT = 900

/** One "Name: Source, Source" entry in the reader's words; null when it is not one. */
function staleEntry(person: string, t: Translate): string | null {
  const at = person.lastIndexOf(': ')
  if (at < 0) return null
  const name = person.slice(0, at)
  const sources = person.slice(at + 2).split(', ')
  if (sources.some((s) => !SOURCES.has(s))) return null
  const who = name === 'the run' ? t('payroll.server.theRun') : iso(name)
  return `${who}: ${sources.map((s) => t(`payroll.run.source.${s}`)).join(t('payroll.server.listJoin'))}`
}

/**
 * "Rami Haddad: Attendance, LineEdits; the run: Settings" in the reader's words; null when a part is not recognised.
 * `total` is the sentence's count of entries. Send to review (script 130) names at most ten and ends "and N more";
 * Approve cuts the list at 900 characters, maybe inside a name or a source: then its last entry is left out (it may be
 * cut short) and the ones not shown are counted.
 */
function staleWhat(list: string, total: number, t: Translate): string | null {
  let more = 0
  const tail = / and (\d+) more$/.exec(list)
  if (tail) {
    more = Number(tail[1])
    list = list.slice(0, tail.index)
  }
  const people = list.split('; ')
  const cut = !tail && list.length >= STALE_CUT && people.length < total
  if (cut) people.pop()
  const out: string[] = []
  for (const person of people) {
    const entry = staleEntry(person, t)
    if (entry == null) return null
    out.push(entry)
  }
  if (cut) more = total - out.length
  if (out.length === 0) return null
  const shown = out.join(t('payroll.server.peopleJoin'))
  return more > 0 ? t('payroll.server.andMore', { list: shown, count: more }) : shown
}

/** The tail 130 adds to a readiness refusal for a run, and 128's sentence about the people on full salary. */
function readinessTail(tail: string, t: Translate): string[] | null {
  const parts: string[] = []
  let rest = tail
  const who = /^ Paid by attendance and not ready: (.+?)(?: and (\d+) more)?\.(?= People on full salary|$)/.exec(rest)
  if (who) {
    parts.push(who[2]
      ? t('payroll.server.notReadyPeopleMore', { names: iso(who[1]), count: Number(who[2]) })
      : t('payroll.server.notReadyPeople', { names: iso(who[1]) }))
    rest = rest.slice(who[0].length)
  }
  if (rest === ' People on full salary in this run are not counted.') {
    parts.push(t('payroll.server.fullNotCounted'))
    rest = ''
  }
  return rest === '' ? parts : null
}

/**
 * Production's own send-to-review refusals, word for word (130's check passes them through): the live server's text
 * (role, not a draft, not generated) and the stand-in's (not a draft, not generated).
 */
const SEND_TO_REVIEW: Record<string, string> = {
  'Payroll runs are prepared and submitted for review by HR.': 'payroll.server.reviewRole',
  'Only a draft goes to review.': 'payroll.server.reviewNotDraft',
  'A run is sent to review from Draft - this one is not a draft any more.': 'payroll.server.reviewNotDraft',
  'Generate the payslips before sending the run to review.': 'payroll.server.reviewNotGenerated',
  'Nothing has been generated - generate the run before sending it to review.': 'payroll.server.reviewNotGenerated',
}

/**
 * A payroll refusal in the reader's language, or null when it is not one of the sentences above (show the server's
 * text then).
 */
export function payrollServerText(text: string | null | undefined, t: Translate): string | null {
  if (!text) return null
  let m: RegExpExecArray | null

  // readiness: Create (no tail), Generate and Approve for a run (script 130 names who holds it back)
  m = /^Attendance for (\d{4}-\d{2}) has (\d+) undecided anomal(?:y|ies) up to (\d{4}-\d{2}-\d{2}) \(late arrival, early departure or missing punch\)\. Decide them in Attendance > Anomalies before running payroll\.(.*)$/s.exec(text)
  if (m) {
    const tail = readinessTail(m[4], t)
    if (tail) return [t('payroll.server.readyAnomalies', { period: iso(m[1]), count: Number(m[2]), upTo: iso(m[3]) }), ...tail].join(' ')
  }
  m = /^Attendance for (\d{4}-\d{2}) has (\d+) days? with punches that the approved roster does not know and nobody has decided, up to (\d{4}-\d{2}-\d{2})\. Decide them in Attendance > Daily attendance before running payroll\.(.*)$/s.exec(text)
  if (m) {
    const tail = readinessTail(m[4], t)
    if (tail) return [t('payroll.server.readyUnrostered', { period: iso(m[1]), count: Number(m[2]), upTo: iso(m[3]) }), ...tail].join(' ')
  }
  m = /^Attendance for (\d{4}-\d{2}) is not ready for payroll up to (\d{4}-\d{2}-\d{2})\. Open the readiness check and clear the counts\.(.*)$/s.exec(text)
  if (m) {
    const tail = readinessTail(m[3], t)
    if (tail) return [t('payroll.server.readyNotReady', { period: iso(m[1]), upTo: iso(m[2]) }), ...tail].join(' ')
  }

  // a run out of date: Approve (script 103) and Send to review (script 130)
  m = /^This run is out of date: what (\d+) payslip\(s\) were computed from changed after it was generated \((.*)\)\. Regenerate the run, check it, then (approve it|send it to review)\.$/s.exec(text)
  if (m) {
    const what = staleWhat(m[2], Number(m[1]), t)
    if (what) return t(m[3] === 'approve it' ? 'payroll.server.staleApprove' : 'payroll.server.staleReview', { count: Number(m[1]), what })
  }
  m = /^A change was saved after the run was last generated\. Regenerate the run, check it, then (approve|send it to review)\.$/.exec(text)
  if (m) return t(m[1] === 'approve' ? 'payroll.server.changedApprove' : 'payroll.server.changedReview')
  // Approve's snapshot refusal, in 128's words and in 130's: only "regenerated after you opened it" is known
  if (/^The run was regenerated after you opened it( - a line was edited or a pay basis changed)?\. Open it again, check it, then approve\.$/.test(text))
    return t('payroll.server.regeneratedSinceOpened')
  if (text === 'Nobody changes their own pay, except the Owner and the Admin. Ask another person who may edit payroll.')
    return t('payroll.server.ownPay')
  m = /^This line now reads (\S+) \(the run was regenerated after you opened it\)\. Open the payslip again\.$/.exec(text)
  if (m) return t('payroll.server.lineNowReads', { amount: iso(m[1]) })
  m = /^Somebody changed this line after you opened it: it now reads (\S+), waiting for the run to be regenerated\. Open the payslip again\.$/.exec(text)
  if (m) return t('payroll.server.lineChangedMeanwhile', { amount: iso(m[1]) })
  m = /^(\d+) edited line\(s\) were computed differently after they were edited \((.*)\)\. HR keeps each edit \(saves it again\) or takes it back, then approve\.$/s.exec(text)
  if (m) return t('payroll.server.computedDifferently', { count: Number(m[1]), what: iso(m[2]) })
  const fixed = SEND_TO_REVIEW[text]
  if (fixed) return t(fixed)
  if (text === 'Saved. The run must be regenerated by someone who prepares payroll.') return t('payroll.server.notRegenerated')
  if (text === 'Saved, but the run could not be regenerated. Regenerate it from the run page.') return t('payroll.server.regenerateFailed')
  return null
}

/** What 128's generator adds to a deduction it cut to the basic paid for the month. */
const CAPPED = " - capped: the month's unpaid deductions never exceed the basic paid for it"

/** The note of a line the generator wrote, in the reader's language, or null (show the note as written). */
export function payslipLineNote(note: string | null | undefined, t: Translate): string | null {
  if (!note) return null
  if (note.endsWith(CAPPED)) {
    const base = lineNote(note.slice(0, -CAPPED.length), t)
    return base == null ? null : `${base}${t('payroll.note.capped')}`
  }
  return lineNote(note, t)
}

function lineNote(note: string, t: Translate): string | null {
  switch (note) {
    case 'NSSF employee share on the wage base': return t('payroll.note.nssfEmployee')
    case 'NSSF employer share (all schemes)': return t('payroll.note.nssfEmployer')
    case 'Income tax, annualised then divided by 12': return t('payroll.note.incomeTax')
  }
  let m = /^Remaining after this: 0\.00 \((\d+\.\d{2}) more than was still owed on the advance\)$/.exec(note)
  if (m) return t('payroll.note.remainingAbove', { above: iso(m[1]) })
  m = /^Remaining after this: (-?\d+\.\d{2})$/.exec(note)
  if (m) return t('payroll.note.remaining', { amount: iso(m[1]) })
  m = /^Instalment of (\d+\.\d{2}) capped at the net: (\d+\.\d{2}) carried to the next run\. Remaining after this: (-?\d+\.\d{2})$/.exec(note)
  if (m) return t('payroll.note.instalmentCapped', { wanted: iso(m[1]), carried: iso(m[2]), amount: iso(m[3]) })
  // the attendance and salary lines (128's Generate): the line that tells attendance from full salary prints these
  m = /^(\d+(?:\.\d+)?) unpaid day\(s\)$/.exec(note)
  if (m) return t('payroll.note.unpaidDays', { days: iso(m[1]) })
  m = /^Sick pay tiers: (\d+(?:\.\d+)?) day\(s\) unpaid portion$/.exec(note)
  if (m) return t('payroll.note.sickTiers', { days: iso(m[1]) })
  m = /^(\d+(?:\.\d+)?) day\(s\) short across (\d+) date\(s\)$/.exec(note)
  if (m) return t('payroll.note.shortDays', { days: iso(m[1]), dates: Number(m[2]) })
  m = /^Prorated (\d+)\/(\d+) of the month \((\d+\.\d{2})\): (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/.exec(note)
  if (m) return t('payroll.note.prorated', { covered: iso(m[1]), days: iso(m[2]), share: iso(m[3]), from: iso(m[4]), to: iso(m[5]) })
  m = /^Tips of (\d{4}-\d{2}-\d{2})$/.exec(note)
  if (m) return t('payroll.note.tips', { date: iso(m[1]) })
  return null
}

/* ── the payslip's own notes (PAYSLIP.Notes) ─────────────────────────────────────────────────────────────────────── */

/**
 * The live server's supplemental generator writes this on EVERY payslip it makes (handoff trap 50): a standing fact
 * about an off-cycle run, not a warning. 128's re-application of the edits keeps it unless the net turns negative.
 */
export const OFF_CYCLE_NOTE = 'Off-cycle payment. Statutory contributions are not computed on supplemental runs.'

/** The warnings 128's generator writes (space-joined, in this order); each is a key of payroll.slipNote. */
const NOTE_PARTS: { re: RegExp; key: string; values?: (m: RegExpExecArray) => Record<string, unknown> }[] = [
  { re: /^Settlement only: left on (\d{4}-\d{2}-\d{2})\.(?:\s+|$)/, key: 'settlementOnly', values: (m) => ({ date: iso(m[1]) }) },
  { re: /^NO BASIC SALARY ON FILE\.(?:\s+|$)/, key: 'noBasic' },
  { re: /^THE SAME SALARY COMPONENT RUNS IN TWO CURRENCIES OVER THE SAME DAYS - check the salary tab\.(?:\s+|$)/, key: 'twoCurrencies' },
  { re: /^NEGATIVE NET - review deductions\.(?:\s+|$)/, key: 'negativeNet' },
]

/** The payslip's notes less the standing off-cycle note: what warns (null when nothing does), as the server wrote it. */
export function payslipWarning(notes: string | null | undefined): string | null {
  const rest = (notes ?? '').replace(OFF_CYCLE_NOTE, '').trim()
  return rest === '' ? null : rest
}

/**
 * A payslip's notes in the reader's language: `warning` (shown with ⚠, named in the Approve dialog) and `info` (the
 * off-cycle note, shown plainly). A part not recognised stays as the server wrote it, in the warning.
 */
export function payslipNotes(notes: string | null | undefined, t: Translate): { warning: string | null; info: string | null } {
  const info = notes?.includes(OFF_CYCLE_NOTE) ? t('payroll.slipNote.offCycle') : null
  let rest = payslipWarning(notes)
  if (rest == null) return { warning: null, info }
  const out: string[] = []
  while (rest !== '') {
    const part = NOTE_PARTS.find((p) => p.re.test(rest as string))
    if (!part) {
      out.push(rest)
      break
    }
    const m = part.re.exec(rest) as RegExpExecArray
    out.push(t(`payroll.slipNote.${part.key}`, part.values?.(m)))
    rest = rest.slice(m[0].length)
  }
  return { warning: out.join(' '), info }
}

/** The SIS card's own fixed sentences the server also writes into an attempt of the log (script 127), word for word. */
const SIS_FIXED: Record<string, string> = {
  'Not sent: the SIS link was off when the run was approved. Turn it on, then use "Post to SIS".': 'sis.run.msg.linkOffAtApproval',
  'Not sent: the SIS link is off.': 'sis.run.msg.linkOff',
  'Not sent to SIS yet.': 'sis.run.msg.notSent',
  'The last attempt stopped before SIS answered. Retry: it looks in SIS first, so nothing is posted twice.': 'sis.run.msg.stoppedHalfWay',
  'SIS has no USD currency. Add it in SIS (Currencies).': 'sis.run.problem.noUsd',
  'USD is inactive in SIS. Activate it in SIS (Currencies).': 'sis.run.problem.usdInactive',
  'Nothing to post: every branch\'s total is 0 or less.': 'sis.run.problem.nothingAllZero',
  'Nothing to post: the run has no payslip lines.': 'sis.run.problem.nothingNoLines',
}

/** "A, B and C" / "A, B and 3 more" (the planner's list of names) in the reader's words; each name isolated. */
function namesList(list: string, t: Translate): string {
  const join = t('sis.run.problem.namesJoin')
  const more = / and (\d+) more$/.exec(list)
  if (more) {
    const names = list.slice(0, more.index).split(', ').map(iso).join(join)
    return t('sis.run.problem.namesMore', { names, count: Number(more[1]) })
  }
  const last = list.lastIndexOf(' and ')
  if (last < 0) return iso(list)
  const head = list.slice(0, last).split(', ').map(iso).join(join)
  return t('sis.run.problem.namesLast', { names: head, last: iso(list.slice(last + 5)) })
}

/** One problem at the start of `rest`: its words and its length; null when it is not one this page knows. */
function sisProblemAt(rest: string, t: Translate): { said: string; length: number } | null {
  let m: RegExpExecArray | null
  // script 133: an HRMS branch with a cost and no SIS branch
  m = /^Match the branch (.+?) with SIS first\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.matchFirst', { branch: iso(m[1]) }), length: m[0].length }
  // script 133: staff with no branch, and no "Employees with no branch go to"
  m = /^Give a branch to (.+?), or choose where employees with no branch go\.\s*/.exec(rest)
  if (m) {
    const who = m[1]
    const count = /^the (\d+) employees with no branch$/.exec(who)
    const said = who === 'the employee with no branch'
      ? t('sis.run.problem.giveBranchCount', { count: 1 })
      : count
        ? t('sis.run.problem.giveBranchCount', { count: Number(count[1]) })
        : t('sis.run.problem.giveBranchNames', { names: namesList(who, t) })
    return { said, length: m[0].length }
  }
  m = /^The SIS branch "(.+?)" \(for (.+?)\) is not one of the SIS user's active branches\. (?:Match|Choose) another on the SIS link page, or give the SIS user that branch\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.notUsersBranch', { name: iso(m[1]), branches: iso(m[2]) }), length: m[0].length }
  m = /^SIS has no expense category "(.+?)"\. Add it in SIS \(Expense categories\) or change the category on the SIS link page\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.noCategory', { name: iso(m[1]) }), length: m[0].length }
  m = /^The SIS expense category "(.+?)" is inactive\. Make it active in SIS\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.categoryInactive', { name: iso(m[1]) }), length: m[0].length }
  m = /^The run has no frozen rate from (\S+) to USD, so its total cannot be given in USD\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.noRate', { currency: iso(m[1]) }), length: m[0].length }
  // script 127's sentences (attempts made before 133 still carry them)
  m = /^(1 employee has|(\d+) employees have) no branch\. Choose a default SIS branch on the SIS link page\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.noBranch', { count: m[2] ? Number(m[2]) : 1 }), length: m[0].length }
  m = /^(.+?) has no SIS branch\. Choose one on the SIS link page \(or a default SIS branch\)\.\s*/.exec(rest)
  if (m) return { said: t('sis.run.problem.noSisBranch', { branch: iso(m[1]) }), length: m[0].length }
  for (const [text, key] of Object.entries(SIS_FIXED)) {
    if (rest.startsWith(text)) {
      const after = rest.slice(text.length)
      const gap = /^\s*/.exec(after)![0].length
      if (after === '' || gap > 0) return { said: t(key), length: text.length + gap }
    }
  }
  return null
}

/**
 * The SIS card's problems (the planner's sentences: an HRMS branch not matched with SIS, staff with no branch, a SIS
 * branch the SIS user may not post to, SIS's category and USD, nothing to post), alone or joined by a space (a failed
 * attempt's message), and the fixed sentences an attempt of the log carries ("the link was off", "not sent yet"). Null
 * when any part is something else: the caller shows the server's text then.
 */
export function sisProblemsText(text: string | null | undefined, t: Translate): string | null {
  if (!text) return null
  const out: string[] = []
  let rest = text.trim()
  while (rest !== '') {
    const part = sisProblemAt(rest, t)
    if (!part) return null
    out.push(part.said)
    rest = rest.slice(part.length)
  }
  return out.length > 0 ? out.join(' ') : null
}
