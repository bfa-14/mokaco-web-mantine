/**
 * SCRIPT 128 — THE PAY BASIS AND PAYSLIP LINES EDITED BY HAND, what the pages offer and how they read a change.
 * Mirrored from the procedures of docs/128_pay_basis_and_line_edits.sql in the API, so a button appears exactly
 * where the server would honour it; the server stays the lock and every refusal still arrives as its own sentence.
 *
 *   - A primary run of Draft or Review has a pay basis (attendance or full salary), and so may each person in it.
 *     A supplemental has none; its lines are still editable.
 *   - Nobody changes their own pay — except the Owner and the Admin (the owner's rule: they hold every permission).
 *     Every change made by the person a payslip pays is marked in red for the Owner.
 *   - No upper limit (the owner's rule): a tip above what was distributed, an expense above what was approved, an
 *     instalment above what is still owed are paid as edited — and said so, in red, before saving and at Approve.
 *     Once the run is approved the sentences are in the past tense, against the record's figure approval kept.
 *   - While an edit waits for the run to be regenerated, its line still reads the old figure: the page shows the
 *     edit's figure, and a save names that one (a second editor never silently replaces the first).
 *   - The Approve dialog keeps the generation its list showed and sends it back; it refuses to go on while the run
 *     was regenerated since, while a change waits for a regenerate, or while an edit must be confirmed.
 *
 * No imports but types, and nothing that reads the browser: `npm test` runs this with Node alone.
 */
import type {
  EditLogRow, LineEditRow, PayBasis, PayrollComponentType, PayrollRunChanges, PayrollRunStatus, PayrollRunType, PayslipLine,
  RunChangeSummary,
} from '../../types/payroll'

/** The run is open to changes made by hand. */
export function isOpenRun(status: PayrollRunStatus | string | null | undefined): boolean {
  return status === 'Draft' || status === 'Review'
}

/**
 * The payslip pays the reader and the reader may NOT change it: everybody but the Owner and the Admin. (The two
 * hold every permission, own pay included; their changes are marked red for the Owner.)
 */
export function ownChangeBlocked(isViewerOwn: boolean | null | undefined, viewerHasFullAccess: boolean | null | undefined): boolean {
  return Boolean(isViewerOwn) && !viewerHasFullAccess
}

/** "Change…" on a pay basis: PAYROLL_BASIS_SET, a primary run still open, and not the reader's own pay (above). */
export function canSetBasis(
  hasPermission: boolean,
  run: { status: PayrollRunStatus | string; runType: PayrollRunType | string } | null | undefined,
  ownBlocked = false,
): boolean {
  return hasPermission && run != null && isOpenRun(run.status) && run.runType === 'Primary' && !ownBlocked
}

/** The pencil, "Add a line…": PAYROLL_LINE_EDIT, a run still open (primary or supplemental), not one's own pay. */
export function canEditLines(
  hasPermission: boolean,
  run: { status: PayrollRunStatus | string } | null | undefined,
  ownBlocked = false,
): boolean {
  return hasPermission && run != null && isOpenRun(run.status) && !ownBlocked
}

/* ── the Approve dialog ──────────────────────────────────────────────────────────────────────────── */

export type ApproveState = 'Loading' | 'Reload' | 'Blocked' | 'NeedTick' | 'NeedEarlyTick' | 'Ready'

/**
 * What the Approve button may do. Loading until the dialog's own list arrived; Reload when the page header
 * (refreshed by live updates) names another generation than the list; Blocked while a change waits for a
 * regenerate or an edit must be confirmed (the server refuses both); NeedTick while the list has a change the
 * Owner has not ticked as checked (a run on full salary with no line edit included); NeedEarlyTick for an early
 * lock not confirmed yet.
 */
export function approveState(s: {
  loading: boolean
  snapshotGeneratedAt: string | null | undefined
  headerGeneratedAt: string | null | undefined
  changeCount: number
  blocked: boolean
  ticked: boolean
  early: boolean
  earlyConfirmed: boolean
}): ApproveState {
  if (s.loading || s.snapshotGeneratedAt === undefined) return 'Loading'
  if ((s.snapshotGeneratedAt ?? null) !== (s.headerGeneratedAt ?? null)) return 'Reload'
  if (s.blocked) return 'Blocked'
  if (s.changeCount > 0 && !s.ticked) return 'NeedTick'
  if (s.early && !s.earlyConfirmed) return 'NeedEarlyTick'
  return 'Ready'
}

