/* src/services/payrollService.ts — every payroll endpoint, one object per area. */
import { apiRequest } from '../api/client'
import type { PayslipShortDays,
  AttendanceReadiness, EmployeePayslip, MyPayslip, NssfRate, NssfRateUpsertRequest,
  PayrollAdjustment, PayrollAdjustmentBulkRequest, PayrollAdjustmentBulkResult, PayrollComponentType,
  PayrollRunApproveRequest, PayrollRunCreateRequest, PayrollRunDetail, PayrollRunListItem, PayrollRunStaleness,
  PayslipDetail, PayslipLineLookup, PayslipRow, SalaryAdvance, StatutoryReportRow, TaxBracket,
  TaxBracketUpsertRequest, PayBasis, PayrollChangeResult, PayrollRunChanges, PayrollRunPeople, PayslipChanges, PayslipLineAddRequest,
  PayslipLineEditRequest,
} from '../types/payroll'

/**
 * Payroll runs — the month lifecycle. Every read is PAYROLL_VIEW; create / generate / review / cancel are
 * PAYROLL_RUN; approve is PAYROLL_APPROVE and then the Owner alone (QA3 PAY-12).
 */
export const payrollRunsService = {
  getList: () => apiRequest<PayrollRunListItem[]>('/api/payroll/runs'),
  get: (id: number) => apiRequest<PayrollRunDetail>(`/api/payroll/runs/${id}`),
  getPayslips: (id: number) => apiRequest<PayslipRow[]>(`/api/payroll/runs/${id}/payslips`),
  readiness: (period: string) =>
    apiRequest<AttendanceReadiness>(`/api/payroll/readiness?period=${encodeURIComponent(period)}`),
  /** `runType` omitted means Primary — the server's default, not restated here. */
  create: (body: PayrollRunCreateRequest) =>
    apiRequest<{ payrollRunId: number }>('/api/payroll/runs', {
      method: 'POST', body: JSON.stringify(body),
    }),
  generate: (id: number) =>
    apiRequest<{ payslipCount: number; payslipsWithWarnings: number }>(
      `/api/payroll/runs/${id}/generate`, { method: 'POST' }),
  sendToReview: (id: number) =>
    apiRequest<{ status: string }>(`/api/payroll/runs/${id}/send-to-review`, { method: 'POST' }),
  /**
   * Approves and locks — the Owner's act (the procedure admits the Owner alone). `allowEarlyLock` is true
   * only for an EARLY LOCK the Owner confirmed (QA3 PAY-3): without it a primary whose last day is not
   * over is refused. The body is always sent, so the flag never depends on how an empty POST is read.
   */
  approve: (id: number, body: PayrollRunApproveRequest = { allowEarlyLock: false }) =>
    apiRequest<{ status: string; lockedAt: string }>(`/api/payroll/runs/${id}/approve`, {
      method: 'POST', body: JSON.stringify(body),
    }),
  /**
   * What changed since the run was generated (QA3 PAY-5 / REL-3) — the comparison Approve makes before it
   * locks: each payslip's inputs and the run-wide ones against the data now. Empty items = up to date.
   */
  staleness: (id: number) => apiRequest<PayrollRunStaleness>(`/api/payroll/runs/${id}/staleness`),
  cancel: (id: number, reason: string) =>
    apiRequest<{ status: string }>(`/api/payroll/runs/${id}/cancel`, {
      method: 'POST', body: JSON.stringify({ reason }),
    }),
  paymentSheet: (id: number) =>
    apiRequest<PayslipRow[]>(`/api/payroll/runs/${id}/payment-sheet`),

  /** The NSSF/tax sheet for a run. Figures are in the run's primary currency — say so when shown. */
  statutoryReport: (id: number) =>
    apiRequest<StatutoryReportRow[]>(`/api/payroll/runs/${id}/statutory-report`),

  /* ── script 128: the pay basis, and everything changed by hand ── */
  /** The run paid by attendance or on full salary (PAYROLL_BASIS_SET), regenerated straight after when the caller may. */
  setBasis: (id: number, payBasis: PayBasis, reason: string) =>
    apiRequest<PayrollChangeResult>(`/api/payroll/runs/${id}/basis`, {
      method: 'PUT', body: JSON.stringify({ payBasis, reason }),
    }),
  /** One person paid the other way; null = back to the run's basis. */
  setEmployeeBasis: (id: number, employeeId: number, basis: PayBasis | null, reason: string) =>
    apiRequest<PayrollChangeResult>(`/api/payroll/runs/${id}/employees/${employeeId}/basis`, {
      method: 'PUT', body: JSON.stringify({ basis, reason }),
    }),
  /** Everything changed by hand in the run. Its run.generatedAt is what the Approve dialog sends back. */
  changes: (id: number) => apiRequest<PayrollRunChanges>(`/api/payroll/runs/${id}/changes`),
  /** Script 130: the run's people, their pay basis and the readiness counts of their month (PAYROLL_VIEW). */
  people: (id: number) => apiRequest<PayrollRunPeople>(`/api/payroll/runs/${id}/people`),
  /** A person's payslip in a run as it is now (every generation renumbers the payslips). */
  findPayslip: (runId: number, employeeId: number) =>
    apiRequest<{ payslipId: number; generatedAt: string | null }>(`/api/payroll/runs/${runId}/employees/${employeeId}/payslip`),
}

