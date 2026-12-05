/* The SIS link (API script 127): each approved payroll run posted to the SIS expenses. Shapes as the API answers them. */

export type SisPaymentType = 'Bank' | 'Cash'
export type SisDateRule = 'PeriodEnd' | 'SendDay'

/** One HRMS branch and the SIS branch its staff are posted to (null = none). */
export interface SisBranchMapRow {
  branchId: number
  branchName: string
  branchIsActive: boolean
  sisBranchId: number | null
  sisBranchName: string | null
}

/** Settings > SIS link. Never the SIS user: only whether one is saved, by whom and when. */
export interface SisLinkView {
  enabled: boolean
  baseUrl: string | null
  defaultUrl: string
  effectiveUrl: string
  companyRef: string | null
  categoryName: string
  paymentType: SisPaymentType
  dateRule: SisDateRule
  defaultSisBranchId: number | null
  defaultSisBranchName: string | null
  credentialsSaved: boolean
  credentialsUnreadable: boolean
  credentialsAtUtc: string | null
  credentialsBy: string | null
  modifiedAtUtc: string | null
  modifiedBy: string | null
  production: boolean
  /** What stops the link from signing in to SIS, in a sentence; null when nothing does. */
  problem: string | null
  branches: SisBranchMapRow[]
  /** One of the extra databases of SIS's testing site (sent as X-SIS-Database); null = none (production, the main one). */
  databaseKey: string | null
  /** This server reaches SIS on the same computer (127.0.0.1) under the SIS address's own name (the server's Sis:SameServer). */
  sameServer: boolean
  /** SIS refused the saved password then: nothing signs in to SIS with it until the SIS user or these settings are saved again. */
  signInRefusedAtUtc: string | null
  /** Which problem `problem` is: the settings page words some of them itself ("enter them below"); null with none. */
  problemCode?: SisProblemCode | null
}

/** What stops the link (the server's SisProblemCodes). */
export type SisProblemCode = 'address' | 'liveFromTest' | 'databaseKey' | 'noUser' | 'userUnreadable' | 'noCompany' | 'signInRefused'

export interface SisLinkSavePayload {
  enabled: boolean
  baseUrl: string | null
  companyRef: string | null
  categoryName: string
  paymentType: SisPaymentType
  dateRule: SisDateRule
  defaultSisBranchId: number | null
  defaultSisBranchName: string | null
  /** Blank = none. */
  databaseKey: string | null
}

/** A branch of SIS, as the SIS user sees it. */
export interface SisBranch {
  id: number
  code: string | null
  name: string | null
  isHeadOffice: boolean
}

export interface SisActionResult {
  ok: boolean
  message: string
}

export type SisTestOutcome = 'ok' | 'warn' | 'fail'

export interface SisTestStep {
  step: string
  outcome: SisTestOutcome
  message: string
}

export interface SisTestResult {
  ok: boolean
  steps: SisTestStep[]
  sisBranches: SisBranch[]
  milliseconds: number
}

/* ---- the payroll run page ---------------------------------------------------------------------------------- */

export type SisPostingState = 'notApproved' | 'linkOff' | 'notSent' | 'sending' | 'posted' | 'failed' | 'skipped'

/** One expense row: one per SIS branch. `sent` false = its total is 0 or less (shown, not sent). */
export interface SisPlanRow {
  rowNo: number
  /** null: HRMS branches with no SIS branch whose total is 0 or less (shown, never sent). */
  sisBranchId: number | null
  sisBranchName: string
  sisBranchCode: string | null
  hrmsBranches: string[]
  employeeCount: number
  amount: number
  reference: string
  description: string
  sent: boolean
  note: string | null
  /** Script 133: the row goes to SIS's head office (shown as "Head office"; sisBranchName keeps SIS's name). */
  sisIsHeadOffice?: boolean
}

export interface SisBranchCost {
  branchId: number | null
  branchName: string | null
  employeeCount: number
  earningsUsd: number
  deductionsUsd: number
  employerCostUsd: number
  totalUsd: number
  tipsUsd: number
  refundsUsd: number
  withheldUsd: number
  advancesUsd: number
}

export interface SisPreview {
  rows: SisPlanRow[]
  totalUsd: number
  /** yyyy-MM-dd; null = the day it is sent. */
  expenseDate: string | null
  problems: string[]
  costs: SisBranchCost[]
}

