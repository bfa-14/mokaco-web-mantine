/**
 * THE SIS CARD AND THE SIS LINK SETTINGS (API script 127) OFFER AN ACT EXACTLY WHERE THE SERVER WOULD HONOUR IT:
 * Post to SIS / Retry for SIS_LINK_ADMIN or PAYROLL_APPROVE on a run the server says may be posted now; polling only
 * while a run is being sent, and not for ever; the posted rows (with SIS's numbers) once posted, the preview before;
 * the branch map sent whole, with SIS's names. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  shouldPollSis,
  showSisCard,
  sisAction,
  sisBranchOptions,
  sisMapChanged,
  sisMapItems,
  sisShownRows,
  sisShownTotal,
  sisStateTone,
  sisTestTone,
  SIS_POLL_LIMIT,
} from '../src/pages/payroll/sisPostingRules.ts'
import type { SisBranchMapRow, SisPostingAttempt, SisRunView } from '../src/types/sis.ts'

function view(over: Partial<SisRunView> = {}): SisRunView {
  return {
    payrollRunId: 12,
    runStatus: 'Approved',
    linkEnabled: true,
    state: 'notSent',
    message: 'Not sent to SIS yet.',
    expenseNumbers: null,
    canPost: true,
    preview: {
      rows: [
        { rowNo: 1, sisBranchId: 3, sisBranchName: 'Hamra', sisBranchCode: null, hrmsBranches: ['Hamra HQ', 'Kiosk'], employeeCount: 3,
          amount: 4444.85, reference: 'HRMS-RUN-12-3', description: 'Payroll November 2026 - Hamra', sent: true, note: null },
        { rowNo: 2, sisBranchId: 4, sisBranchName: 'Verdun', sisBranchCode: null, hrmsBranches: ['Verdun'], employeeCount: 1,
          amount: -5, reference: 'HRMS-RUN-12-4', description: 'Payroll November 2026 - Verdun', sent: false, note: 'Not sent: 0 or less.' },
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
    startedAtUtc: '2026-12-02T10:00:00', finishedAtUtc: null, rows: [], ...over,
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
          reference: 'HRMS-RUN-12-3', description: null, sent: true, note: null, expenseNumber: 'EXP-2026-00012', sisExpenseId: 41 },
        { sisPostingId: 2, rowNo: 2, sisBranchId: 5, sisBranchName: 'Achrafieh', hrmsBranches: 'Achrafieh', employeeCount: 1, amount: 0.1,
          reference: 'HRMS-RUN-12-5', description: null, sent: true, note: null, expenseNumber: 'EXP-2026-00013', sisExpenseId: 42 },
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
