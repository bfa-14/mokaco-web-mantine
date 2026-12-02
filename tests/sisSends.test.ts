/**
 * A SEND TO SIS IS NEVER SILENT (API script 133), AS THE PAGES SHOW IT: the run page says "Not posted to SIS" for
 * every approved run not posted, with SIS's own words per row of the last attempt; "Check with SIS" gives a verdict
 * and each row's answer; the send log words each send's kind and end (a clean check is good, a check SIS says it SAVED
 * is not); the summary and the runs list mark the runs not posted; the server's sentences are given in the page's
 * words (new planner sentences, the check's, the log's), SIS's own words kept as SIS wrote them, and the old "Retry" /
 * "Post to SIS" named "Send again". Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import i18next from 'i18next'
import {
  parseSisErrors,
  prettyJson,
  sisCanCheck,
  sisCardTag,
  sisCheckAnswer,
  sisCheckAnswerTone,
  sisCheckShowsTotals,
  sisCheckTone,
  sisLastAnswers,
  sisNotPostedRunIds,
  sisBookingTone,
  sisRowRefused,
  sisSendKindKey,
  sisSendPath,
  sisSendTag,
  sisSummaryRunWhat,
  sisSummaryTone,
  sisWhat,
} from '../src/pages/payroll/sisSendRules.ts'
import { sisProblemsText } from '../src/pages/payroll/payrollServerWords.ts'
import { sisShownRows } from '../src/pages/payroll/sisPostingRules.ts'
import { sisSay, sisServerText } from '../src/pages/payroll/sisServerWords.ts'
import type { SisCheckRow, SisPostingAttempt, SisPostingRowRecord, SisRunView, SisSendRow, SisSummary } from '../src/types/sis.ts'
import en from '../src/i18n/en.json' with { type: 'json' }
import ar from '../src/i18n/ar.json' with { type: 'json' }

const t = (key: string, options?: Record<string, unknown>) => (options ? `${key}${JSON.stringify(options)}` : key)
const ISO = (v: string) => `⁨${v}⁩`

function view(over: Partial<SisRunView> = {}): SisRunView {
  return {
    payrollRunId: 1584, runStatus: 'Approved', linkEnabled: true, state: 'failed', message: 'SIS refused the expenses: ...', messageCode: null,
    expenseNumbers: null, canPost: true, retryAfterUtc: null, sisAddress: 'http://localhost:15000', approvedOn: '2026-12-01T00:00:00',
    preview: null, attempts: [], notPosted: true, notPostedLabel: 'Not posted to SIS', canCheck: true, sends: [], ...over,
  }
}

function row(over: Partial<SisPostingRowRecord>): SisPostingRowRecord {
  return {
    sisPostingId: 7, rowNo: 1, sisBranchId: 4, sisBranchName: 'Hamra', hrmsBranches: 'Hamra', employeeCount: 2, amount: 2000,
    reference: 'HRMS-RUN-1584-202610-4', description: null, sent: true, note: null, expenseNumber: null, sisExpenseId: null, ...over,
  }
}

function attempt(over: Partial<SisPostingAttempt>): SisPostingAttempt {
  return {
    sisPostingId: 7, payrollRunId: 1584, attempt: 2, status: 'Failed', trigger: 'Manual', baseUrl: null, companyRef: null, expenseDate: null,
    totalUsd: null, expenseNumbers: null, message: null, userId: 1, userName: 'owner', startedAtUtc: '2026-12-02T09:00:00Z', finishedAtUtc: null,
    retryAfterUtc: null, rows: [], ...over,
  }
}

function send(over: Partial<SisSendRow>): SisSendRow {
  return {
    sendId: 1, kind: 'PayrollCheck', what: 'Payroll November 2026', runId: 1583, postingId: null, bookingId: null, bookingRef: null, paymentId: null,
    userId: 1, userName: 'owner', startedUtc: '2026-12-02T09:15:01Z', finishedUtc: '2026-12-02T09:15:02Z', stoppedBeforeAnswer: false,
    dryRun: true, host: 'localhost', path: '/api/expenses/import', httpStatus: 200, saved: false, outcome: 'NotSaved',
    message: 'SIS checked 2 rows and found nothing wrong (a check: nothing was saved).', requestJson: null, responseJson: null, ...over,
  }
}

test('"Not posted to SIS" is the tag of every state that is not posted; an older server keeps its state tags', () => {
  assert.deepEqual(sisCardTag(view()), { key: 'sis.run.notPosted', tone: 'bad' })
  assert.deepEqual(sisCardTag(view({ state: 'linkOff' })), { key: 'sis.run.notPosted', tone: 'warn' })
  assert.deepEqual(sisCardTag(view({ state: 'notSent' })), { key: 'sis.run.notPosted', tone: 'warn' })
  assert.deepEqual(sisCardTag(view({ state: 'posted', notPosted: false })), { key: 'sis.run.state.posted', tone: 'good' })
  assert.deepEqual(sisCardTag(view({ state: 'sending', notPosted: false })), { key: 'sis.run.state.sending', tone: 'warn' })
  assert.deepEqual(sisCardTag(view({ state: 'failed', notPosted: undefined })), { key: 'sis.run.state.failed', tone: 'bad' })
  assert.deepEqual(sisCardTag(view({ state: 'notApproved', notPosted: false })), { key: 'sis.run.state.notApproved', tone: 'plain' })
})

test('"Check with SIS" is offered where the server allows it, to the same two permissions as "Send again"', () => {
  assert.equal(sisCanCheck(view(), true, false), true)
  assert.equal(sisCanCheck(view(), false, true), true)
  assert.equal(sisCanCheck(view(), false, false), false)
  assert.equal(sisCanCheck(view({ canCheck: false }), true, true), false)
  assert.equal(sisCanCheck(view({ canCheck: undefined }), true, true), false)     // an older server: no check
  assert.equal(sisCanCheck(null, true, true), false)
})

test("SIS's field: message lines are read back as fields and messages", () => {
  assert.deepEqual(parseSisErrors('date: You can only enter transactions for today (Wed 2 Dec 2026).\nreference: The reference HRMS-RUN-1-202611-4 is already on expense EXP-2026-00004: sent.'), [
    { field: 'date', message: 'You can only enter transactions for today (Wed 2 Dec 2026).' },
    { field: 'reference', message: 'The reference HRMS-RUN-1-202611-4 is already on expense EXP-2026-00004: sent.' },
  ])
  assert.deepEqual(parseSisErrors('refused, with no reason given'), [{ field: null, message: 'refused, with no reason given' }])
  assert.deepEqual(parseSisErrors('rows[0].amount: Must be above 0.\n\n'), [{ field: 'rows[0].amount', message: 'Must be above 0.' }])
  assert.deepEqual(parseSisErrors(null), [])
})

test("the last attempt's rows show SIS's words while the run is not posted, only the rows SIS answered", () => {
  const failed = view({
    attempts: [
      attempt({ rows: [
        row({ rowNo: 1, sisAction: 'error', sisErrors: 'date: You can only enter transactions for today (Wed 2 Dec 2026).' }),
        row({ rowNo: 2, sisBranchName: 'Head office', sisAction: 'add' }),
        row({ rowNo: 3, sisBranchName: 'Verdun', sent: false }),      // never sent: SIS said nothing about it
      ] }),
      attempt({ attempt: 1, sisPostingId: 6, rows: [row({ sisPostingId: 6, sisAction: 'error', sisErrors: 'branch: old' })] }),
    ],
  })
  const answers = sisLastAnswers(failed)!
  assert.equal(answers.attempt, 2)
  assert.deepEqual(answers.rows.map((r) => [r.rowNo, r.sisBranchName, r.action, r.errors.length, sisRowRefused(r)]), [
    [1, 'Hamra', 'error', 1, true],
    [2, 'Head office', 'add', 0, false],
  ])
  // nothing to show: posted, the last attempt posted, an attempt SIS never answered, no attempt
  assert.equal(sisLastAnswers(view({ state: 'posted', notPosted: false, attempts: failed.attempts })), null)
  assert.equal(sisLastAnswers(view({ attempts: [attempt({ status: 'Posted', rows: [row({ sisAction: 'add' })] })] })), null)
  assert.equal(sisLastAnswers(view({ attempts: [attempt({ rows: [row({})] })] })), null)
  assert.equal(sisLastAnswers(view()), null)
  assert.equal(sisLastAnswers(null), null)
})

function checkRow(over: Partial<SisCheckRow>): SisCheckRow {
  return {
    rowNo: 1, sisBranchId: 4, sisBranchCode: 'HAMRA', sisBranchName: 'Hamra', sisIsHeadOffice: false, hrmsBranches: ['Hamra'], employeeCount: 2,
    amount: 4430, reference: 'HRMS-RUN-1583-202611-4', description: 'Payroll November 2026 - Hamra', sent: true, note: null,
    sisAction: null, sisErrors: [], sisMessage: null, ...over,
  }
}

test("a check's verdict and each row's answer have their words and colours", () => {
  assert.equal(sisCheckTone('ok'), 'good')
  assert.equal(sisCheckTone('alreadyInSis'), 'good')
  assert.equal(sisCheckTone('refused'), 'bad')
  assert.equal(sisCheckTone('failed'), 'bad')
  assert.equal(sisCheckTone('notReady'), 'warn')
  assert.equal(sisCheckTone('lost'), 'warn')
  assert.equal(sisCheckAnswer(checkRow({ sisAction: 'add' })), 'take')
  assert.equal(sisCheckAnswer(checkRow({ sisAction: 'skip' })), 'skip')
  assert.equal(sisCheckAnswer(checkRow({ sisAction: 'error' })), 'refused')
  assert.equal(sisCheckAnswer(checkRow({ sisAction: 'add', sisErrors: [{ field: 'reference', message: 'already sent' }] })), 'refused')
  assert.equal(sisCheckAnswer(checkRow({ sent: false, sisAction: null })), 'notSent')
  assert.equal(sisCheckAnswer(checkRow({})), 'notAsked')       // notReady / lost / failed: SIS was not asked about the row
  assert.equal(sisCheckAnswerTone('take'), 'good')
  assert.equal(sisCheckAnswerTone('refused'), 'bad')
  assert.equal(sisCheckAnswerTone('notAsked'), 'plain')
})

test('each send says its kind and how it ended: a clean check is good, a check SIS says it saved is not', () => {
  assert.deepEqual(sisSendTag(send({})), { key: 'sis.sends.outcome.checked', tone: 'good' })
  assert.deepEqual(sisSendTag(send({ message: "SIS's answer left out row(s) 2. Nothing was saved." })), { key: 'sis.sends.outcome.NotSaved', tone: 'warn' })
  assert.deepEqual(sisSendTag(send({ dryRun: false, outcome: 'Saved', saved: true })), { key: 'sis.sends.outcome.Saved', tone: 'good' })
  assert.deepEqual(sisSendTag(send({ dryRun: true, outcome: 'Saved', saved: true })), { key: 'sis.sends.outcome.checkSaved', tone: 'bad' })
  assert.deepEqual(sisSendTag(send({ dryRun: false, outcome: 'NotSaved' })), { key: 'sis.sends.outcome.NotSaved', tone: 'warn' })
  assert.deepEqual(sisSendTag(send({ outcome: 'Refused' })), { key: 'sis.sends.outcome.Refused', tone: 'bad' })
  assert.deepEqual(sisSendTag(send({ outcome: 'NotAvailable' })), { key: 'sis.sends.outcome.NotAvailable', tone: 'warn' })
  assert.deepEqual(sisSendTag(send({ outcome: 'Lost' })), { key: 'sis.sends.outcome.Lost', tone: 'warn' })
  assert.deepEqual(sisSendTag(send({ outcome: 'Error' })), { key: 'sis.sends.outcome.Error', tone: 'bad' })
  assert.deepEqual(sisSendTag(send({ outcome: null, finishedUtc: null })), { key: 'sis.sends.outcome.waiting', tone: 'plain' })
  assert.deepEqual(sisSendTag(send({ outcome: null, finishedUtc: null, stoppedBeforeAnswer: true })), { key: 'sis.sends.outcome.stopped', tone: 'bad' })
  for (const kind of ['PayrollCheck', 'Payroll', 'BookingCheck', 'Booking', 'BookingPay', 'BookingCancel'])
    assert.equal(sisSendKindKey(kind), `sis.sends.kind.${kind}`)
  assert.equal(sisSendKindKey('Payroll', true), 'sis.sends.kind.PayrollDry')      // the check a send makes first
  assert.equal(sisSendKindKey('Booking', true), 'sis.sends.kind.BookingDry')
  assert.equal(sisSendKindKey('PayrollCheck', true), 'sis.sends.kind.PayrollCheck')
  assert.equal(sisSendKindKey('Something'), null)
})

test('what a send is about: the run month as the runs list shows it, the booking reference, or the server words', () => {
  assert.deepEqual(sisWhat(send({})), { kind: 'payroll', period: '2026-11', supplemental: false })
  assert.deepEqual(sisWhat(send({ what: 'Payroll January 2027 (supplemental)' })), { kind: 'payroll', period: '2027-01', supplemental: true })
  assert.deepEqual(sisWhat(send({ what: 'Payroll run 12', runId: 12 })), { kind: 'run', runId: 12 })
  assert.deepEqual(sisWhat(send({ what: 'MC-1A2B3C4D', runId: null, bookingId: 51, bookingRef: 'MC-1A2B3C4D' })), { kind: 'booking', ref: 'MC-1A2B3C4D' })
  assert.deepEqual(sisWhat(send({ what: 'Booking #51', runId: null, bookingId: 51 })), { kind: 'text', text: 'Booking #51' })
  assert.equal(sisWhat(send({ what: null, runId: null })), null)          // the connection test's sample
  assert.equal(sisSendPath(send({})), '/payroll/runs/1583')
  assert.equal(sisSendPath(send({ runId: null, bookingId: 51 })), '/bookings/list?booking=51')
  assert.equal(sisSendPath(send({ runId: null })), null)
})

test('the summary marks the runs not posted, worded by their month', () => {
  const summary: SisSummary = {
    payrollRuns: { count: 2, items: [
      { runId: 1584, what: 'Payroll October 2026', runType: 'Primary', periodYearMonth: '2026-10', approvedAtUtc: '2026-12-01T10:00:00Z', state: 'notSent', message: 'Not sent to SIS yet.', path: '/payroll/runs/1584' },
      { runId: 1585, what: 'Payroll November 2026 (supplemental)', runType: 'Supplemental', periodYearMonth: '2026-11', approvedAtUtc: null, state: 'failed', message: 'x', path: '/payroll/runs/1585' },
    ] },
    bookings: { count: 0, items: [] },
    since: '2026-11-29T22:10:00Z',
  }
  assert.deepEqual([...sisNotPostedRunIds(summary)], [1584, 1585])
  assert.equal(sisNotPostedRunIds(null).size, 0)
  assert.deepEqual(sisSummaryRunWhat(summary.payrollRuns.items[1]), { kind: 'payroll', period: '2026-11', supplemental: true })
  assert.deepEqual(sisSummaryRunWhat({ periodYearMonth: null, runType: null, what: 'Payroll run 9' }), { kind: 'text', text: 'Payroll run 9' })
  assert.equal(sisSummaryTone('failed'), 'bad')
  assert.equal(sisSummaryTone('notSent'), 'warn')
  assert.equal(sisSummaryTone('sending'), 'plain')
  // the booking part (builder 2's states)
  assert.equal(sisBookingTone('Refused'), 'bad')
  assert.equal(sisBookingTone('PaymentRefused'), 'bad')
  assert.equal(sisBookingTone('CancelRefused'), 'bad')
  assert.equal(sisBookingTone('PaymentLost'), 'warn')
  assert.equal(sisBookingTone('Waiting'), 'warn')
  assert.equal(sisBookingTone('NotAvailable'), 'warn')
  assert.equal(sisBookingTone('Sending'), 'plain')
  for (const state of ['Waiting', 'Sending', 'Refused', 'NotAvailable', 'PaymentRefused', 'PaymentLost', 'CancelRefused'])
    for (const words of [en, ar]) assert.ok(((words as Record<string, Record<string, Record<string, string>>>).sis.bookingState)[state], state)
})

test('the body sent and SIS answer are laid out to read; a body that is not JSON stays as it came', () => {
  assert.equal(prettyJson('{"dryRun":true,"rows":[{"rowNumber":1}]}'), '{\n  "dryRun": true,\n  "rows": [\n    {\n      "rowNumber": 1\n    }\n  ]\n}')
  assert.equal(prettyJson('<html>Bad gateway</html>'), '<html>Bad gateway</html>')
  assert.equal(prettyJson(null), '')
})

test("the planner's script 133 sentences are given in the page's words, alone or joined", () => {
  assert.equal(sisProblemsText('Match the branch Hamra with SIS first.', t), `sis.run.problem.matchFirst${JSON.stringify({ branch: ISO('Hamra') })}`)
  assert.equal(
    sisProblemsText('Match the branch Hamra with SIS first. Match the branch Main Branch - Beirut with SIS first.', t),
    `sis.run.problem.matchFirst${JSON.stringify({ branch: ISO('Hamra') })} sis.run.problem.matchFirst${JSON.stringify({ branch: ISO('Main Branch - Beirut') })}`,
  )
  assert.equal(sisProblemsText('Give a branch to the employee with no branch, or choose where employees with no branch go.', t),
    `sis.run.problem.giveBranchCount${JSON.stringify({ count: 1 })}`)
  assert.equal(sisProblemsText('Give a branch to the 3 employees with no branch, or choose where employees with no branch go.', t),
    `sis.run.problem.giveBranchCount${JSON.stringify({ count: 3 })}`)
  assert.equal(sisProblemsText('Give a branch to Sample One, or choose where employees with no branch go.', t),
    `sis.run.problem.giveBranchNames${JSON.stringify({ names: ISO('Sample One') })}`)
  const two = `sis.run.problem.namesLast${JSON.stringify({ names: ISO('Sample One'), last: ISO('Sample Two') })}`
  assert.equal(sisProblemsText('Give a branch to Sample One and Sample Two, or choose where employees with no branch go.', t),
    `sis.run.problem.giveBranchNames${JSON.stringify({ names: two })}`)
  const more = `sis.run.problem.namesMore${JSON.stringify({ names: `${ISO('A')}sis.run.problem.namesJoin${ISO('B')}`, count: 4 })}`
  assert.equal(sisProblemsText('Give a branch to A, B and 4 more, or choose where employees with no branch go.', t),
    `sis.run.problem.giveBranchNames${JSON.stringify({ names: more })}`)
  assert.equal(
    sisProblemsText('The SIS branch "Head office" (for Main Branch - Beirut) is not one of the SIS user\'s active branches. Match another on the SIS link page, or give the SIS user that branch.', t),
    `sis.run.problem.notUsersBranch${JSON.stringify({ name: ISO('Head office'), branches: ISO('Main Branch - Beirut') })}`,
  )
  assert.equal(sisProblemsText('SIS has no USD currency. Add it in SIS (Currencies).', t), 'sis.run.problem.noUsd')
  assert.equal(sisProblemsText("Nothing to post: every branch's total is 0 or less.", t), 'sis.run.problem.nothingAllZero')
  assert.equal(sisProblemsText('SIS has no expense category "Salaries". Add it in SIS (Expense categories) or change the category on the SIS link page.', t),
    `sis.run.problem.noCategory${JSON.stringify({ name: ISO('Salaries') })}`)
  assert.equal(sisProblemsText('Not sent to SIS yet.', t), 'sis.run.msg.notSent')
  assert.equal(sisProblemsText('Match the branch Hamra with SIS first. Something new.', t), null)     // one part unknown: all as written
})

test("the server's check, send log and attempt sentences are given in the page's words; SIS's words kept inside", () => {
  assert.equal(sisServerText('SIS checked 2 rows and would take them all (nothing was saved).', t), `sis.server.checkOk${JSON.stringify({ count: 2 })}`)
  assert.equal(sisServerText('SIS checked 1 row and would take it (nothing was saved).', t), `sis.server.checkOk${JSON.stringify({ count: 1 })}`)
  assert.equal(sisServerText('SIS would refuse 2 of 2 rows. Nothing was saved. See each row.', t), `sis.server.checkRefused${JSON.stringify({ refused: ISO('2'), count: 2 })}`)
  assert.equal(sisServerText("SIS already holds this run's expenses (EXP-2026-00004, EXP-2026-00005). A send would mark the run posted and send nothing again.", t),
    `sis.server.checkAlreadyInSis${JSON.stringify({ numbers: ISO('EXP-2026-00004, EXP-2026-00005') })}`)
  assert.equal(
    sisServerText("SIS already has expenses with this run's reference (EXP-2026-00012: 1,234.50 USD) that do not match this run (6,050.00 USD). A send would stop and send nothing: check them in SIS.", t),
    `sis.server.checkMismatch${JSON.stringify({ numbers: ISO('EXP-2026-00012'), held: ISO('1,234.50 USD'), total: ISO('6,050.00') })}`,
  )
  assert.equal(sisServerText('SIS checked 2 rows and found nothing wrong (a check: nothing was saved).', t), `sis.server.sendChecked${JSON.stringify({ count: 2 })}`)
  assert.equal(sisServerText('SIS saved 2 rows: EXP-2026-00004, EXP-2026-00005.', t), `sis.server.sendSaved${JSON.stringify({ count: 2, numbers: ISO('EXP-2026-00004, EXP-2026-00005') })}`)
  assert.equal(sisServerText('SIS saved 1 row (it gave no numbers).', t), `sis.server.sendSavedNoNumbers${JSON.stringify({ count: 1 })}`)
  const refusal = 'Row 1 - date: You can only enter transactions for today (Wed 2 Dec 2026). Row 2 - date: You can only enter transactions for today (Wed 2 Dec 2026).'
  assert.equal(sisServerText(`SIS refused: ${refusal} Nothing was saved.`, t), `sis.server.sendRefused${JSON.stringify({ sisText: ISO(refusal) })}`)
  assert.equal(sisServerText('The automatic send to SIS stopped on an unexpected error (InvalidOperationException) before anything was sent. Use "Send again" on the run page.', t),
    `sis.server.workerError${JSON.stringify({ type: ISO('InvalidOperationException') })}`)
  assert.equal(sisServerText('Posted to SIS: EXP-2026-00004, EXP-2026-00005 (6,050.00 USD, dated 2026-11-30).', t),
    `sis.run.msg.posted${JSON.stringify({ numbers: ISO('EXP-2026-00004, EXP-2026-00005'), total: ISO('6,050.00'), date: ISO('2026-11-30') })}`)
  assert.equal(sisServerText("Already in SIS: EXP-2026-00004 (found by the run's reference; nothing new was sent).", t),
    `sis.run.msg.alreadyInSis${JSON.stringify({ numbers: ISO('EXP-2026-00004') })}`)
  assert.equal(sisServerText('SIS (localhost) did not answer in time. Try again later.', t), `sis.server.timeout${JSON.stringify({ host: ISO('localhost') })}`)
  assert.equal(
    sisServerText('The SIS user may not do this (the expenses): You do not have permission to do this (requires Expenses.Post). Give it the Expenses permissions in SIS.', t),
    `sis.server.forbiddenExpenses${JSON.stringify({ sisText: ISO('You do not have permission to do this (requires Expenses.Post).') })}`,
  )
  assert.equal(sisServerText('The SIS sends need docs/133_sis_sends_branches_bookings.sql on this database. Ask the administrator to apply it.', t), 'sis.server.missingScript')
  assert.equal(sisServerText('The SIS user needs Branches.View to see every SIS branch: only the branches it may post to are shown.', t), 'sis.branches.lookupsNote')
})

test('the two tails are worded by the page (naming "Send again"), whatever comes before them', () => {
  const refusal = 'Hamra: You can only enter transactions for today (Wed 2 Dec 2026).'
  assert.equal(
    sisServerText(`SIS refused the expenses: ${refusal} The day must be open in SIS, and an earlier day needs the SIS user's back-dating permission; or choose "the day it is sent" on the SIS link page.`, t),
    `sis.server.refusedExpenses${JSON.stringify({ sisText: ISO(refusal) })} sis.server.dateAdvice`,
  )
  assert.equal(
    sisServerText('SIS (localhost) did not answer in time. Try again later. SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.', t),
    `sis.server.timeout${JSON.stringify({ host: ISO('localhost') })} sis.server.mayHaveSaved`,
  )
  // an opening the page does not know stays as written; the tail is still the page's
  assert.equal(
    sisServerText('SIS did something odd. SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.', t),
    'SIS did something odd. sis.server.mayHaveSaved',
  )
  // review W5: "could not be reached" is worded too, the reason kept as it came
  assert.equal(
    sisServerText('SIS could not be reached at localhost: refused. SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.', t),
    `sis.server.unreachable${JSON.stringify({ host: ISO('localhost'), reason: ISO('refused.') })} sis.server.mayHaveSaved`,
  )
  assert.equal(sisServerText('Something SIS said.', t), null)
  assert.equal(sisSay('Something SIS said.', t), 'Something SIS said.')
  assert.equal(sisSay(null, t), '')
})

test('the new sentences read right in English and Arabic through i18next, with no Arabic count falling back to English', async () => {
  const i18n = i18next.createInstance()
  await i18n.init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: 'en', fallbackLng: 'en', interpolation: { escapeValue: false } })
  const enT = i18n.getFixedT('en')
  const arT = i18n.getFixedT('ar')
  assert.equal(sisServerText('SIS checked 2 rows and would take them all (nothing was saved).', enT), 'SIS checked 2 rows and would take them all (nothing was saved).')
  assert.equal(sisServerText('SIS checked 1 row and would take it (nothing was saved).', enT), 'SIS checked 1 row and would take it (nothing was saved).')
  assert.match(sisServerText('SIS checked 2 rows and would take them all (nothing was saved).', arT)!, /صفين/)
  assert.equal(sisProblemsText('Match the branch Hamra with SIS first.', enT), `Match the branch ${ISO('Hamra')} with SIS first (Settings > SIS link > Branches).`)
  assert.match(sisProblemsText('Match the branch Hamra with SIS first.', arT)!, /^طابِق الفرع/)
  // the old buttons are named "Send again" in both languages
  assert.match(sisServerText('SIS (h) did not answer in time. Try again later. SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.', enT)!, /"Send again"/)
  assert.ok(sisServerText('SIS (h) did not answer in time. Try again later. SIS may have saved the expenses anyway: Retry looks in SIS first, so nothing is posted twice.', arT)!.includes('«إرسال مجددًا»'))
  assert.match(enT('sis.run.msg.linkOffAtApproval'), /"Send again"/)
  assert.doesNotMatch(enT('sis.run.msg.stoppedHalfWay'), /Retry/)
  for (const count of [0, 1, 2, 3, 11, 100])
    assert.notEqual(arT('sis.notPosted.runs', { count }), enT('sis.notPosted.runs', { count }))
})

/* ---- the review's findings (fixer round) ----------------------------------------------------------------- */

