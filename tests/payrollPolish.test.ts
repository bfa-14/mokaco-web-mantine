/**
 * SCRIPT 130 — script 128 polished on the web: the server's English sentences read in the page's language (readiness for
 * a run with the people who hold it back, a run out of date, a run regenerated after the list was read, one's own pay,
 * the statutory and advance line notes, the SIS card's branch sentences), the Approve dialog that knows the run reads out
 * of date, "N people set otherwise" counting only those who differ, who would hold a run back after a change to
 * attendance, the server's times compared to the tenth of a microsecond, the types "Add a line" offers, and the payslip
 * links that survive a regenerate. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addLineTypeGroups, approveState, laterThan, notReadyAfterChange, notReadyCounts, payslipHref, peopleSetOtherwise,
} from '../src/pages/payroll/payrollEdits.ts'
import {
  OFF_CYCLE_NOTE, payrollServerText, payslipLineNote, payslipNotes, payslipWarning, sisProblemsText,
} from '../src/pages/payroll/payrollServerWords.ts'
import i18next from 'i18next'
import en from '../src/i18n/en.json' with { type: 'json' }
import ar from '../src/i18n/ar.json' with { type: 'json' }
import type { PayrollComponentType, PayrollRunPerson } from '../src/types/payroll.ts'

/** A stand-in for i18next: "key{json}" so every value that reached the sentence is visible. */
const t = (key: string, options?: Record<string, unknown>) => (options ? `${key}${JSON.stringify(options)}` : key)
const ISO = (s: string) => `\u2068${s}\u2069`

test('the readiness refusal for a run, with the people who hold it back and the full-salary note, is translated whole', () => {
  const text = 'Attendance for 2026-11 has 3 undecided anomalies up to 2026-11-28 (late arrival, early departure or missing punch). '
    + 'Decide them in Attendance > Anomalies before running payroll. Paid by attendance and not ready: Rami Haddad (2), Lina Saab (1). '
    + 'People on full salary in this run are not counted.'
  assert.equal(payrollServerText(text, t), [
    `payroll.server.readyAnomalies${JSON.stringify({ period: ISO('2026-11'), count: 3, upTo: ISO('2026-11-28') })}`,
    `payroll.server.notReadyPeople${JSON.stringify({ names: ISO('Rami Haddad (2), Lina Saab (1)') })}`,
    'payroll.server.fullNotCounted',
  ].join(' '))
})

test('the readiness refusals of Create (no tail), of days not on the roster and the general one, and "and N more"', () => {
  assert.equal(payrollServerText('Attendance for 2026-11 has 1 undecided anomaly up to 2026-11-28 (late arrival, early departure or missing punch). Decide them in Attendance > Anomalies before running payroll.', t),
    `payroll.server.readyAnomalies${JSON.stringify({ period: ISO('2026-11'), count: 1, upTo: ISO('2026-11-28') })}`)
  assert.equal(payrollServerText('Attendance for 2026-11 has 2 days with punches that the approved roster does not know and nobody has decided, up to 2026-11-28. Decide them in Attendance > Daily attendance before running payroll. People on full salary in this run are not counted.', t),
    `payroll.server.readyUnrostered${JSON.stringify({ period: ISO('2026-11'), count: 2, upTo: ISO('2026-11-28') })} payroll.server.fullNotCounted`)
  assert.equal(payrollServerText('Attendance for 2026-11 is not ready for payroll up to 2026-11-28. Open the readiness check and clear the counts. Paid by attendance and not ready: A (1), B (1), C (2), D (1), E (4) and 3 more.', t),
    `payroll.server.readyNotReady${JSON.stringify({ period: ISO('2026-11'), upTo: ISO('2026-11-28') })} `
    + `payroll.server.notReadyPeopleMore${JSON.stringify({ names: ISO('A (1), B (1), C (2), D (1), E (4)'), count: 3 })}`)
  // something else after the sentence: not recognised, shown as the server wrote it
  assert.equal(payrollServerText('Attendance for 2026-11 is not ready for payroll up to 2026-11-28. Open the readiness check and clear the counts. Something new.', t), null)
})

