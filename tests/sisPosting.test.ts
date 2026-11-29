/**
 * THE SIS CARD AND THE SIS LINK SETTINGS (API script 127) OFFER AN ACT EXACTLY WHERE THE SERVER WOULD HONOUR IT:
 * Post to SIS / Retry for SIS_LINK_ADMIN or PAYROLL_APPROVE on a run the server says may be posted now; polling only
 * while a run is being sent, and not for ever; the posted rows (with SIS's numbers) once posted, the preview before;
 * the card's own sentences from the answer's figures (SIS's refusals as SIS said them); a read again when the wait
 * after a lost answer is over; the facts the confirmation asks with; the branch map sent whole, with SIS's names.
 * Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  shouldPollSis,
  showSisCard,
  sisAction,
  sisBranchOptions,
  sisConfirmFacts,
  sisLinkProblem,
  sisMessage,
  sisRetryDelayMs,
  sisMapChanged,
  sisMapItems,
  sisShownRows,
  sisShownTotal,
  sisStateTone,
  sisTestResetKey,
  sisTestTone,
  SIS_POLL_LIMIT,
} from '../src/pages/payroll/sisPostingRules.ts'
import type { SisBranchMapRow, SisPostingAttempt, SisRunView } from '../src/types/sis.ts'
import en from '../src/i18n/en.json' with { type: 'json' }
import ar from '../src/i18n/ar.json' with { type: 'json' }

function view(over: Partial<SisRunView> = {}): SisRunView {
  return {
    payrollRunId: 12,
    runStatus: 'Approved',
    linkEnabled: true,
    state: 'notSent',
    message: 'Not sent to SIS yet.',
    messageCode: 'notSent',
    expenseNumbers: null,
    canPost: true,
    retryAfterUtc: null,
    sisAddress: 'https://test.82-146-175-34.sslip.io',
    approvedOn: '2026-12-02T00:00:00',
    preview: {
      rows: [
        { rowNo: 1, sisBranchId: 3, sisBranchName: 'Hamra', sisBranchCode: null, hrmsBranches: ['Hamra HQ', 'Kiosk'], employeeCount: 3,
          amount: 4444.85, reference: 'HRMS-RUN-12-202611-3', description: 'Payroll November 2026 - Hamra', sent: true, note: null },
        { rowNo: 2, sisBranchId: 4, sisBranchName: 'Verdun', sisBranchCode: null, hrmsBranches: ['Verdun'], employeeCount: 1,
          amount: -5, reference: 'HRMS-RUN-12-202611-4', description: 'Payroll November 2026 - Verdun', sent: false, note: 'Not sent: 0 or less.' },
      ],
      totalUsd: 4444.85,
      expenseDate: '2026-11-30',
      problems: [],
      costs: [],
    },
    attempts: [],
    ...over,
  }
}

function attempt(over: Partial<SisPostingAttempt>): SisPostingAttempt {
  return {
    sisPostingId: 1, payrollRunId: 12, attempt: 1, status: 'Failed', trigger: 'Approve', baseUrl: null, companyRef: null,
    expenseDate: null, totalUsd: null, expenseNumbers: null, message: null, userId: null, userName: null,
    startedAtUtc: '2026-12-02T10:00:00', finishedAtUtc: null, retryAfterUtc: null, rows: [], ...over,
  }
}

test('Post to SIS and Retry are offered to SIS_LINK_ADMIN or PAYROLL_APPROVE, only where the server allows a post', () => {
  assert.equal(sisAction(view(), true, false), 'post')
  assert.equal(sisAction(view(), false, true), 'post')
  assert.equal(sisAction(view(), false, false), null)
  assert.equal(sisAction(view({ state: 'failed' }), true, false), 'retry')
  assert.equal(sisAction(view({ state: 'linkOff', canPost: false }), true, true), null)
  assert.equal(sisAction(view({ state: 'posted', canPost: false }), true, true), null)
  assert.equal(sisAction(null, true, true), null)
})

test('the card asks again only while a run is being sent, and stops after a while', () => {
  assert.equal(shouldPollSis('sending', 0), true)
  assert.equal(shouldPollSis('sending', SIS_POLL_LIMIT - 1), true)
  assert.equal(shouldPollSis('sending', SIS_POLL_LIMIT), false)
  assert.equal(shouldPollSis('posted', 0), false)
  assert.equal(shouldPollSis(undefined, 0), false)
})

test('the card shows for an approved run, a run in review while the link is on, or any run with a log', () => {
  assert.equal(showSisCard('Approved', view()), true)
  assert.equal(showSisCard('Review', view({ state: 'notApproved' })), true)
  assert.equal(showSisCard('Review', view({ state: 'notApproved', linkEnabled: false })), false)
  assert.equal(showSisCard('Draft', view({ state: 'notApproved' })), false)
  assert.equal(showSisCard('Draft', view({ attempts: [attempt({})] })), true)
  assert.equal(showSisCard('Approved', null), false)
})

test('before posting the preview rows show; once posted, the posted rows with SIS numbers', () => {
  const before = sisShownRows(view())
  assert.deepEqual(before.map((r) => [r.sisBranchName, r.hrmsBranches, r.amount, r.sent, r.expenseNumber]), [
    ['Hamra', 'Hamra HQ, Kiosk', 4444.85, true, null],
    ['Verdun', 'Verdun', -5, false, null],
  ])
  assert.equal(sisShownTotal(before), 4444.85)     // a row not sent does not count

  const posted = view({
    state: 'posted',
    canPost: false,
    attempts: [
      attempt({ attempt: 2, status: 'Posted', sisPostingId: 2, rows: [
        { sisPostingId: 2, rowNo: 1, sisBranchId: 3, sisBranchName: 'Hamra', hrmsBranches: 'Hamra HQ, Kiosk', employeeCount: 3, amount: 4444.85,
          reference: 'HRMS-RUN-12-202611-3', description: null, sent: true, note: null, expenseNumber: 'EXP-2026-00012', sisExpenseId: 41 },
        { sisPostingId: 2, rowNo: 2, sisBranchId: 5, sisBranchName: 'Achrafieh', hrmsBranches: 'Achrafieh', employeeCount: 1, amount: 0.1,
          reference: 'HRMS-RUN-12-202611-5', description: null, sent: true, note: null, expenseNumber: 'EXP-2026-00013', sisExpenseId: 42 },
      ] }),
      attempt({ attempt: 1, status: 'Failed' }),
    ],
  })
  const after = sisShownRows(posted)
  assert.deepEqual(after.map((r) => r.expenseNumber), ['EXP-2026-00012', 'EXP-2026-00013'])
  assert.equal(sisShownTotal(after), 4444.95)       // added in cents: no 4444.950000001
})

test('state and test tags have their colours', () => {
  assert.equal(sisStateTone('posted'), 'good')
  assert.equal(sisStateTone('failed'), 'bad')
  assert.equal(sisStateTone('sending'), 'warn')
  assert.equal(sisStateTone('linkOff'), 'plain')
  assert.equal(sisTestTone('ok'), 'good')
  assert.equal(sisTestTone('warn'), 'warn')
  assert.equal(sisTestTone('fail'), 'bad')
})

const MAP: SisBranchMapRow[] = [
  { branchId: 1, branchName: 'Hamra HQ', branchIsActive: true, sisBranchId: 3, sisBranchName: 'Hamra' },
  { branchId: 2, branchName: 'Kiosk', branchIsActive: true, sisBranchId: null, sisBranchName: null },
]

test('the SIS branch choices are SIS own list plus any saved branch SIS no longer listed', () => {
  assert.deepEqual(sisBranchOptions(null, [{ id: 3, name: 'Hamra' }, { id: null, name: null }]), [{ value: '3', label: 'Hamra' }])
  assert.deepEqual(
    sisBranchOptions([{ id: 4, code: 'VER', name: 'Verdun', isHeadOffice: false }, { id: 9, code: null, name: 'Head office', isHeadOffice: true }], [{ id: 3, name: 'Hamra' }]),
    [{ value: '4', label: 'Verdun (VER)' }, { value: '9', label: 'Head office' }, { value: '3', label: 'Hamra' }],
  )
})

test('the map is sent whole, with the SIS name as SIS shows it, and knows when it changed', () => {
  assert.equal(sisMapChanged(MAP, {}), false)
  assert.equal(sisMapChanged(MAP, { 1: '3' }), false)
  assert.equal(sisMapChanged(MAP, { 2: '4' }), true)
  assert.equal(sisMapChanged(MAP, { 1: null }), true)

  const loaded = [{ id: 4, code: 'VER', name: 'Verdun', isHeadOffice: false }]
  assert.deepEqual(sisMapItems(MAP, { 2: '4' }, loaded), [
    { branchId: 1, sisBranchId: 3, sisBranchName: 'Hamra' },     // untouched: kept as saved
    { branchId: 2, sisBranchId: 4, sisBranchName: 'Verdun' },
  ])
  assert.deepEqual(sisMapItems(MAP, { 1: null }, null), [
    { branchId: 1, sisBranchId: null, sisBranchName: null },     // cleared: no SIS branch (the default one, if any)
    { branchId: 2, sisBranchId: null, sisBranchName: null },
  ])
})

const money = (v: number) => v.toFixed(2)

test('the card words its fixed sentences itself, from the answer, and shows SIS refusals as SIS said them', () => {
  const posted = attempt({ status: 'Posted', expenseNumbers: 'EXP-2026-00012, EXP-2026-00013', totalUsd: 6282.34, expenseDate: '2026-11-30T00:00:00' })
  assert.deepEqual(sisMessage(view({ state: 'posted', messageCode: 'posted', expenseNumbers: posted.expenseNumbers, attempts: [posted] }), money), {
    key: 'sis.run.msg.posted', values: { numbers: 'EXP-2026-00012, EXP-2026-00013', total: '6282.34', date: '2026-11-30' },
  })
  const found = attempt({ status: 'Posted', expenseNumbers: 'EXP-2026-00012', totalUsd: 10 })
  assert.deepEqual(sisMessage(view({ state: 'posted', messageCode: 'posted', attempts: [found] }), money), {
    key: 'sis.run.msg.postedNoDate', values: { numbers: 'EXP-2026-00012', total: '10.00' },
  })
  assert.deepEqual(sisMessage(view({ state: 'posted', messageCode: 'alreadyInSis', expenseNumbers: 'EXP-2026-00012', attempts: [found] }), money), {
    key: 'sis.run.msg.alreadyInSis', values: { numbers: 'EXP-2026-00012' },
  })
  for (const code of ['notSent', 'linkOff', 'stoppedHalfWay'] as const)
    assert.deepEqual(sisMessage(view({ messageCode: code }), money), { key: `sis.run.msg.${code}` })
  assert.deepEqual(sisMessage(view({ messageCode: 'linkOffAtApproval', linkEnabled: false }), money), { key: 'sis.run.msg.linkOffAtApproval' })
  // SIS's own refusal: the server's sentence as it is
  assert.deepEqual(sisMessage(view({ state: 'failed', messageCode: null, message: 'SIS refused the expenses: Hamra: closed.' }), money), {
    text: 'SIS refused the expenses: Hamra: closed.',
  })
  assert.equal(sisMessage(view({ state: 'sending', messageCode: null, message: null }), money), null)
  assert.equal(sisMessage(null, money), null)
})

test('after a lost answer the card reads again once the wait is over, and not before', () => {
  const now = Date.parse('2026-12-02T10:00:00Z')
  assert.equal(sisRetryDelayMs(view({ retryAfterUtc: '2026-12-02T10:02:00' }), now), 121000)      // no zone: UTC
  assert.equal(sisRetryDelayMs(view({ retryAfterUtc: '2026-12-02T10:02:00Z' }), now), 121000)
  assert.equal(sisRetryDelayMs(view({ retryAfterUtc: '2026-12-02T09:00:00' }), now), 1000)        // already over: read at once
  assert.equal(sisRetryDelayMs(view({ retryAfterUtc: null }), now), null)
  assert.equal(sisRetryDelayMs(null, now), null)
})

test('posting asks first with the total, the date and the SIS address; Post also names the approval day', () => {
  const v = view({ approvedOn: '2026-12-02T00:00:00' })
  assert.deepEqual(sisConfirmFacts(v, 'post'), { total: 4444.85, date: '2026-11-30', address: 'https://test.82-146-175-34.sslip.io', approvedOn: '2026-12-02' })
  assert.equal(sisConfirmFacts(v, 'retry').approvedOn, null)
  assert.equal(sisConfirmFacts(view({ preview: null }), 'retry').total, 0)
})

test('a branch with no SIS branch and nothing to send is a row of its own, marked as such', () => {
  const v = view()
  v.preview!.rows.push({ rowNo: 3, sisBranchId: null, sisBranchName: '', sisBranchCode: null, hrmsBranches: ['Jbeil'], employeeCount: 2,
    amount: -20, reference: '', description: '', sent: false, note: 'Not sent: no SIS branch, and the total is 0 or less.' })
  const rows = sisShownRows(v)
  assert.deepEqual(rows.map((r) => r.noSisBranch), [false, false, true])
  assert.equal(sisShownTotal(rows), 4444.85)
})

test('a day closed in SIS is worded by the page itself, SIS own words quoted as a figure; the server sentence stays the fallback', () => {
  const money = (v: number) => v.toFixed(2)
  const english = 'SIS did not save the expenses: the day is closed in SIS (Monday 30 Nov 2026 is closed for Hamra. Ask a manager to reopen it.). Nothing was saved in SIS...'
  const closed = view({
    state: 'failed',
    messageCode: 'closedDay',
    message: english,
    messageArgs: { sisText: 'Monday 30 Nov 2026 is closed for Hamra. Ask a manager to reopen it.', date: '2026-11-30' },
  })
  assert.deepEqual(sisMessage(closed, money), {
    key: 'sis.run.msg.closedDay',
    values: { sisText: 'Monday 30 Nov 2026 is closed for Hamra. Ask a manager to reopen it.', date: '2026-11-30' },
  })
  assert.deepEqual(sisMessage({ ...closed, messageArgs: { sisText: 'x is closed for Hamra.', date: '' } }, money), {
    key: 'sis.run.msg.closedDayNoDate',
    values: { sisText: 'x is closed for Hamra.' },
  })
  assert.deepEqual(sisMessage({ ...closed, messageArgs: null }, money), { text: english })   // an older server: its sentence
})

test('the link was off at the approval: once it is on, the sentence says to use Post to SIS', () => {
  const money = (v: number) => v.toFixed(2)
  const skipped = { state: 'skipped' as const, messageCode: 'linkOffAtApproval' as const, message: 'Not sent: the SIS link was off when the run was approved.' }
  assert.deepEqual(sisMessage(view({ ...skipped, linkEnabled: false }), money), { key: 'sis.run.msg.linkOffAtApproval' })
  assert.deepEqual(sisMessage(view({ ...skipped, linkEnabled: true }), money), { key: 'sis.run.msg.linkOffAtApprovalNowOn' })
})

test('the settings page words the problems that would send the reader to itself, and shows the others as the server says them', () => {
  assert.equal(sisLinkProblem({ problem: null, problemCode: null }), null)
  assert.deepEqual(sisLinkProblem({ problem: 'The SIS user is not saved. Enter them on the SIS link page.', problemCode: 'noUser' }),
    { key: 'sis.link.problemHere.noUser' })
  assert.deepEqual(sisLinkProblem({ problem: 'x', problemCode: 'userUnreadable' }), { key: 'sis.link.problemHere.userUnreadable' })
  assert.deepEqual(sisLinkProblem({ problem: 'x', problemCode: 'noCompany' }), { key: 'sis.link.problemHere.noCompany' })
  assert.deepEqual(sisLinkProblem({ problem: 'The SIS address must look like https://...', problemCode: 'address' }),
    { text: 'The SIS address must look like https://...' })
  assert.deepEqual(sisLinkProblem({ problem: 'From an older server', problemCode: undefined }), { text: 'From an older server' })
})

test('the last connection test is dropped once the link or the SIS user is saved again', () => {
  const before = { modifiedAtUtc: '2026-11-29T10:00:00', credentialsAtUtc: '2026-11-29T09:00:00', credentialsSaved: true, signInRefusedAtUtc: '2026-11-29T10:05:00' }
  const key = sisTestResetKey(before)
  assert.equal(sisTestResetKey({ ...before }), key)
  assert.notEqual(sisTestResetKey({ ...before, credentialsAtUtc: '2026-11-29T11:00:00', signInRefusedAtUtc: null }), key)   // a new SIS user
  assert.notEqual(sisTestResetKey({ ...before, modifiedAtUtc: '2026-11-29T11:00:00' }), key)                                // the settings
  assert.notEqual(sisTestResetKey({ ...before, credentialsSaved: false, credentialsAtUtc: null }), key)                     // removed
})

test('the new sentences are in English and Arabic, none empty, with the same figures', () => {
  const read = (d: unknown, key: string) => key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown> | undefined)?.[k], d) as string | undefined
  const figures = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort()
  for (const key of ['sis.run.msg.closedDay', 'sis.run.msg.closedDayNoDate', 'sis.run.msg.linkOffAtApprovalNowOn', 'sis.link.problemHere.noUser',
    'sis.link.problemHere.userUnreadable', 'sis.link.problemHere.noCompany', 'security.users.ownerRoleSelf']) {
    const e = read(en, key)
    const a = read(ar, key)
    assert.ok(e && e.trim(), `en ${key}`)
    assert.ok(a && a.trim(), `ar ${key}`)
    assert.deepEqual(figures(a!), figures(e!), key)
  }
  // the Arabic sentence names the page's own Arabic labels: the Retry button and the date option
  assert.ok(read(ar, 'sis.run.msg.closedDay')!.includes(read(ar, 'sis.run.retry')!))
  assert.ok(read(ar, 'sis.run.msg.closedDay')!.includes(read(ar, 'sis.link.dateSendDay')!))
})