test('a run with nothing to post is settled: "Nothing to post", never "Not posted to SIS" (review R1-1)', () => {
  const settled = view({ state: 'skipped', notPosted: false, notPostedLabel: null, canPost: false, message: "Nothing to post: every branch's total is 0 or less." })
  assert.deepEqual(sisCardTag(settled), { key: 'sis.run.state.nothingToPost', tone: 'plain' })
  // the link off at the approval is Skipped too, and still not posted
  assert.deepEqual(sisCardTag(view({ state: 'skipped', message: 'Not sent: the SIS link was off when the run was approved. Turn it on, then use "Post to SIS".' })),
    { key: 'sis.run.notPosted', tone: 'warn' })
})

test("a check that never built its rows shows no date and no total (review W4)", () => {
  assert.equal(sisCheckShowsTotals({ verdict: 'lost', rows: [] }), false)
  assert.equal(sisCheckShowsTotals({ verdict: 'failed', rows: [] }), false)
  assert.equal(sisCheckShowsTotals({ verdict: 'notReady', rows: [checkRow({})] }), false)
  assert.equal(sisCheckShowsTotals({ verdict: 'ok', rows: [checkRow({})] }), true)
  assert.equal(sisCheckShowsTotals({ verdict: 'refused', rows: [] }), true)
  assert.equal(sisCheckShowsTotals({ verdict: 'alreadyInSis', rows: [] }), true)
  assert.equal(sisCheckShowsTotals({ verdict: 'lost', rows: [checkRow({})] }), true)
})

