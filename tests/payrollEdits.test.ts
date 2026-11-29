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
  editEffect, effectKey, effectLimit, firstChange, hasStatutoryEdit, keepsZeroLine, movesStatutoryBase, ownChangeBlocked,
  payslipBasisNote, readEdit, runBasisMark, seenAmount, summarizeChanges,
} from '../src/pages/payroll/payrollEdits.ts'
import { approveBody, STALE_SOURCE_ORDER } from '../src/pages/payroll/payrollRunRules.ts'
import type { EditLogRow, LineEditRow, PayrollRunChanges, RunChangeSummary } from '../src/types/payroll.ts'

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
  assert.equal(f('Salary', 2200, 2000, 'BASIC'), 'BasicChanged')     // says the day rate of the deductions stays
  assert.equal(f('Salary', 120, 100, null), 'SameMonth')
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
  assert.deepEqual(readEdit(edit({ state: 'Exempt', byPersonPaid: true })), { effect: 'BasicChanged', red: false, grey: true, done: false, limit: null })
})

test('after approval: past tense, against the record\'s figure approval kept (the server sends it), never what is left now', () => {
  // the advance: 650 deducted while 600 was owed - approval repaid 600, the 50 above stays a plain deduction (red)
  const adv = readEdit(edit({ sourceType: 'Advance', componentCode: 'ADVANCE', newAmount: 650, computedAtEdit: 200, computedAmount: 200, sourceLimit: 600 }), 'Approved')
  assert.deepEqual(adv, { effect: 'AdvanceAbove', red: true, grey: false, done: true, limit: 600 })
  assert.equal(amountAbove(650, adv.limit), 50)
  assert.equal(effectKey(adv.effect, adv.done), 'payroll.edit.effectDone.AdvanceAbove')
  // the tip: 70 paid where 50 was distributed, 20 above
  const tip = readEdit(edit({ sourceType: 'Tip', componentCode: 'TIPS', newAmount: 70, computedAtEdit: 50, computedAmount: 50, sourceLimit: 50 }), 'Approved')
  assert.deepEqual([tip.effect, tip.limit, amountAbove(70, tip.limit), tip.done], ['TipAbove', 50, 20, true])
  // a record's figure unknown (approved by an earlier build): a tip or an expense falls back to the computed figure, never to 0
  const old = readEdit(edit({ sourceType: 'Tip', componentCode: 'TIPS', newAmount: 70, computedAtEdit: 50, computedAmount: 50, sourceLimit: null }), 'Approved')
  assert.deepEqual([old.effect, old.limit, amountAbove(70, old.limit)], ['TipAbove', 50, 20])
  assert.equal(effectLimit('Advance', null, 200), null)
  // open and cancelled runs keep the present tense
  assert.equal(readEdit(edit(), 'Review').done, false)
  assert.equal(readEdit(edit(), 'Cancelled').done, false)
  assert.equal(effectKey('TipAbove', false), 'payroll.edit.effect.TipAbove')
})

test('a save names the figure the page shows: an edit waiting for the regenerate, or a line removed, through its edit', () => {
  assert.equal(seenAmount({ amount: 2000 }, null), 2000)
  assert.equal(seenAmount({ amount: 2000 }, { newAmount: 2300, state: 'Waiting' }), 2300)   // somebody else's edit, not regenerated yet
  assert.equal(seenAmount({ amount: 2300 }, { newAmount: 2300, state: 'Applied' }), 2300)
  assert.equal(seenAmount({ amount: 2300 }, { newAmount: 2300, state: 'Changed' }), 2300)
  assert.equal(seenAmount(null, { newAmount: 0, state: 'Applied' }), 0)                     // removed by an edit to 0
  assert.equal(seenAmount(null, { newAmount: 25, state: 'NotApplied' }), 25)
  assert.equal(seenAmount(null, null), 0)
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

/* ── the second review of script 128 ── */

test('the run\'s full salary is red only when the person who set it gained from it, a grey note when they are only paid by it', () => {
  assert.equal(runBasisMark(run({ payBasis: 'Full', basisSetByIsPaid: true, basisSetByGains: true })), 'red')
  assert.equal(runBasisMark(run({ payBasis: 'Full', basisSetByIsPaid: true, basisSetByGains: false })), 'note')
  assert.equal(runBasisMark(run({ payBasis: 'Full', basisSetByIsPaid: true })), 'note')   // an API without the flag: never red
  assert.equal(runBasisMark(run({ payBasis: 'Full' })), null)
  assert.equal(runBasisMark(null), null)
})

test('a change moves NSSF and income tax only for a line in their base, never for the statutory lines themselves', () => {
  assert.equal(movesStatutoryBase('Salary', 'BASIC'), true)
  assert.equal(movesStatutoryBase('Attendance', 'LATE'), true)
  assert.equal(movesStatutoryBase('Overtime', 'OVERTIME'), true)
  assert.equal(movesStatutoryBase('Adjustment', null), false)   // adjustments are not in the generator's base
  assert.equal(movesStatutoryBase('Tip', 'TIPS'), false)
  assert.equal(movesStatutoryBase('Manual', null, true), true)
  assert.equal(movesStatutoryBase('Manual', null, false), false)
  assert.equal(movesStatutoryBase('Statutory', 'NSSF_EMPLOYEE'), false)
})

test('a statutory figure set by hand counts while it is in force, not once it matches no line', () => {
  assert.equal(hasStatutoryEdit([edit({ componentCode: 'NSSF_EMPLOYEE', state: 'Applied' })]), true)
  assert.equal(hasStatutoryEdit([edit({ componentCode: 'INCOME_TAX', state: 'Changed' })]), true)
  assert.equal(hasStatutoryEdit([edit({ componentCode: 'NSSF_EMPLOYER', state: 'NotApplied' })]), false)
  assert.equal(hasStatutoryEdit([edit({ componentCode: 'BASIC', state: 'Applied' })]), false)
  assert.equal(hasStatutoryEdit(null), false)
})

const logRow = (over: Partial<EditLogRow>): EditLogRow => ({
  editLogId: 1, employeeId: 10, employeeName: 'Rami', kind: 'Line', action: 'Edited', lineEditId: 1, componentName: 'NSSF Employee Share',
  sourceType: 'Statutory', currencyCode: 'USD', oldAmount: 45, newAmount: 40, oldBasis: null, newBasis: null,
  reason: 'NSSF office confirmed 40.00', actedByName: 'Sara Nasr', actedAtUtc: '2099-05-01T13:33:00', byPersonPaid: false, ...over,
})

test('after a Keep the first save stays readable: who first changed the line, from what, to what, why', () => {
  const kept = [logRow({ editLogId: 9, action: 'Confirmed', oldAmount: 49.5, newAmount: 40, actedByName: 'Owner' }), logRow({ editLogId: 4 })]
  assert.equal(firstChange(edit({ lineEditId: 1 }), kept)?.actedByName, 'Sara Nasr')
  assert.equal(firstChange(edit({ lineEditId: 1 }), kept)?.oldAmount, 45)
  assert.equal(firstChange(edit({ lineEditId: 1 }), [logRow({ editLogId: 4 })]), null)          // saved once: the row itself says it
  assert.equal(firstChange(edit({ lineEditId: 2 }), kept), null)                                // another edit's record
  assert.equal(firstChange(edit({ lineEditId: 1 }), null), null)
})
