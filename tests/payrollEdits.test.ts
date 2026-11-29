/**
 * SCRIPT 128 — the pay basis and payslip lines edited by hand: who may change what (the Owner and the Admin their own
 * pay too), the Approve dialog's own copy of the generation it showed, the reload / blocked / tick states, what an
 * edit means for its record (including a figure above its record, paid as edited), the red marks, which lines may be
 * added. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ADD_EXCLUDED_CODES, amountAbove, approveState, canAddComponent, canEditLines, canSetBasis, defaultInStatutoryBase,
  editEffect, keepsZeroLine, ownChangeBlocked, payslipBasisNote, readEdit, summarizeChanges,
} from '../src/pages/payroll/payrollEdits.ts'
import { approveBody, STALE_SOURCE_ORDER } from '../src/pages/payroll/payrollRunRules.ts'
import type { LineEditRow, PayrollRunChanges, RunChangeSummary } from '../src/types/payroll.ts'

const primary = (status: string) => ({ status, runType: 'Primary' })
const supplemental = (status: string) => ({ status, runType: 'Supplemental' })

test('the pay basis can be changed on an open primary run, never on a supplemental, a locked run or one\'s own pay', () => {
  assert.equal(canSetBasis(true, primary('Draft')), true)
  assert.equal(canSetBasis(true, primary('Review')), true)
  assert.equal(canSetBasis(true, primary('Approved')), false)
  assert.equal(canSetBasis(true, primary('Cancelled')), false)
  assert.equal(canSetBasis(true, supplemental('Draft')), false)
  assert.equal(canSetBasis(false, primary('Draft')), false)
  assert.equal(canSetBasis(true, primary('Draft'), true), false)
  assert.equal(canSetBasis(true, null), false)
})

test('lines can be edited on an open run of either kind, never on a locked one or one\'s own pay', () => {
  assert.equal(canEditLines(true, primary('Draft')), true)
  assert.equal(canEditLines(true, supplemental('Review')), true)
  assert.equal(canEditLines(true, primary('Approved')), false)
  assert.equal(canEditLines(false, supplemental('Draft')), false)
  assert.equal(canEditLines(true, primary('Draft'), true), false)
})

test('one\'s own pay is blocked for everybody but the Owner and the Admin (the owner\'s rule)', () => {
  assert.equal(ownChangeBlocked(true, false), true)      // HR on their own payslip
  assert.equal(ownChangeBlocked(true, true), false)      // the Owner or the Admin on theirs
  assert.equal(ownChangeBlocked(false, false), false)
  assert.equal(ownChangeBlocked(undefined, undefined), false)
})

test('the approval sends the generation of the list the Owner was shown, never the page header\'s', () => {
  assert.deepEqual(approveBody(false, false), { allowEarlyLock: false })
  assert.deepEqual(approveBody(true, true, '2099-05-01T10:11:12.1234567'),
    { allowEarlyLock: true, expectedGeneratedAt: '2099-05-01T10:11:12.1234567' })
  // the very string: seven digits survive (a Date would cut them to milliseconds)
  assert.equal(approveBody(false, false, '2099-05-01T10:11:12.1234567').expectedGeneratedAt, '2099-05-01T10:11:12.1234567')
})

test('Approve: Loading, then Reload when the header moved, Blocked, NeedTick (basis rows count), NeedEarlyTick, Ready', () => {
  const base = { loading: false, snapshotGeneratedAt: 'g1', headerGeneratedAt: 'g1', changeCount: 0, blocked: false, ticked: false, early: false, earlyConfirmed: false }
  assert.equal(approveState({ ...base, loading: true }), 'Loading')
  assert.equal(approveState({ ...base, snapshotGeneratedAt: undefined }), 'Loading')
  assert.equal(approveState({ ...base, headerGeneratedAt: 'g2' }), 'Reload')
  assert.equal(approveState({ ...base, headerGeneratedAt: 'g2', blocked: true }), 'Reload')
  assert.equal(approveState({ ...base, blocked: true, changeCount: 3, ticked: true }), 'Blocked')
  assert.equal(approveState({ ...base, changeCount: 1 }), 'NeedTick')
  assert.equal(approveState({ ...base, changeCount: 1, ticked: true, early: true }), 'NeedEarlyTick')
  assert.equal(approveState({ ...base, changeCount: 1, ticked: true, early: true, earlyConfirmed: true }), 'Ready')
  assert.equal(approveState(base), 'Ready')
})

const run = (over: Partial<RunChangeSummary> = {}): RunChangeSummary => ({
  payrollRunId: 5, status: 'Review', runType: 'Primary', generatedAt: 'g1', payBasis: 'Attendance', basisReason: null,
  basisSetByName: null, basisSetAtUtc: null, basisSetByIsPaid: false, fullCount: 0, ownBasisCount: 0, editCount: 0,
  waitingCount: 0, notAppliedCount: 0, changedCount: 0, exemptCount: 0, changedSinceGenerated: false, viewerHasFullAccess: false,
  ...over,
})

const edit = (over: Partial<LineEditRow> = {}): LineEditRow => ({
  lineEditId: 1, employeeId: 10, employeeName: 'Nadia', payslipId: 100, payslipLineId: 1000, lineAmount: 80, isAdded: false,
  sourceType: 'Salary', sourceId: 3, componentTypeId: 9, componentName: 'Basic Salary', componentCode: 'BASIC', category: 'Earning',
  currencyCode: 'USD', computedAtEdit: 2000, computedAmount: 2000, newAmount: 2200, inStatutoryBase: null, label: null,
  reason: 'raise', editedByName: 'HR', editedAtUtc: '2099-05-01T10:00:00', byPersonPaid: false, state: 'Applied', sourceLimit: null,
  ...over,
})

test('the list counts the run on full salary, each person paid the other way and each edit; waiting or changed blocks', () => {
  const changes: PayrollRunChanges = {
    available: true,
    run: run({ payBasis: 'Full', fullCount: 6 }),
    employees: [{ employeeId: 11, employeeName: 'Rami', basis: 'Attendance', reason: 'r', setByName: 'HR', setAtUtc: 'x', payslipId: 1, hasPayslip: true, isExempt: false, byPersonPaid: false }],
    edits: [edit(), edit({ lineEditId: 2, state: 'Changed' }), edit({ lineEditId: 3, employeeId: 12, state: 'Exempt' }), edit({ lineEditId: 4, state: 'NotApplied' })],
    log: [],
  }
  const s = summarizeChanges(changes)
  assert.deepEqual([s.count, s.people, s.lines, s.changed, s.exempt, s.notApplied, s.waiting, s.fullCount, s.blocked], [6, 3, 4, 1, 1, 1, 0, 6, true])
  // a run on full salary and nothing else still needs the tick
  assert.equal(summarizeChanges({ ...changes, employees: [], edits: [] }).count, 1)
  // a pay basis changed after the generation blocks (it has no state of its own)
  assert.equal(summarizeChanges({ available: true, run: run({ changedSinceGenerated: true }), employees: [], edits: [], log: [] }).blocked, true)
  assert.equal(summarizeChanges(null).count, 0)
})

test('what an edit means for its record', () => {
  const f = (sourceType: string, newAmount: number, computed: number, code: string | null = null, sourceLimit: number | null = null) =>
    editEffect({ sourceType, componentCode: code, computed, newAmount, isAdded: false, sourceLimit })
  assert.equal(f('Salary', 0, 2000, 'BASIC'), 'BasicZero')
  assert.equal(f('Salary', 2200, 2000, 'BASIC'), 'SameMonth')
  assert.equal(f('Tip', 40, 50, null, 50), 'TipLower')
  assert.equal(f('Tip', 60, 50, null, 50), 'TipAbove')
  assert.equal(f('Expense', 0, 80, null, 80), 'ExpenseNextRun')
  assert.equal(f('Expense', 60, 80, null, 80), 'ExpenseClosed')
  assert.equal(f('Expense', 100, 80, null, 80), 'ExpenseAbove')
  assert.equal(f('Advance', 0, 200, null, 600), 'AdvanceSkipped')
  assert.equal(f('Advance', 300, 200, null, 600), 'AdvanceReduced')
  assert.equal(f('Advance', 700, 200, null, 600), 'AdvanceAbove')
  assert.equal(f('Adjustment', 0, 150), 'AdjustmentCancelled')
  assert.equal(f('Adjustment', 200, 150), 'AdjustmentAbove')
  assert.equal(f('Separation', 0, 4000, 'INDEMNITY'), 'SettlementWaived')
  assert.equal(f('Separation', 0, 200, 'UNUSED_LEAVE'), 'UnusedLeaveWaived')
  assert.equal(f('Separation', 3000, 4000, 'INDEMNITY'), 'SettlementClosed')
  assert.equal(f('LeavePayout', 0, 600), 'PayoutNextRun')
  assert.equal(f('LeavePayout', 500, 600), 'PayoutClosed')
  assert.equal(f('Statutory', 100, 95.09, 'INCOME_TAX'), 'Pinned')
  assert.equal(f('Overtime', 45, 30, 'OVERTIME'), 'SameMonth')
  assert.equal(editEffect({ sourceType: 'Manual', componentCode: null, computed: null, newAmount: 25, isAdded: true }), 'Added')
})

test('how far above its record an edited figure goes', () => {
  assert.equal(amountAbove(700, 600), 100)
  assert.equal(amountAbove(60.1, 50), 10.1)
  assert.equal(amountAbove(40, 50), 0)
  assert.equal(amountAbove(40, null), 0)
})

test('red: waiting, not applied, changed, made by the person paid, or giving money away; exempt rows are grey', () => {
  assert.equal(readEdit(edit()).red, false)
  assert.equal(readEdit(edit({ state: 'Waiting' })).red, true)
  assert.equal(readEdit(edit({ state: 'NotApplied' })).red, true)
  assert.equal(readEdit(edit({ state: 'Changed' })).red, true)
  assert.equal(readEdit(edit({ byPersonPaid: true })).red, true)
  assert.equal(readEdit(edit({ newAmount: 0 })).red, true)                                       // basic at 0
  assert.equal(readEdit(edit({ sourceType: 'Advance', componentCode: 'ADVANCE', newAmount: 700, computedAtEdit: 200, sourceLimit: 600 })).red, true)
  assert.deepEqual(readEdit(edit({ state: 'Exempt', byPersonPaid: true })), { effect: 'SameMonth', red: false, grey: true })
  // once approved the record's figure has moved: the "above" check is not made
  assert.equal(readEdit(edit({ sourceType: 'Advance', componentCode: 'ADVANCE', newAmount: 300, computedAtEdit: 200, sourceLimit: 100 }), false).effect, 'AdvanceReduced')
})

test('0 keeps a 0.00 line for a salary, an adjustment or a settlement part only', () => {
  assert.equal(keepsZeroLine('Salary'), true)
  assert.equal(keepsZeroLine('Adjustment'), true)
  assert.equal(keepsZeroLine('Separation'), true)
  assert.equal(keepsZeroLine('Expense'), false)
  assert.equal(keepsZeroLine('Advance'), false)
  assert.equal(keepsZeroLine('LeavePayout'), false)
})

test('the types paid from their own record cannot be added; NSSF and tax only on a primary without such a line', () => {
  for (const code of ['ADVANCE', 'EXPENSE', 'TIPS', 'LEAVE_PAYOUT', 'LEAVE_DEDUCTION', 'UNUSED_LEAVE', 'INDEMNITY']) {
    assert.equal(ADD_EXCLUDED_CODES.includes(code), true)
    assert.equal(canAddComponent({ systemCode: code, isActive: true }, [], 'Primary'), false)
  }
  assert.equal(canAddComponent({ systemCode: null, isActive: true }, [], 'Supplemental'), true)
  assert.equal(canAddComponent({ systemCode: null, isActive: false }, [], 'Primary'), false)
  assert.equal(canAddComponent({ systemCode: 'NSSF_EMPLOYEE', isActive: true }, [], 'Primary'), true)
  assert.equal(canAddComponent({ systemCode: 'NSSF_EMPLOYEE', isActive: true }, ['NSSF_EMPLOYEE'], 'Primary'), false)
  assert.equal(canAddComponent({ systemCode: 'INCOME_TAX', isActive: true }, [], 'Supplemental'), false)
  assert.equal(canAddComponent({ systemCode: 'NSSF_EMPLOYER', isActive: true }, [], 'Supplemental'), false)
})

test('"counts for NSSF and income tax" is ticked the way the generator counts that kind of line', () => {
  assert.equal(defaultInStatutoryBase({ systemCode: null, isStanding: true }), true)
  assert.equal(defaultInStatutoryBase({ systemCode: 'OVERTIME', isStanding: false }), true)
  assert.equal(defaultInStatutoryBase({ systemCode: null, isStanding: false }), false)
  assert.equal(defaultInStatutoryBase({ systemCode: 'TIPS', isStanding: false }), false)
})

test('the payslip\'s one neutral sentence about the pay basis', () => {
  assert.equal(payslipBasisNote('Full', 'Full'), 'payslipNote')
  assert.equal(payslipBasisNote('Full', 'Attendance'), 'payslipNote')
  assert.equal(payslipBasisNote('Attendance', 'Full'), 'payslipNoteAttendance')
  assert.equal(payslipBasisNote('Attendance', 'Attendance'), null)
  assert.equal(payslipBasisNote(null, null), null)
})

test('the out-of-date banner names the pay basis and the edited lines before the run-wide settings', () => {
  const at = (s: string) => STALE_SOURCE_ORDER.indexOf(s as never)
  assert.ok(at('Basis') >= 0 && at('LineEdits') >= 0)
  assert.ok(at('Basis') < at('Settings') && at('LineEdits') < at('Settings'))
})