export interface SisPostingRowRecord {
  sisPostingId: number
  rowNo: number
  sisBranchId: number | null
  sisBranchName: string | null
  hrmsBranches: string | null
  employeeCount: number | null
  amount: number
  reference: string | null
  description: string | null
  sent: boolean
  note: string | null
  expenseNumber: string | null
  sisExpenseId: number | null
  /** Script 133: SIS's action for the row (add | error | skip); null = SIS never answered it (absent from an older server). */
  sisAction?: SisRowAction | null
  /** Script 133: SIS's "field: message" lines for the row, joined with "\n"; null = none. */
  sisErrors?: string | null
  /** Script 133: SIS's own message for the row. */
  sisMessage?: string | null
  /** Script 133: the row's SIS branch is SIS's head office (as the branch map says; absent from an older server). */
  sisIsHeadOffice?: boolean
}

/** What SIS said it would do (a check) or did (a send) with one row. */
export type SisRowAction = 'add' | 'error' | 'skip'

export type SisAttemptStatus = 'Pending' | 'Posted' | 'Failed' | 'Skipped'

export interface SisPostingAttempt {
  sisPostingId: number
  payrollRunId: number
  attempt: number
  status: SisAttemptStatus
  trigger: 'Approve' | 'Manual'
  baseUrl: string | null
  companyRef: string | null
  expenseDate: string | null
  totalUsd: number | null
  expenseNumbers: string | null
  message: string | null
  userId: number | null
  userName: string | null
  startedAtUtc: string
  finishedAtUtc: string | null
  /** SIS's answer to the real import was lost: no new attempt before this (SIS may still be saving it). */
  retryAfterUtc: string | null
  rows: SisPostingRowRecord[]
}

/** The fixed sentences of the card, worded by the page itself (English or Arabic); null = the server's text as it is. */
export type SisMessageCode = 'posted' | 'alreadyInSis' | 'notSent' | 'linkOff' | 'linkOffAtApproval' | 'stoppedHalfWay' | 'closedDay'

export interface SisRunView {
  payrollRunId: number
  runStatus: string
  linkEnabled: boolean
  state: SisPostingState
  message: string | null
  messageCode: SisMessageCode | null
  expenseNumbers: string | null
  /** The run may be posted now (approved, not posted, not being sent, the link on, no wait). The page adds the permission. */
  canPost: boolean
  /** SIS's answer to the last real import was lost: no Retry before this. */
  retryAfterUtc: string | null
  /** Where a posting would go now. */
  sisAddress: string
  /** The day the run was approved, in Beirut. */
  approvedOn: string | null
  preview: SisPreview | null
  attempts: SisPostingAttempt[]
  /** What stops every sign-in to SIS right now (a refused password, no SIS user...), for a run not posted yet: no Post / Retry while it lasts. */
  linkProblem?: string | null
  /** The figures of a `messageCode` sentence (closedDay: sisText - SIS's own words - and date). */
  messageArgs?: Record<string, string> | null
  /* ---- script 133 (absent from an older server) ---- */
  /** Approved, no Posted attempt, and not being sent right now: the page says "Not posted to SIS". */
  notPosted?: boolean
  /** Always the English "Not posted to SIS" (or null): the page words it itself. */
  notPostedLabel?: string | null
  /** "Check with SIS" may be pressed now (the page adds the permission: SIS_LINK_ADMIN or PAYROLL_APPROVE). */
  canCheck?: boolean
  /** The run's last 10 sends to SIS (checks and sends), newest first. */
  sends?: SisSendRow[]
}

export interface SisPostResult {
  status: 'Posted' | 'Failed' | 'Skipped'
  message: string
  expenseNumbers: string | null
  run: SisRunView | null
}

/* ---- script 133: "Check with SIS" ------------------------------------------------------------------------- */

/**
 *  ok            SIS would take every row (nothing was saved)
 *  alreadyInSis  SIS already holds the run's expenses (adding up to the run's total): a send marks it posted and sends nothing
 *  refused       SIS refused at least one row (each row's sisErrors say why)
 *  notReady      the HRMS stopped before asking SIS (problems say why)
 *  lost          SIS's answer was not a check's answer, or never came
 *  failed        SIS refused the sign-in or the call itself (403, 404 ...): message says so
 */
export type SisCheckVerdict = 'ok' | 'alreadyInSis' | 'refused' | 'notReady' | 'lost' | 'failed'

export interface SisFieldError {
  field: string | null
  message: string | null
}