test('a posted head-office row still reads "Head office" in the page\'s words (review W6)', () => {
  const posted = attempt({ status: 'Posted', rows: [row({ rowNo: 1 }), row({ rowNo: 2, sisBranchId: 3, sisBranchName: 'Head office', expenseNumber: 'EXP-2026-00004' })] })
  // the server flags it
  const flagged = sisShownRows(view({ state: 'posted', attempts: [{ ...posted, rows: [posted.rows[0], { ...posted.rows[1], sisIsHeadOffice: true }] }] }))
  assert.deepEqual(flagged.map((r) => r.isHeadOffice), [false, true])
  // an older server does not: the preview's rows say which SIS branch is the head office
  const preview = { rows: [{ rowNo: 1, sisBranchId: 3, sisIsHeadOffice: true }], totalUsd: 0, expenseDate: null, problems: [], branches: [] }
  const fallback = sisShownRows(view({ state: 'posted', attempts: [posted], preview: preview as unknown as SisRunView['preview'] }))
  assert.deepEqual(fallback.map((r) => r.isHeadOffice), [false, true])
  // the last attempt's answers too
  const failed = view({ attempts: [attempt({ rows: [row({ sisBranchId: 3, sisBranchName: 'Head office', sisIsHeadOffice: true, sisAction: 'add' })] })] })
  assert.equal(sisLastAnswers(failed)!.rows[0].isHeadOffice, true)
})