export interface ChangeSummary {
  /** Every change the Owner is shown: the run on full salary, each person paid the other way, each line edit. */
  count: number
  /** People with a basis of their own or an edit. */
  people: number
  lines: number
  waiting: number
  notApplied: number
  changed: number
  exempt: number
  /** Payslips on full salary. */
  fullCount: number
  runOnFull: boolean
  /** A change saved after the last generation (including a pay basis change, which has no state of its own). */
  changedSinceGenerated: boolean
  /** Approve would be refused: something waits for a regenerate, or an edit must be confirmed. */
  blocked: boolean
}

export function summarizeChanges(changes: PayrollRunChanges | null | undefined): ChangeSummary {
  const run = changes?.run ?? null
  const edits = changes?.edits ?? []
  const employees = changes?.employees ?? []
  const runOnFull = run?.payBasis === 'Full'
  const count = (runOnFull ? 1 : 0) + employees.length + edits.length
  const people = new Set([...employees.map((e) => e.employeeId), ...edits.map((e) => e.employeeId)]).size
  const waiting = edits.filter((e) => e.state === 'Waiting').length
  const changed = edits.filter((e) => e.state === 'Changed').length
  const changedSinceGenerated = Boolean(run?.changedSinceGenerated)
  return {
    count,
    people,
    lines: edits.length,
    waiting,
    notApplied: edits.filter((e) => e.state === 'NotApplied').length,
    changed,
    exempt: edits.filter((e) => e.state === 'Exempt').length,
    fullCount: run?.fullCount ?? 0,
    runOnFull,
    changedSinceGenerated,
    blocked: waiting > 0 || changed > 0 || changedSinceGenerated,
  }
}

/* ── what an edit does ───────────────────────────────────────────────────────────────────────────── */

/**
 * What an edit means for its record, one key per sentence (payroll.edit.effect.<Key>). The "Above" keys are the
 * owner's no-upper-limit rule: the figure is paid as edited, and the sentence says how far above the record it goes.
 */
export type EditEffect =
  | 'SameMonth' | 'Pinned' | 'BasicZero' | 'BasicChanged'
  | 'TipLower' | 'TipAbove'
  | 'ExpenseClosed' | 'ExpenseAbove' | 'ExpenseNextRun'
  | 'AdvanceReduced' | 'AdvanceAbove' | 'AdvanceSkipped'
  | 'AdjustmentCancelled' | 'AdjustmentAbove'
  | 'SettlementClosed' | 'SettlementWaived' | 'UnusedLeaveWaived'
  | 'PayoutClosed' | 'PayoutNextRun'
  | 'Added'

export interface EditFacts {
  sourceType: string
  componentCode: string | null | undefined
  /** The computed figure (what the line read before the edit, or what is computed now). */
  computed: number | null | undefined
  newAmount: number
  isAdded: boolean
  /** The record's own figure (tips distributed, expense approved, still owed on the advance). */
  sourceLimit?: number | null
}

export function editEffect(f: EditFacts): EditEffect {
  if (f.isAdded) return 'Added'
  const computed = f.computed ?? 0
  const limit = f.sourceLimit ?? computed
  switch (f.sourceType) {
    case 'Salary':
      // the basic: NSSF and tax follow it, the day rate of the deductions does not (it comes from the salary on file)
      if (f.componentCode === 'BASIC') return f.newAmount === 0 ? 'BasicZero' : 'BasicChanged'
      return 'SameMonth'
    case 'Tip':
      if (f.newAmount > limit) return 'TipAbove'
      return f.newAmount < computed ? 'TipLower' : 'SameMonth'
    case 'Expense':
      if (f.newAmount === 0) return 'ExpenseNextRun'
      if (f.newAmount > limit) return 'ExpenseAbove'
      return f.newAmount < limit ? 'ExpenseClosed' : 'SameMonth'
    case 'Advance':
      // the instalment is not the record: only what is still owed on the advance says "above"
      if (f.newAmount === 0) return 'AdvanceSkipped'
      return f.sourceLimit != null && f.newAmount > f.sourceLimit ? 'AdvanceAbove' : 'AdvanceReduced'
    case 'Adjustment':
      if (f.newAmount === 0) return 'AdjustmentCancelled'
      return f.newAmount > computed ? 'AdjustmentAbove' : 'SameMonth'
    case 'Separation':
      if (f.newAmount === 0) return f.componentCode === 'UNUSED_LEAVE' ? 'UnusedLeaveWaived' : 'SettlementWaived'
      return f.newAmount < computed ? 'SettlementClosed' : 'SameMonth'
    case 'LeavePayout':
      if (f.newAmount === 0) return 'PayoutNextRun'
      return f.newAmount < computed ? 'PayoutClosed' : 'SameMonth'
    case 'Statutory':
      return 'Pinned'
    default:
      return 'SameMonth'
  }
}