test('a run out of date, at Approve and at Send to review, names each person and what changed in the reader\'s words', () => {
  const what = (verb: string) => `This run is out of date: what 2 payslip(s) were computed from changed after it was generated (Rami Haddad: Attendance, LineEdits; the run: Settings). Regenerate the run, check it, then ${verb}.`
  const list = `${ISO('Rami Haddad')}: payroll.run.source.Attendancepayroll.server.listJoinpayroll.run.source.LineEdits`
    + 'payroll.server.peopleJoin' + 'payroll.server.theRun: payroll.run.source.Settings'
  assert.equal(payrollServerText(what('approve it'), t), `payroll.server.staleApprove${JSON.stringify({ count: 2, what: list })}`)
  assert.equal(payrollServerText(what('send it to review'), t), `payroll.server.staleReview${JSON.stringify({ count: 2, what: list })}`)
  // a source the page does not know: the server's sentence as it is
  assert.equal(payrollServerText('This run is out of date: what 1 payslip(s) were computed from changed after it was generated (X: Weather). Regenerate the run, check it, then approve it.', t), null)
})

test('a long list of people out of date: Send to review\'s "and N more", Approve\'s cut at 900 characters', () => {
  const entries = Array.from({ length: 40 }, (_, i) => `Employee Number ${String(i + 1).padStart(2, '0')}: Roster`)
  const one = (i: number) => `${ISO(`Employee Number ${String(i + 1).padStart(2, '0')}`)}: payroll.run.source.Roster`
  // 130's send to review: ten people, then "and 30 more"
  const review = `This run is out of date: what 40 payslip(s) were computed from changed after it was generated (${entries.slice(0, 10).join('; ')} and 30 more). Regenerate the run, check it, then send it to review.`
  assert.equal(payrollServerText(review, t), `payroll.server.staleReview${JSON.stringify({
    count: 40, what: `payroll.server.andMore${JSON.stringify({ list: Array.from({ length: 10 }, (_, i) => one(i)).join('payroll.server.peopleJoin'), count: 30 })}` })}`)
  // Approve cuts at 900 characters, here inside the 33rd entry: 32 shown, 8 more
  const cut = entries.join('; ').slice(0, 900)
  assert.match(cut, /Employee Number 32: Roster; Empl$/)
  const approve = `This run is out of date: what 40 payslip(s) were computed from changed after it was generated (${cut}). Regenerate the run, check it, then approve it.`
  assert.equal(payrollServerText(approve, t), `payroll.server.staleApprove${JSON.stringify({
    count: 40, what: `payroll.server.andMore${JSON.stringify({ list: Array.from({ length: 32 }, (_, i) => one(i)).join('payroll.server.peopleJoin'), count: 8 })}` })}`)
  // a short list is never cut
  assert.equal(payrollServerText('This run is out of date: what 1 payslip(s) were computed from changed after it was generated (A: Roster). Regenerate the run, check it, then approve it.', t),
    `payroll.server.staleApprove${JSON.stringify({ count: 1, what: `${ISO('A')}: payroll.run.source.Roster` })}`)
})

test('production\'s own send-to-review refusals are translated, the live server\'s words and the stand-in\'s', () => {
  assert.equal(payrollServerText('Payroll runs are prepared and submitted for review by HR.', t), 'payroll.server.reviewRole')
  assert.equal(payrollServerText('Only a draft goes to review.', t), 'payroll.server.reviewNotDraft')
  assert.equal(payrollServerText('A run is sent to review from Draft - this one is not a draft any more.', t), 'payroll.server.reviewNotDraft')
  assert.equal(payrollServerText('Generate the payslips before sending the run to review.', t), 'payroll.server.reviewNotGenerated')
  assert.equal(payrollServerText('Nothing has been generated - generate the run before sending it to review.', t), 'payroll.server.reviewNotGenerated')
})