export const payslipsService = {
  /**
   * One payslip. Readable by a PAYROLL_VIEW holder, OR by the employee it is about once the run is
   * approved — so this is safe to call from "My payslips" without a permission check first. A 403
   * is the honest answer for somebody else's slip and should be shown, not swallowed.
   */
  get: (id: number) => apiRequest<PayslipDetail>(`/api/payroll/payslips/${id}`),

  /** The days behind the payslip's "N day(s) short" line (script 109). Same access as the payslip itself. */
  shortDays: (id: number) => apiRequest<PayslipShortDays>(`/api/payroll/payslips/${id}/short-days`),

  /** The caller's own payslips. Authentication only — everybody is paid, so everybody may look. */
  mine: () => apiRequest<MyPayslip[]>('/api/me/payslips'),

  /** One employee's payslips across every run, drafts included — the HR tab. Managerial. */
  forEmployee: (employeeId: number) =>
    apiRequest<EmployeePayslip[]>(`/api/payroll/employees/${employeeId}/payslips`),

  /**
   * "Was this request paid?" Resolves to null on a 404, which is the ordinary "not yet" answer —
   * callers render their badge only when this is non-null. A PAYROLL_VIEW holder may ask about any
   * line; anybody else gets an answer only about their own payslip of an approved run (QA3 WEB-15).
   */
  lineLookup: (sourceType: string, sourceId: number) =>
    apiRequest<PayslipLineLookup>(
      `/api/payroll/lines/lookup?sourceType=${encodeURIComponent(sourceType)}&sourceId=${sourceId}`,
    ).catch(() => null),
  setPayment: (id: number, body: { paymentMethod: 'Bank' | 'Cash'; paymentReference?: string | null }) =>
    apiRequest<{ paidAt: string }>(`/api/payroll/payslips/${id}/payment`, {
      method: 'POST', body: JSON.stringify(body),
    }),

  /* ── script 128: payslip lines edited by hand (PAYROLL_LINE_EDIT). A line is named by its stable key and the
     figure the editor saw, never by its id: every save regenerates the run and renumbers every line. ── */
  editLine: (runId: number, employeeId: number, body: PayslipLineEditRequest) =>
    apiRequest<PayrollChangeResult>(`/api/payroll/runs/${runId}/employees/${employeeId}/lines`, {
      method: 'PUT', body: JSON.stringify(body),
    }),
  addLine: (runId: number, employeeId: number, body: PayslipLineAddRequest) =>
    apiRequest<PayrollChangeResult>(`/api/payroll/runs/${runId}/employees/${employeeId}/lines`, {
      method: 'POST', body: JSON.stringify(body),
    }),
  revertEdit: (lineEditId: number, reason: string) =>
    apiRequest<PayrollChangeResult>(`/api/payroll/line-edits/${lineEditId}/revert`, {
      method: 'POST', body: JSON.stringify({ reason }),
    }),
  /** The payslip's changes with their reasons — PAYROLL_VIEW; the employee never calls it. */
  changes: (id: number) => apiRequest<PayslipChanges>(`/api/payroll/payslips/${id}/changes`),
}