/** The effects that give money away for good, or pay beyond a record: red for the Owner. */
export const RED_EFFECTS: readonly EditEffect[] = [
  'BasicZero', 'TipLower', 'TipAbove', 'ExpenseClosed', 'ExpenseAbove', 'AdvanceAbove', 'AdjustmentAbove',
  'AdjustmentCancelled', 'SettlementClosed', 'SettlementWaived', 'UnusedLeaveWaived', 'PayoutClosed',
]

/** How far above its record an edited figure goes (0 when it does not): the "Above" sentences' amount. */
export function amountAbove(newAmount: number, sourceLimit: number | null | undefined): number {
  if (sourceLimit == null) return 0
  return Math.max(0, Math.round((newAmount - sourceLimit) * 100) / 100)
}

/**
 * The record's figure a sentence names: the server's (tips distributed, the claim as approved, still owed on the
 * advance - as it stood at approval once the run is approved), else, for a tip or an expense, the computed figure,
 * which is the record's own (the rule editEffect applies).
 */
export function effectLimit(sourceType: string, sourceLimit: number | null | undefined, computed: number | null | undefined): number | null {
  if (sourceLimit != null) return sourceLimit
  return sourceType === 'Tip' || sourceType === 'Expense' ? (computed ?? null) : null
}

/** The i18n key of an effect's sentence: in the past tense once the run is approved (payroll.edit.effectDone.*). */
export function effectKey(effect: EditEffect | string, done: boolean): string {
  return `payroll.edit.${done ? 'effectDone' : 'effect'}.${effect}`
}

/**
 * An edit as the Owner reads it: its effect, the record's figure its sentence names, whether the sentence is in the
 * past tense (the run is approved: the server sends the record's figure approval kept, never the advance repaid since),
 * and whether the row is red (grey rows - exempt - never are).
 */
export function readEdit(e: LineEditRow, runStatus: PayrollRunStatus | string | null | undefined = 'Draft'):
  { effect: EditEffect; red: boolean; grey: boolean; done: boolean; limit: number | null } {
  const computed = e.computedAtEdit ?? e.computedAmount
  const effect = editEffect({
    sourceType: e.sourceType,
    componentCode: e.componentCode,
    computed,
    newAmount: e.newAmount,
    isAdded: e.isAdded,
    sourceLimit: e.sourceLimit,
  })
  const done = runStatus === 'Approved'
  const limit = effectLimit(e.sourceType, e.sourceLimit, computed)
  if (e.state === 'Exempt') return { effect, red: false, grey: true, done, limit }
  const red = e.state === 'Waiting' || e.state === 'NotApplied' || e.state === 'Changed' || e.byPersonPaid
    || RED_EFFECTS.includes(effect)
  return { effect, red, grey: false, done, limit }
}

/**
 * The figure a save names as seen (the server refuses any other): the edit's own while it waits for the run to be
 * regenerated (the line still reads the old figure, the page shows the edit's) or when no line carries it (removed
 * by an edit to 0, not applied); the line's figure otherwise.
 */
export function seenAmount(line: Pick<PayslipLine, 'amount'> | null | undefined,
  edit: Pick<LineEditRow, 'newAmount' | 'state'> | null | undefined): number {
  if (edit && (edit.state === 'Waiting' || line == null)) return edit.newAmount
  return line?.amount ?? edit?.newAmount ?? 0
}

/** An edit to 0 keeps a 0.00 line for these (their record is settled at approval as paid at 0); others go. */
export function keepsZeroLine(sourceType: string): boolean {
  return sourceType === 'Salary' || sourceType === 'Adjustment' || sourceType === 'Separation'
}

/* ── adding a line ───────────────────────────────────────────────────────────────────────────────── */

/** Paid from their own record: a line of these types added by hand would settle nothing. */
export const ADD_EXCLUDED_CODES: readonly string[] = [
  'ADVANCE', 'EXPENSE', 'TIPS', 'LEAVE_PAYOUT', 'LEAVE_DEDUCTION', 'UNUSED_LEAVE', 'INDEMNITY',
]

/** NSSF and income tax: on a primary, only where the payslip has no such line (an edit of it, never a second one). */
export const STATUTORY_CODES: readonly string[] = ['NSSF_EMPLOYEE', 'NSSF_EMPLOYER', 'INCOME_TAX']