export interface SisCheckRow {
  rowNo: number
  sisBranchId: number | null
  sisBranchCode: string | null
  sisBranchName: string
  sisIsHeadOffice: boolean
  hrmsBranches: string[]
  employeeCount: number
  amount: number
  reference: string
  description: string
  sent: boolean
  note: string | null
  /** null: not sent to SIS (sent false, or the verdict is notReady / lost / failed). */
  sisAction: SisRowAction | null
  sisErrors: SisFieldError[]
  sisMessage: string | null
}

export interface SisFoundExpense {
  number: string | null
  reference: string | null
  amount: number
  currencyCode: string | null
  branchName: string | null
  expenseDate: string | null
}

export interface SisCheckResult {
  verdict: SisCheckVerdict
  message: string
  checkedAtUtc: string
  /** The date the rows carry (yyyy-MM-dd); null = left to SIS. */
  expenseDate: string | null
  totalUsd: number
  /** The send log row of the dry run; null when nothing was sent to SIS. */
  sendId: number | null
  foundInSis: SisFoundExpense[]
  problems: string[]
  rows: SisCheckRow[]
}

/* ---- script 133: the send log (sis.SEND_LOG) ------------------------------------------------------------ */

export type SisSendKind = 'PayrollCheck' | 'Payroll' | 'BookingCheck' | 'Booking' | 'BookingPay' | 'BookingCancel'
export type SisSendOutcome = 'Saved' | 'NotSaved' | 'Refused' | 'NotAvailable' | 'Lost' | 'Error'

/** One POST of data to SIS (a check or a send; never the sign-in). The bodies come only with GET /api/sis/sends/{id}. */
export interface SisSendRow {
  sendId: number
  kind: SisSendKind
  /** A person's words for the item: "Payroll November 2026", "Payroll November 2026 (supplemental)", "MC-1A2B3C4D". */
  what: string | null
  runId: number | null
  postingId: number | null
  bookingId: number | null
  bookingRef: string | null
  paymentId: number | null
  /** null = automatic (the approval's own posting, the sweep, a worker error row). */
  userId: number | null
  userName: string | null
  startedUtc: string
  /** null = not finished. */
  finishedUtc: string | null
  /** Never finished, started more than 2 minutes ago: the HRMS stopped before SIS answered. */
  stoppedBeforeAnswer: boolean
  dryRun: boolean
  /** SIS's host only. */
  host: string | null
  path: string | null
  /** null: no answer (timeout, unreachable). */
  httpStatus: number | null
  saved: boolean | null
  /** null while not finished. */
  outcome: SisSendOutcome | null
  message: string | null
  requestJson: string | null
  responseJson: string | null
}

/* ---- script 133: "Not posted to SIS" (Settings > SIS link) ------------------------------------------------ */

export interface SisSummaryRun {
  runId: number
  what: string
  runType: string | null
  /** yyyy-MM */
  periodYearMonth: string | null
  approvedAtUtc: string | null
  state: SisPostingState
  message: string
  path: string
}

export interface SisSummaryBooking {
  bookingId: number
  bookingRef: string | null
  state: string | null
  message: string | null
  path: string
}

export interface SisSummary {
  payrollRuns: { count: number; items: SisSummaryRun[] }
  bookings: { count: number; items: SisSummaryBooking[] }
  /** When the SIS link first existed here: runs approved before are not counted. */
  since: string | null
}

/* ---- script 133: Settings > SIS link > Branches ---------------------------------------------------------- */

/** A SIS branch as an HRMS branch is matched with it. */
export interface SisBranchMatch {
  sisBranchId: number
  sisBranchCode: string | null
  sisBranchName: string | null
  isHeadOffice: boolean
  /** false: SIS did not list it now (deleted, or not visible to the SIS user); null when SIS was not read. */
  foundInSis: boolean | null
  sisIsActive: boolean | null
}

/** An automatic match for an HRMS branch not matched yet (same name or code, case and spaces ignored). */
export interface SisBranchProposal {
  sisBranchId: number
  sisBranchCode: string | null
  sisBranchName: string | null
  isHeadOffice: boolean
  by: 'name' | 'code'
}

export interface SisHrmsBranch {
  branchId: number
  name: string
  isActive: boolean
  match: SisBranchMatch | null
  proposed: SisBranchProposal | null
  /** Active employees whose branch this is today. */
  employeeCount: number
}

export interface SisBranchListItem {
  id: number
  code: string | null
  name: string | null
  isActive: boolean
  isHeadOffice: boolean
  /** HRMS branches matched with it now (saved matches only). */
  matchedBranchIds: number[]
}