test('"and N more" and the new notes read in both languages through the app\'s own i18next, the full-salary header too', async () => {
  const i18n = i18next.createInstance()
  await i18n.init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: 'en', fallbackLng: 'en', interpolation: { escapeValue: false } })
  const enT = i18n.getFixedT('en')
  const arT = i18n.getFixedT('ar')
  assert.equal(enT('payroll.server.andMore', { list: 'A', count: 3 }), 'A and 3 more')
  for (const count of [1, 2, 3, 11, 100]) {
    const arabic = arT('payroll.server.andMore', { list: 'A', count })
    assert.ok(arabic.startsWith('A و') && /[؀-ۿ]/.test(arabic), `${count}: ${arabic}`)
  }
  for (const key of ['payroll.slipNote.offCycle', 'payroll.slipNote.negativeNet', 'payroll.note.unpaidDays', 'payroll.note.tips',
    'payroll.server.reviewRole', 'payroll.edit.savedNotGenerated', 'payroll.people.ownBlocked'])
    assert.ok(/[؀-ۿ]/.test(arT(key, { days: '2', date: 'x' })), key)
  // the Arabic header of a full-salary payslip names what was not deducted (the deductions table is right below it)
  assert.match(arT('payroll.slip.attNotDeducted'), /الحضور/)
  assert.doesNotMatch(arT('payroll.slip.attNotDeducted'), /لم يُخصم شيء/)
})

test('the snapshot refusal says only that the run was regenerated, in 128\'s words and in 130\'s', () => {
  assert.equal(payrollServerText('The run was regenerated after you opened it - a line was edited or a pay basis changed. Open it again, check it, then approve.', t), 'payroll.server.regeneratedSinceOpened')
  assert.equal(payrollServerText('The run was regenerated after you opened it. Open it again, check it, then approve.', t), 'payroll.server.regeneratedSinceOpened')
  assert.equal(payrollServerText('A change was saved after the run was last generated. Regenerate the run, check it, then approve.', t), 'payroll.server.changedApprove')
  assert.equal(payrollServerText('A change was saved after the run was last generated. Regenerate the run, check it, then send it to review.', t), 'payroll.server.changedReview')
  assert.equal(payrollServerText('Nobody changes their own pay, except the Owner and the Admin. Ask another person who may edit payroll.', t), 'payroll.server.ownPay')
  assert.equal(payrollServerText('This line now reads 69.00 (the run was regenerated after you opened it). Open the payslip again.', t),
    `payroll.server.lineNowReads${JSON.stringify({ amount: ISO('69.00') })}`)
  assert.equal(payrollServerText('Saved. The run must be regenerated by someone who prepares payroll.', t), 'payroll.server.notRegenerated')
  assert.equal(payrollServerText('Something else entirely.', t), null)
  assert.equal(payrollServerText(null, t), null)
})

test('the statutory and advance line notes are translated, the employee\'s printed payslip included; other notes are not', () => {
  assert.equal(payslipLineNote('NSSF employee share on the wage base', t), 'payroll.note.nssfEmployee')
  assert.equal(payslipLineNote('NSSF employer share (all schemes)', t), 'payroll.note.nssfEmployer')
  assert.equal(payslipLineNote('Income tax, annualised then divided by 12', t), 'payroll.note.incomeTax')
  assert.equal(payslipLineNote('Remaining after this: 400.00', t), `payroll.note.remaining${JSON.stringify({ amount: ISO('400.00') })}`)
  assert.equal(payslipLineNote('Remaining after this: 0.00 (100.00 more than was still owed on the advance)', t),
    `payroll.note.remainingAbove${JSON.stringify({ above: ISO('100.00') })}`)
  assert.equal(payslipLineNote('Instalment of 200.00 capped at the net: 50.00 carried to the next run. Remaining after this: 450.00', t),
    `payroll.note.instalmentCapped${JSON.stringify({ wanted: ISO('200.00'), carried: ISO('50.00'), amount: ISO('450.00') })}`)
  assert.equal(payslipLineNote('Other dues on separation', t), null)
})