/** The kinds of line the generator counts for NSSF and income tax, besides the standing components. */
const WAGE_CODES: readonly string[] = ['BASIC', 'OVERTIME', 'HOLIDAY_WORK', 'LATE', 'UNPAID_LEAVE', 'ABSENCE']

export function canAddComponent(
  ct: Pick<PayrollComponentType, 'systemCode' | 'isActive'>,
  codesOnPayslip: readonly (string | null | undefined)[],
  runType: PayrollRunType | string,
): boolean {
  if (ct.isActive === false) return false
  const code = ct.systemCode ?? null
  if (code && ADD_EXCLUDED_CODES.includes(code)) return false
  if (code && STATUTORY_CODES.includes(code)) return runType !== 'Supplemental' && !codesOnPayslip.includes(code)
  return true
}

/** "Counts for NSSF and income tax", ticked by default the way the generator counts that kind of line. */
export function defaultInStatutoryBase(ct: Pick<PayrollComponentType, 'systemCode' | 'isStanding'>): boolean {
  return Boolean(ct.isStanding) || (ct.systemCode != null && WAGE_CODES.includes(ct.systemCode))
}

/** The label the basis carries everywhere (payroll.basis.<Basis>). */
export function basisKey(basis: PayBasis | string | null | undefined): 'Attendance' | 'Full' {
  return basis === 'Full' ? 'Full' : 'Attendance'
}

/**
 * The neutral sentence the payslip prints (everyone sees it, it prints, never a reason, and it names no deduction - the
 * lines say which there are, edited or not): on full salary, or paid by attendance while the run is on full salary.
 * Null otherwise - and always for a supplemental (no basis).
 */
export function payslipBasisNote(payBasis: PayBasis | null | undefined, runBasis: PayBasis | null | undefined): 'payslipNote' | 'payslipNoteAttendance' | null {
  if (payBasis === 'Full') return 'payslipNote'
  if (payBasis === 'Attendance' && runBasis === 'Full') return 'payslipNoteAttendance'
  return null
}

/* ── from the second review of script 128 ────────────────────────────────────────────────────────── */

/**
 * The run's full salary in the list of changes: red when the person who set it GAINED from it (on full salary themselves,
 * with something attendance would have deducted from their own payslip), a grey note when they are only paid by the run
 * too, nothing otherwise. Red every month (HR is always paid by the run) taught the Owner to read red as noise.
 */
export function runBasisMark(run: Pick<RunChangeSummary, 'basisSetByIsPaid' | 'basisSetByGains'> | null | undefined): 'red' | 'note' | null {
  if (!run) return null
  if (run.basisSetByGains) return 'red'
  return run.basisSetByIsPaid ? 'note' : null
}

/** The kinds of line the generator adds up for NSSF and income tax (Generate, part K); a line added by hand counts when
 *  its edit says so. */
export const STATUTORY_BASE_SOURCES: readonly string[] = ['Salary', 'Overtime', 'Leave', 'Attendance', 'ExitPermission']

/** Changing this line moves the computed NSSF and income tax (it is in their base, and is not one of them). */
export function movesStatutoryBase(sourceType: string, componentCode: string | null | undefined, addedInBase?: boolean | null): boolean {
  if (componentCode && STATUTORY_CODES.includes(componentCode)) return false
  if (sourceType === 'Manual') return Boolean(addedInBase)
  return STATUTORY_BASE_SOURCES.includes(sourceType)
}

/** The payslip has an NSSF or income tax line set by hand that is still in force (applied, waiting or to confirm). */
export function hasStatutoryEdit(edits: readonly Pick<LineEditRow, 'componentCode' | 'state'>[] | null | undefined): boolean {
  return (edits ?? []).some((e) => e.componentCode != null && STATUTORY_CODES.includes(e.componentCode)
    && e.state !== 'NotApplied' && e.state !== 'Exempt')
}

/**
 * The FIRST save of an edit that was saved again since (a Keep after "Computed differently", a new figure): who first
 * changed the line, from what, to what, and why - the Owner approving reads it, not only the last save. Null when the
 * edit was saved once (or its first save is older than the record kept).
 */
export function firstChange(e: Pick<LineEditRow, 'lineEditId'>, log: readonly EditLogRow[] | null | undefined): EditLogRow | null {
  const rows = (log ?? []).filter((g) => g.kind === 'Line' && g.lineEditId === e.lineEditId
    && (g.action === 'Edited' || g.action === 'Added' || g.action === 'Confirmed' || g.action === 'Changed'))
  if (rows.length < 2) return null
  const first = rows.reduce((a, b) => (b.editLogId < a.editLogId ? b : a))
  return first.action === 'Edited' || first.action === 'Added' ? first : null
}