export interface SisBranchesView {
  hrmsBranches: SisHrmsBranch[]
  sisBranches: SisBranchListItem[]
  /** Where sisBranches came from: branches (GET /api/branches), lookups (the SIS user lacks Branches.View), null = SIS not read. */
  sisSource: 'branches' | 'lookups' | null
  /** Why SIS was not read, in a sentence. */
  sisProblem: string | null
  sisNote: string | null
  company: string | null
  /** "Employees with no branch go to"; null = not chosen. */
  noBranch: SisBranchMatch | null
  employeesWithoutBranch: number
  /** What "Bring the branches from SIS" would create. */
  missingInHrms: { id: number; code: string | null; name: string | null }[]
}

export interface SisBranchMatchItem {
  branchId: number
  sisBranchId: number | null
  sisBranchCode: string | null
  sisBranchName: string | null
  isHeadOffice: boolean
}

export interface SisBranchesSavePayload {
  items: SisBranchMatchItem[]
  noBranch: Omit<SisBranchMatchItem, 'branchId'> | null
}

export interface SisBringResult {
  ok: boolean
  message: string
  created: { branchId: number; name: string; sisBranchId: number; sisBranchCode: string | null }[]
}

/* ---- script 133: bookings to SIS (HTTP_CONTRACT_BOOKINGS.md) ------------------------------------------------ */

/**
 * A booking's SIS state (GET /api/bookings/{id}/sis):
 *  off           "Send bookings to SIS" is off          notIncluded  made before bookings were sent to SIS
 *  notSent       not confirmed, or not picked up yet     notReady     an HRMS problem stops it (branch, method...)
 *  waiting       the worker sends it                     sending      being sent now
 *  posted        SIS has the invoice                     refused      SIS refused it (waits for a person: Send again)
 *  notAvailable  SIS answered 404 (no bookings yet, or the module off): asked again every hour
 *  skipped       never sent, and never will be (cancelled before it was sent, total 0)
 */
export type BookingSisState =
  | 'off'
  | 'notIncluded'
  | 'notSent'
  | 'notReady'
  | 'waiting'
  | 'sending'
  | 'posted'
  | 'refused'
  | 'notAvailable'
  | 'skipped'

/** A payment line's SIS state. `lost` is NEVER sent again by itself: Send again asks first (checkedInSis). */
export type BookingSisPaymentState = 'notSent' | 'waiting' | 'sending' | 'withInvoice' | 'posted' | 'refused' | 'lost' | 'skipped'

export type BookingSisCancelState = 'none' | 'waiting' | 'sending' | 'done' | 'refused'

/** Where a booking goes in SIS: its HRMS branch (the room's, else "Bookings belong to") and SIS's match for it. */
export interface BookingSisBranch {
  hrmsBranchId: number
  hrmsBranchName: string | null
  from: 'room' | 'default'
  /** null = the HRMS branch is not matched with SIS. */
  sisBranchId: number | null
  code: string | null
  name: string | null
  isHeadOffice: boolean
}

export interface BookingSisPayment {
  paymentId: number
  /** Negative on a refund. */
  amount: number
  isRefund: boolean
  currencyCode: string | null
  /** The HRMS payment method's name. */
  method: string | null
  /** The SIS payment method NAME it is sent as (the map); null on refunds. */
  sisPayment: string | null
  /** Whish only. */
  whishTransactionNo: string | null
  paidUtc: string
  state: BookingSisPaymentState
  /** SIS's receipt number of a payment sent by itself (/pay). */
  sisPaymentNumber: string | null
  message: string | null
}

export interface BookingSisView {
  bookingId: number
  bookingRef: string | null
  bookingStatus: string
  /** Settings > SIS link > Bookings: "Send bookings to SIS". */
  featureOn: boolean
  linkOn: boolean
  /** Bookings CREATED on or after this day (yyyy-MM-dd) are sent; null = never switched on. */
  fromDate: string | null
  state: BookingSisState
  /** The sentence for the state (server English; SIS's own words for refused). */
  message: string
  /** A person must act: a refused invoice, a refused or lost payment, a refused cancel. */
  attention: boolean
  invoiceNumber: string | null
  sisInvoiceId: number | null
  postedUtc: string | null
  lastTriedUtc: string | null
  attempts: number
  retryAfterUtc: string | null
  /** An earlier import's answer was lost: SIS may have it (sending again is safe: SIS says skip). */
  maybeInSis: boolean
  /** The day the invoice is (or would be) dated: the day it was confirmed, Beirut (yyyy-MM-dd). */
  date: string | null
  sisBranch: BookingSisBranch | null
  /** What stops the send on the HRMS side right now (exact sentences). */
  problems: string[]
  cancel: { state: BookingSisCancelState; message: string | null; doneUtc: string | null }
  payments: BookingSisPayment[]
  notes: string[]
  /** "Send again" makes sense now (the page adds the permission: SIS_LINK_ADMIN or BOOKING_MANAGE). */
  canSend: boolean
  /** "Check with SIS" makes sense now (the same permissions). */
  canCheck: boolean
  /** A payment's answer was lost: Send again must carry checkedInSis: true (asked first). */
  needsCheckedInSis: boolean
  /** The last 10 sends of this booking, newest first. */
  sends: SisSendRow[]
}