export const advancesService = {
  getList: (opts?: { employeeId?: number; openOnly?: boolean }) => {
    const p = new URLSearchParams()
    if (opts?.employeeId) p.set('employeeId', String(opts.employeeId))
    p.set('openOnly', opts?.openOnly === false ? 'false' : 'true')
    return apiRequest<SalaryAdvance[]>(`/api/payroll/advances?${p}`)
  },
  /*
   * THERE IS NO create HERE, and that is deliberate. An advance comes into existence ONLY through
   * an approved SALARY_ADVANCE request — the payroll row is written by the final approval, and
   * payroll.usp_Advance_Create refuses outright and points at the request type. The direct-create
   * this file used to expose posted to /api/payroll/advances, a route the API has never had: the
   * button wrote to a wall. Raise a request instead.
   */
  updateMonthly: (id: number, monthlyDeduction: number) =>
    apiRequest<{ monthlyDeduction: number }>(`/api/payroll/advances/${id}/monthly`, {
      method: 'PUT', body: JSON.stringify({ monthlyDeduction }),
    }),
}

export const adjustmentsService = {
  getForPeriod: (period: string) =>
    apiRequest<PayrollAdjustment[]>(`/api/payroll/adjustments?period=${encodeURIComponent(period)}`),
  // NO single-employee create. ONE adjustment is raised as a request —
  // payrollAdjustmentsService.create in workflowService.ts — and both that route and its procedure
  // are gone/refusing.

  /**
   * One adjustment for EVERY active employee. PAYROLL_APPROVE, not PAYROLL_RUN: this is the act
   * that gives the whole company something, so it carries the trust that locks a run rather than
   * the one that prepares it.
   *
   * SAFE TO RE-SUBMIT. The procedure skips anyone already carrying this component, period and
   * reason, so a double click gives the second call `employeesGiven: 0` instead of a double payment.
   * Report the number it returns, not the headcount.
   *
   * Every refusal is the procedure's own sentence, arriving as a 400 — a non-positive amount, a
   * blank reason, an unknown component or currency. Show it verbatim.
   */
  createBulk: (body: PayrollAdjustmentBulkRequest) =>
    apiRequest<PayrollAdjustmentBulkResult>('/api/payroll/adjustments/bulk', {
      method: 'POST', body: JSON.stringify(body),
    }),
  /**
   * Still a live endpoint, and nothing in the app calls it: the procedure now refuses a consumed
   * row AND a request-authorised one, which between them is every row the app can produce. Kept
   * because the pre-request rows are still deletable, and removing the last caller does not remove
   * the reason the endpoint exists.
   */
  remove: (id: number) =>
    apiRequest<{ deleted: number }>(`/api/payroll/adjustments/${id}`, { method: 'DELETE' }),
  componentTypes: () =>
    apiRequest<PayrollComponentType[]>('/api/payroll/component-types'),
}

/**
 * INCOME TAX TIERS — hr.TAX_BRACKET, through hr.usp_TaxBracket_*. PAYROLL_RUN throughout.
 *
 * `rate` crosses the wire as a FRACTION (0..1), which is what the procedure validates. The screen
 * shows percent; the conversion belongs at the edge, not here.
 */
export const taxBracketsService = {
  getAll: () => apiRequest<TaxBracket[]>('/api/payroll/tax-brackets'),
  create: (body: TaxBracketUpsertRequest) =>
    apiRequest<TaxBracket>('/api/payroll/tax-brackets', {
      method: 'POST', body: JSON.stringify(body),
    }),
  update: (id: number, body: TaxBracketUpsertRequest) =>
    apiRequest<TaxBracket>(`/api/payroll/tax-brackets/${id}`, {
      method: 'PUT', body: JSON.stringify(body),
    }),
  remove: (id: number) =>
    apiRequest<void>(`/api/payroll/tax-brackets/${id}`, { method: 'DELETE' }),
}

/**
 * NSSF SCHEMES — hr.NSSF_RATE, through hr.usp_NssfRate_*. PAYROLL_RUN throughout.
 *
 * NO remove, and that is the point: a scheme's rates are law at a date, and payslips already
 * computed from a row are explained by it. A rate that changes gets a NEW row with a later
 * effectiveFrom — which is what the page's "New version" action creates — so re-running an old
 * month still computes what it computed at the time. The procedures offer no delete either.
 */
export const nssfRatesService = {
  getAll: () => apiRequest<NssfRate[]>('/api/payroll/nssf-rates'),
  create: (body: NssfRateUpsertRequest) =>
    apiRequest<NssfRate>('/api/payroll/nssf-rates', {
      method: 'POST', body: JSON.stringify(body),
    }),
  update: (id: number, body: NssfRateUpsertRequest) =>
    apiRequest<NssfRate>(`/api/payroll/nssf-rates/${id}`, {
      method: 'PUT', body: JSON.stringify(body),
    }),
}