test('the attendance, salary and tips notes of the generator are translated too (the employee prints them)', () => {
  assert.equal(payslipLineNote('2.00 unpaid day(s)', t), `payroll.note.unpaidDays${JSON.stringify({ days: ISO('2.00') })}`)
  assert.equal(payslipLineNote('Sick pay tiers: 1.5 day(s) unpaid portion', t), `payroll.note.sickTiers${JSON.stringify({ days: ISO('1.5') })}`)
  assert.equal(payslipLineNote('2 day(s) short across 3 date(s)', t), `payroll.note.shortDays${JSON.stringify({ days: ISO('2'), dates: 3 })}`)
  assert.equal(payslipLineNote('Prorated 15/31 of the month (0.48): 2026-08-01 to 2026-08-15', t),
    `payroll.note.prorated${JSON.stringify({ covered: ISO('15'), days: ISO('31'), share: ISO('0.48'), from: ISO('2026-08-01'), to: ISO('2026-08-15') })}`)
  assert.equal(payslipLineNote('Tips of 2026-11-14', t), `payroll.note.tips${JSON.stringify({ date: ISO('2026-11-14') })}`)
  // a deduction the generator cut to the basic keeps its own note, then says so
  assert.equal(payslipLineNote("2.00 unpaid day(s) - capped: the month's unpaid deductions never exceed the basic paid for it", t),
    `payroll.note.unpaidDays${JSON.stringify({ days: ISO('2.00') })}payroll.note.capped`)
  assert.equal(payslipLineNote("Something - capped: the month's unpaid deductions never exceed the basic paid for it", t), null)
  assert.equal(payslipLineNote('Prorated 15/31 of the month: 2026-08-01 to 2026-08-15', t), null)
})

test('the live supplemental generator\'s off-cycle note is no warning; the warnings are translated, unknown ones kept', () => {
  assert.equal(payslipWarning(OFF_CYCLE_NOTE), null)
  assert.deepEqual(payslipNotes(OFF_CYCLE_NOTE, t), { warning: null, info: 'payroll.slipNote.offCycle' })
  assert.deepEqual(payslipNotes('NEGATIVE NET - review deductions.', t), { warning: 'payroll.slipNote.negativeNet', info: null })
  assert.deepEqual(payslipNotes('Settlement only: left on 2026-11-10. NEGATIVE NET - review deductions.', t),
    { warning: `payroll.slipNote.settlementOnly${JSON.stringify({ date: ISO('2026-11-10') })} payroll.slipNote.negativeNet`, info: null })
  assert.deepEqual(payslipNotes('NO BASIC SALARY ON FILE. THE SAME SALARY COMPONENT RUNS IN TWO CURRENCIES OVER THE SAME DAYS - check the salary tab.', t),
    { warning: 'payroll.slipNote.noBasic payroll.slipNote.twoCurrencies', info: null })
  // a note the page does not know stays as the server wrote it, and still warns
  assert.deepEqual(payslipNotes('NEGATIVE NET - review deductions. Something new.', t), { warning: 'payroll.slipNote.negativeNet Something new.', info: null })
  assert.equal(payslipWarning('Something new.'), 'Something new.')
  assert.deepEqual(payslipNotes(null, t), { warning: null, info: null })
  assert.deepEqual(payslipNotes('  ', t), { warning: null, info: null })
})