test('the Branches card\'s answers and "could not be reached" read in the page\'s words, in English and Arabic (reviews W3, W5)', async () => {
  const i18n = i18next.createInstance()
  await i18n.init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: 'en', fallbackLng: 'en', interpolation: { escapeValue: false } })
  const enT = i18n.getFixedT('en')
  const arT = i18n.getFixedT('ar')
  const strip = (v: string | null) => (v ?? '').replace(/[\u2068\u2069]/g, '')
  const saved = 'Saved: 2 HRMS branches are matched with SIS. Employees with no branch go to Head office.'
  assert.equal(strip(sisServerText(saved, enT)), saved)
  assert.equal(strip(sisServerText(saved, arT)), 'حُفظ: طوبق فرعان من فروع HRMS مع SIS. الموظفون بلا فرع يذهبون إلى المكتب الرئيسي.')
  assert.equal(strip(sisServerText('Saved: 1 HRMS branch is matched with SIS. Employees with no branch: not chosen.', enT)),
    'Saved: 1 HRMS branch is matched with SIS. Employees with no branch: not chosen.')
  assert.equal(strip(sisServerText('Saved: no HRMS branch is matched with SIS. Employees with no branch go to Verdun.', arT)),
    'حُفظ: لم يُطابَق أي فرع من فروع HRMS مع SIS. الموظفون بلا فرع يذهبون إلى Verdun.')
  const created = 'Created 1 HRMS branch from SIS and matched it: Main branch.'
  assert.equal(strip(sisServerText(created, enT)), created)
  assert.equal(strip(sisServerText(created, arT)), 'أُنشئ فرع واحد في HRMS من SIS وطوبق: Main branch.')
  const two = 'Created 2 HRMS branches from SIS and matched them: Main branch, Verdun. SIS\'s branch "A very long name" has a name longer than 100 characters: add it in HRMS by hand.'
  assert.equal(strip(sisServerText(two, enT)), two)
  assert.match(strip(sisServerText(two, arT)), /^أُنشئ فرعان .+ أضفه في HRMS يدويًا\.$/)
  assert.match(strip(sisServerText('Nothing to bring: every active SIS branch already has an HRMS branch.', arT)), /^لا شيء لجلبه/)
  for (const count of [0, 1, 2, 3, 11, 100]) {
    assert.notEqual(arT('sis.branches.server.saved', { count }), enT('sis.branches.server.saved', { count }))
    assert.notEqual(arT('sis.branches.server.created', { count, names: 'x' }), enT('sis.branches.server.created', { count, names: 'x' }))
  }

  const down = 'SIS could not be reached at 127.0.0.1: Connection refused (127.0.0.1:15999)'
  assert.equal(strip(sisServerText(down, enT)), down)
  assert.equal(strip(sisServerText(down, arT)), 'تعذّر الوصول إلى SIS على 127.0.0.1. السبب:\nConnection refused (127.0.0.1:15999)')
  const here = 'SIS could not be reached at sis.example.lb on this computer (127.0.0.1:443): Connection refused Check that nginx answers for sis.example.lb on 127.0.0.1.'
  assert.equal(strip(sisServerText(here, enT)), 'SIS could not be reached at sis.example.lb on this computer (127.0.0.1:443): Connection refused Check that nginx answers for sis.example.lb on 127.0.0.1.')
  assert.match(strip(sisServerText(here, arT)), /^تعذّر الوصول إلى SIS على sis\.example\.lb من هذا الحاسوب \(127\.0\.0\.1:443\)\. السبب:\nConnection refused\nتأكّد أن nginx/)
  // inside the Branches card's own sentence
  assert.match(arT('sis.branches.notRead', { reason: sisSay(down, arT) }), /^تعذّرت قراءة فروع SIS: تعذّر الوصول إلى SIS/)
})