/** POST /api/bookings/{id}/sis/send: `ok` false = something is still not in SIS (the message says what). */
export interface BookingSisSendResult {
  ok: boolean
  message: string
  view: BookingSisView | null
}

/** The row of the bookings import as it was (or would be) sent; every cell as text. */
export interface BookingSisImportRow {
  rowNumber: number
  /** The booking's MC- reference: SIS's key for it. */
  bookingId: string
  date: string | null
  branch: string | null
  customerName: string | null
  customerPhone: string | null
  description: string | null
  amount: string | null
  currency: string | null
  /** The three are null when no payment goes with the invoice. */
  payment: string | null
  paidAmount: string | null
  paymentReference: string | null
}

export type BookingSisCheckVerdict = 'ok' | 'alreadyInSis' | 'refused' | 'notReady' | 'notAvailable' | 'lost' | 'failed'

/** POST /api/bookings/{id}/sis/check: SIS's dry run of the invoice row as it would be sent now (nothing is saved). */
export interface BookingSisCheckResult {
  verdict: BookingSisCheckVerdict
  message: string
  checkedAtUtc: string
  /** The send log row; null when nothing was sent (notReady, failed before sending). */
  sendId: number | null
  row: BookingSisImportRow | null
  sisAction: SisRowAction | null
  sisErrors: SisFieldError[]
  sisMessage: string | null
  /** The HRMS problems when the verdict is notReady. */
  problems: string[]
}

/** The booking's SIS state in short, on GET /api/bookings/{id} (null while script 133 is missing). */
export interface BookingSisBrief {
  state: BookingSisState
  message: string
  invoiceNumber: string | null
  attention: boolean
}

/* ---- script 133: Settings > SIS link > Bookings --------------------------------------------------------- */

export interface BookingSisRoom {
  roomId: number
  code: string | null
  name: string | null
  isActive: boolean
  /** The room's own HRMS branch; null = "Bookings belong to". */
  branchId: number | null
  branchName: string | null
}

export interface BookingSisBranchOption {
  branchId: number
  name: string
  isActive: boolean
  /** null = not matched with SIS. */
  sisMatch: { sisBranchId: number; code: string | null; name: string | null; isHeadOffice: boolean } | null
}

export interface BookingSisMethod {
  paymentMethodId: number
  name: string
  isOnline: boolean
  isActive: boolean
  /** The SIS payment method NAME it is sent as. */
  sisName: string
  /** No saved row: the default (the same name; Card (MPGS) -> Card). */
  isDefault: boolean
}

export interface BookingSisCounts {
  posted: number
  waiting: number
  notReady: number
  refused: number
  notAvailable: number
  attention: number
}

/** GET /api/sis/bookings (SIS_LINK_ADMIN). */
export interface BookingSisSettings {
  /** "Send bookings to SIS" (off by default). */
  on: boolean
  /** The first day it was switched on (yyyy-MM-dd): bookings created from that day are sent. Kept when switched off and on. */
  fromDate: string | null
  changedUtc: string | null
  changedBy: string | null
  linkOn: boolean
  /** "Bookings belong to": the HRMS branch of a booking whose room has none. */
  defaultBranchId: number | null
  defaultBranchName: string | null
  rooms: BookingSisRoom[]
  branches: BookingSisBranchOption[]
  paymentMethods: BookingSisMethod[]
  counts: BookingSisCounts
  notes: string[]
}

/** PUT /api/sis/bookings: the whole card (rooms left out = no branch of their own; a blank SIS name = the default). */
export interface BookingSisSettingsPayload {
  on: boolean
  defaultBranchId: number | null
  rooms: { roomId: number; branchId: number | null }[]
  paymentMethods: { paymentMethodId: number; sisName: string | null }[]
}
