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
 *     or at "Send to review", a change saved after the last generation, a run regenerated after the Owner's list was read,
 *     nobody changes their own pay, a line changed meanwhile, edits computed differently, a change saved and not
 *     regenerated).
 *   - payslipLineNote: the notes the generator writes on statutory and advance lines (the employee prints them too).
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

/** "Rami Haddad: Attendance, LineEdits; the run: Settings" in the reader's words; null when a part is not recognised. */
function staleWhat(list: string, t: Translate): string | null {
  const people = list.split('; ')
  const out: string[] = []
  for (const person of people) {
    const at = person.lastIndexOf(': ')
    if (at < 0) return null
    const name = person.slice(0, at)
    const sources = person.slice(at + 2).split(', ')
    if (sources.some((s) => !SOURCES.has(s))) return null
    const who = name === 'the run' ? t('payroll.server.theRun') : iso(name)
    out.push(`${who}: ${sources.map((s) => t(`payroll.run.source.${s}`)).join(t('payroll.server.listJoin'))}`)
  }
  return out.join(t('payroll.server.peopleJoin'))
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
    const what = staleWhat(m[2], t)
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
  if (text === 'Saved. The run must be regenerated by someone who prepares payroll.') return t('payroll.server.notRegenerated')
  if (text === 'Saved, but the run could not be regenerated. Regenerate it from the run page.') return t('payroll.server.regenerateFailed')
  return null
}

/** The note of a statutory or advance line in the reader's language, or null (show the note as written). */
export function payslipLineNote(note: string | null | undefined, t: Translate): string | null {
  if (!note) return null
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
  return null
}

/**
 * The SIS card's problems (script 127's planner): "Hamra has no SIS branch. ..." and "3 employees have no branch. ...",
 * alone or joined by a space (a failed attempt's message), and the "link was off" sentences an attempt of the log carries.
 * Null when any part is something else.
 */
/** The SIS card's own fixed sentences the server also writes into an attempt of the log (script 127), word for word. */
const SIS_FIXED: Record<string, string> = {
  'Not sent: the SIS link was off when the run was approved. Turn it on, then use "Post to SIS".': 'sis.run.msg.linkOffAtApproval',
  'Not sent: the SIS link is off.': 'sis.run.msg.linkOff',
}

export function sisProblemsText(text: string | null | undefined, t: Translate): string | null {
  if (!text) return null
  const fixed = SIS_FIXED[text.trim()]
  if (fixed) return t(fixed)
  const out: string[] = []
  let rest = text.trim()
  while (rest !== '') {
    let m = /^(1 employee has|(\d+) employees have) no branch\. Choose a default SIS branch on the SIS link page\.\s*/.exec(rest)
    if (m) {
      out.push(t('sis.run.problem.noBranch', { count: m[2] ? Number(m[2]) : 1 }))
      rest = rest.slice(m[0].length)
      continue
    }
    m = /^(.+?) has no SIS branch\. Choose one on the SIS link page \(or a default SIS branch\)\.\s*/.exec(rest)
    if (m) {
      out.push(t('sis.run.problem.noSisBranch', { branch: iso(m[1]) }))
      rest = rest.slice(m[0].length)
      continue
    }
    return null
  }
  return out.length > 0 ? out.join(' ') : null
}
