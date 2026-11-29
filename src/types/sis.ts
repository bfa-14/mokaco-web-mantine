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
}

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
}

export interface SisPostResult {
  status: 'Posted' | 'Failed' | 'Skipped'
  message: string
  expenseNumbers: string | null
  run: SisRunView | null
}