test('the SIS card\'s branch sentences, alone or joined in a failed attempt, are translated; anything else is not', () => {
  assert.equal(sisProblemsText('Hamra has no SIS branch. Choose one on the SIS link page (or a default SIS branch).', t),
    `sis.run.problem.noSisBranch${JSON.stringify({ branch: ISO('Hamra') })}`)
  assert.equal(sisProblemsText('3 employees have no branch. Choose a default SIS branch on the SIS link page. Hamra has no SIS branch. Choose one on the SIS link page (or a default SIS branch).', t),
    `sis.run.problem.noBranch${JSON.stringify({ count: 3 })} sis.run.problem.noSisBranch${JSON.stringify({ branch: ISO('Hamra') })}`)
  assert.equal(sisProblemsText('1 employee has no branch. Choose a default SIS branch on the SIS link page.', t), `sis.run.problem.noBranch${JSON.stringify({ count: 1 })}`)
  assert.equal(sisProblemsText('Invalid email or password.', t), null)
  // the log's "link was off" attempt, in the card's own words
  assert.equal(sisProblemsText('Not sent: the SIS link was off when the run was approved. Turn it on, then use "Post to SIS".', t), 'sis.run.msg.linkOffAtApproval')
})

test('the Approve dialog refuses to go on while the run reads out of date (after a reload, before the other states)', () => {
  const base = { loading: false, snapshotGeneratedAt: 'g1', headerGeneratedAt: 'g1', changeCount: 0, blocked: false, ticked: false, early: false, earlyConfirmed: false }
  assert.equal(approveState({ ...base, stale: true }), 'Stale')
  assert.equal(approveState({ ...base, stale: true, blocked: true }), 'Stale')
  assert.equal(approveState({ ...base, stale: true, headerGeneratedAt: 'g2' }), 'Reload')
  assert.equal(approveState({ ...base, stale: false }), 'Ready')
  assert.equal(approveState(base), 'Ready')
})

test('"N people set otherwise" counts only the people whose own basis differs from the run\'s', () => {
  const rows = [{ basis: 'Attendance' as const }, { basis: 'Full' as const }, { basis: 'Full' as const }]
  assert.equal(peopleSetOtherwise(rows, 'Full'), 1)
  assert.equal(peopleSetOtherwise(rows, 'Attendance'), 2)
  assert.equal(peopleSetOtherwise([], 'Full'), 0)
  assert.equal(peopleSetOtherwise(null, 'Attendance'), 0)
})

const person = (over: Partial<PayrollRunPerson>): PayrollRunPerson => ({
  employeeId: 1, employeeName: 'Rami', branchName: 'Hamra', basis: 'Full', isOwn: false, ownReason: null, payslipId: null, countedUpTo: '2026-11-28',
  unprocessedPunches: 0, openAnomalies: 0, pendingCorrections: 0, rosteredDaysWithNoRecord: 0, undecidedExitVariances: 0, undecidedAnomalies: 0,
  undecidedUnrosteredDays: 0, unrosteredDaysBlock: false, isReady: true, ...over,
})

test('what holds a person\'s month back, and who would hold the run back after a change to attendance', () => {
  const rami = person({ employeeId: 1, undecidedAnomalies: 2, openAnomalies: 1, undecidedUnrosteredDays: 3, unrosteredDaysBlock: false, isReady: false })
  assert.deepEqual(notReadyCounts(rami), [{ key: 'openAnomalies', count: 1 }, { key: 'undecidedAnomalies', count: 2 }])
  assert.deepEqual(notReadyCounts({ ...rami, unrosteredDaysBlock: true }).at(-1), { key: 'unrostered', count: 3 })
  const lina = person({ employeeId: 2, isOwn: true, basis: 'Attendance', pendingCorrections: 1, isReady: false })
  const sami = person({ employeeId: 3 })
  const people = [rami, lina, sami]
  assert.deepEqual(notReadyAfterChange(people, { employeeId: 1, basisAfter: 'Attendance' }).map((p) => p.employeeId), [1])
  assert.deepEqual(notReadyAfterChange(people, { employeeId: 3, basisAfter: 'Attendance' }), [])
  assert.deepEqual(notReadyAfterChange(people, { employeeId: 1, basisAfter: 'Full' }), [])
  // the run to attendance: those who follow the run (Lina has her own basis and is counted already)
  assert.deepEqual(notReadyAfterChange(people, { employeeId: null, basisAfter: 'Attendance' }).map((p) => p.employeeId), [1])
})

test('the server\'s times are compared to the tenth of a microsecond, not to the millisecond of a Date', () => {
  assert.equal(laterThan('2026-11-29T10:00:00.1234568', '2026-11-29T10:00:00.1234567'), true)
  assert.equal(laterThan('2026-11-29T10:00:00.1234567', '2026-11-29T10:00:00.1234567'), false)
  assert.equal(laterThan('2026-11-29T10:00:01', '2026-11-29T10:00:00.9999999'), true)
  assert.equal(laterThan('2026-11-29T10:00:00.5', '2026-11-29T10:00:00.45'), true)
  assert.equal(laterThan(null, '2026-11-29T10:00:00'), false)
  assert.equal(laterThan('2026-11-29T10:00:00', null), false)
})

const ct = (componentTypeId: number, name: string, category: string, systemCode: string | null, isActive = true): PayrollComponentType =>
  ({ componentTypeId, name, category, systemCode, isActive, sign: category === 'Earning' ? 1 : -1, isStanding: false })

test('"Add a line" lists the statutory and system types first, the company\'s own next, and last the ones that duplicate a system line', () => {
  const types = [
    ct(1, 'Basic', 'Earning', null), ct(9, 'Basic Salary', 'Earning', 'BASIC'), ct(3, 'Bonus', 'Earning', null),
    ct(8, 'NSSF', 'Deduction', null), ct(17, 'NSSF Employee Share', 'Deduction', 'NSSF_EMPLOYEE'), ct(18, 'NSSF Employer Share', 'EmployerCost', 'NSSF_EMPLOYER'),
    ct(15, 'Income Tax', 'Deduction', 'INCOME_TAX'), ct(6, 'Unpaid Leave', 'Deduction', null), ct(20, 'Unpaid Leave Deduction', 'Deduction', 'UNPAID_LEAVE'),
    ct(7, 'Advance Repayment', 'Deduction', 'ADVANCE'), ct(2, 'Transport Allowance', 'Earning', null), ct(4, 'Overtime', 'Earning', 'OVERTIME'),
    ct(30, 'Old thing', 'Earning', null, false),
  ]
  const g = addLineTypeGroups(types, ['NSSF_EMPLOYEE', 'NSSF_EMPLOYER'], 'Primary')
  assert.deepEqual(g.statutory.map((x) => x.name), ['Income Tax'])                 // NSSF is on the payslip already
  assert.deepEqual(g.system.map((x) => x.name), ['Basic Salary', 'Overtime', 'Unpaid Leave Deduction'])   // never ADVANCE
  assert.deepEqual(g.other.map((x) => x.name), ['Bonus', 'Transport Allowance'])
  assert.deepEqual(g.legacy.map((x) => `${x.type.name} ~ ${x.like.name}`), ['Basic ~ Basic Salary', 'NSSF ~ NSSF Employee Share', 'Unpaid Leave ~ Unpaid Leave Deduction'])
  // a supplemental computes no NSSF or tax
  assert.deepEqual(addLineTypeGroups(types, [], 'Supplemental').statutory, [])
})

test('a payslip link carries the run and the person, so it survives a regenerate; My payslips says so too', () => {
  assert.equal(payslipHref(41, 7, 12), '/payroll/payslips/41?run=7&emp=12')
  assert.equal(payslipHref(41, 7, 12, true), '/payroll/payslips/41?run=7&emp=12&mine=1')
  assert.equal(payslipHref(41), '/payroll/payslips/41')
})
