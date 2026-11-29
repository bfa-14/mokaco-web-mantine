/** hr.BRANCH — GET /api/branches. */
export interface Branch {
  branchId: number
  name: string
  isActive: boolean
}

/** hr.DEPARTMENT — GET /api/departments. */
export interface Department {
  departmentId: number
  name: string
  isActive: boolean
}

/** hr.[POSITION] — GET /api/positions. */
export interface Position {
  positionId: number
  title: string
  isActive: boolean
}

/** hr.COMPONENT_TYPE — GET /api/component-types. */
export interface ComponentType {
  componentTypeId: number
  name: string
  /**
   * The Arabic name, when somebody has supplied one. NULLABLE AND OFTEN ABSENT — see
   * src/i18n/referenceName.ts; read it through referenceName() rather than directly, so an
   * untranslated row falls back to the English name instead of rendering blank.
   */
  nameAr?: string | null
  category: string // Earning / Deduction
  sign: number // +1 / -1
  /**
   * False once somebody has deactivated it (the "deactivate instead" path of a refused delete).
   * OPTIONAL because an older API build omits it; read through {@link isActiveRow}, which treats
   * an absent flag as active.
   */
  isActive?: boolean
  /**
   * The code payroll finds a type it WRITES by (BASIC, OVERTIME, NSSF_EMPLOYEE, …) — null for a type
   * people assign themselves. QA3 PAY-10: a system type cannot be renamed, re-categorised, deactivated
   * or deleted; the procedures refuse and the page does not offer it. Optional: an older API omits it.
   */
  systemCode?: string | null
  isSystem?: boolean
}

/**
 * Is this reference row still offered in pick-lists? Absent means active — the flag arrived with
 * the delete/deactivate change, and a list from an older build must not go blank.
 */
export function isActiveRow(row: { isActive?: boolean | null }): boolean {
  return row.isActive !== false
}

/** hr.LEAVE_TYPE — GET /api/leave-types. */
export interface LeaveType {
  leaveTypeId: number
  name: string
  /**
   * The Arabic name, when somebody has supplied one. NULLABLE AND OFTEN ABSENT — see
   * src/i18n/referenceName.ts; read it through referenceName() rather than directly, so an
   * untranslated row falls back to the English name instead of rendering blank.
   */
  nameAr?: string | null
  isPaid: boolean
  carryOver: boolean
  /** False once deactivated. Optional for the same reason as on ComponentType — see isActiveRow. */
  isActive?: boolean

  /* ── policy. Every one of these is ENFORCED in the leave-request procedures; they are read here
     only so the form can say what a type needs BEFORE someone submits and is refused. Nothing in
     the client may treat them as the rule itself. ── */

  /** Approval is REFUSED until the request carries an attachment (usp_LeaveRequest_Decide). */
  requiresCertificate: boolean
  /** Months of service before this type may be USED. The balance accrues from hire regardless. */
  minServiceMonthsToUse: number
  /** Preferred notice. Advisory — short notice warns on the create response, never blocks. */
  noticePreferredDays: number
  /** A whole entitlement (maternity), not a per-request cap. Null when the type has none. */
  fixedEntitlementDays: number | null
  /** Granted at the approver's discretion rather than by entitlement. */
  isDiscretionary: boolean
}

/**
 * One (leave type, relation) entitlement — GET /api/leave-types/relation-entitlements.
 *
 * A type with NO rows here needs no relation, which is exactly the test usp_LeaveRequest_Create
 * makes. So the form asks THIS whether to show the relation dropdown, never a type name: Bereavement
 * is simply the only type with rows today, and a second one later needs a row, not a release.
 */
export interface LeaveRelationEntitlement {
  leaveTypeId: number
  leaveTypeName: string
  relation: string
  /** The most days this relation entitles. The procedure refuses a longer request. */
  days: number
}

/**
 * Annual-leave entitlement by tenure. "From minServiceYears of service, the entitlement is
 * annualDays a year": 0 → 15, 5 → 21.
 *
 * A TIER IS A FLOOR, not a band — the highest tier at or below the employee's tenure applies — so
 * tiers need no upper bound and inserting one in the middle cannot leave a gap.
 */
export interface LeaveAccrualTier {
  leaveTypeId: number
  minServiceYears: number
  annualDays: number
}

/** Sick pay by tenure: days at full pay and days at half, from minServiceYears. Same floor rule. */
export interface LeavePayTier {
  leaveTypeId: number
  minServiceYears: number
  fullPayDays: number
  halfPayDays: number
}

/**
 * The whole leave policy in one read (GET /api/leave-policy). One call rather than four because the
 * screen is meaningless in pieces: which grids a type shows depends on whether it HAS tiers or
 * relations, so a partial answer would render a page that then rearranges itself.
 */
export interface LeavePolicy {
  types: LeaveType[]
  accrualTiers: LeaveAccrualTier[]
  payTiers: LeavePayTier[]
  relations: LeaveRelationEntitlement[]
}

/**
 * Create or update a leave type. EVERY POLICY FIELD IS OPTIONAL, and omitting one on an update
 * KEEPS ITS STORED VALUE — that is what stops the older leave-types screen (which knows only the
 * first four fields) from clearing the certificate rule, the service gate and the notice period
 * whenever someone renames a type there.
 */
/**
 * One leave type's line in what POST /api/leave/year-open did.
 *
 * THE YEARLY OPENING IS THE ONLY GRANTING PATH — there is no monthly accrual. The figures are
 * independent: an employee can be granted this year AND have last year's remainder carried in, or
 * granted it and have last year's expire, by the type's own carry-over rule.
 */
/** What undoing the opening of the current year took back (POST /api/leave/year-undo, QA3 LEV-9). */
export interface LeaveYearUndoSummary {
  employeesUndone: number
  movementsRemoved: number
}

export interface LeaveYearOpenSummary {
  leaveTypeName: string
  /** Employees this run opened. Already-opened ones are skipped, so a second run reports 0. */
  employeesOpened: number
  daysGranted: number
  /**
   * How many of those got a PART year — hired partway through it. Above zero, headcount × annual
   * entitlement will not equal daysGranted, which is the only thing that explains the difference.
   */
  proratedEmployees: number
  /** Last year's unused days brought forward — types WITH carry over. */
  daysCarriedOver: number
  /** Last year's unused days written off — types WITHOUT carry over. */
  daysExpired: number
}

export interface LeaveTypeUpsertRequest {
  name: string
  isPaid: boolean
  carryOver: boolean
  requiresCertificate?: boolean | null
  minServiceMonthsToUse?: number | null
  noticePreferredDays?: number | null
  fixedEntitlementDays?: number | null
  /** Clears fixedEntitlementDays back to null — which omitting the field alone cannot express. */
  clearFixedEntitlement?: boolean
  isDiscretionary?: boolean | null
  /** Omitted keeps the stored value; the "Reactivate" / "Deactivate" actions use the PATCH instead. */
  isActive?: boolean
}

/** Grid row from GET /api/employees (resolved lookup names). */
export interface EmployeeListItem {
  employeeId: number
  fullName: string
  nationalId: string | null
  nssfNumber: string | null
  hireDate: string
  terminationDate: string | null
  /** A tier NUMBER — 1 is the head, bigger is more junior. Its word comes from the tier dictionary. */
  approvalTier: number
  branch: string
  department: string
  position: string
  /**
   * "No salary, attendance or roster" (script 124): the list shows a badge; the roster grid and the attendance pickers
   * leave the person out. False from an API whose database lacks the script.
   */
  isExempt?: boolean
}

/**
 * One row of GET /api/employees/login-status — an employee and how they sign in.
 *
 * `hasLogin` drives the three visible states: no login, linked+active, linked+disabled
 * (hasLogin true but userIsActive false). `warning` is non-null ONLY for the case that quietly
 * breaks approvals: a branch manager who cannot approve because they have no login or a disabled
 * one. It carries the exact text to show — never invent one.
 */
export interface EmployeeLoginStatus {
  employeeId: number
  fullName: string
  branchId: number
  branchName: string
  positionName: string | null
  userId: number | null
  username: string | null
  /** Null when there is no linked account (nothing to be active). */
  userIsActive: boolean | null
  hasLogin: boolean
  isBranchManager: boolean
  warning: string | null
}

/** Result of PUT /api/employees/{id}/user. `warning` is set when the linked account is disabled. */
export interface EmployeeLinkResult {
  employeeId: number
  fullName: string
  userId: number
  username: string
  userIsActive: boolean
  warning: string | null
}

/**
 * Result of DELETE /api/employees/{id}/user. Reports the cost of the unlink so the UI can confirm
 * it — `requestsLeftWaiting` is how many pending requests can no longer be signed by this person.
 */
export interface EmployeeUnlinkResult {
  employeeId: number
  wasBranchManager: boolean
  requestsLeftWaiting: number
  warning: string | null
}

/** A salary-component line inside the employee profile. */
export interface SalaryComponentLine {
  salaryComponentId: number
  componentName: string
  amount: number
  currencyCode: string
  effectiveFrom: string
  effectiveTo: string | null
}

/** Full employee profile — GET /api/employees/{id}. */
export interface EmployeeProfile {
  employeeId: number
  userId: number | null
  branchId: number
  departmentId: number
  positionId: number
  fullName: string
  nationalId: string | null
  nssfNumber: string | null
  hireDate: string
  terminationDate: string | null
  /**
   * How the person is reached. Both optional and stored NULL rather than empty.
   *
   * EMAIL IS ALSO AN ADDRESS THE SYSTEM WRITES TO — the closing-request notification goes here,
   * and somebody with none simply gets no mail rather than a queued one that cannot be delivered.
   * Phone is stored and displayed only; nothing sends to it yet.
   */
  email: string | null
  phoneNumber: string | null
  /**
   * 'en' or 'ar' — WHICH LANGUAGE THIS PERSON IS WRITTEN TO IN, not the one they browse in.
   *
   * A property of the EMPLOYEE, not of the session: the closing notification is composed by a
   * background worker at a moment when nobody is signed in, so there is no UI language to borrow.
   * It is copied onto the outbox row when the message is queued and frozen there.
   */
  preferredLanguage: string
  /** A tier NUMBER (1 = head) — set via its own PUT, not the update body. Named by the dictionary. */
  approvalTier: number
  /** Who this person reports to — set via its own PUT. Null for the top of a reporting line. */
  reportsToEmployeeId: number | null
  /** "No salary, attendance or roster" (script 124) — set via its own PUT (EMP_EXEMPT_SET), never the edit form. */
  isExempt?: boolean
  isDeleted: boolean
  createdAt: string
  createdBy: number | null
  modifiedAt: string | null
  modifiedBy: number | null
  /** The manager's name (resolved from reportsToEmployeeId), so the form shows it before the list loads. */
  reportsToName: string | null
  branchName: string
  departmentName: string
  positionTitle: string
  salaryComponents: SalaryComponentLine[]
}

/** POST /api/employees. */
export interface EmployeeCreateRequest {
  userId: number | null
  branchId: number
  departmentId: number
  positionId: number
  fullName: string
  nationalId: string | null
  nssfNumber: string | null
  hireDate: string
  /** Optional. Send null, never "" — the procedure NULLIFs a blank anyway, but null is the honest wire value. */
  email: string | null
  phoneNumber: string | null
  /** 'en' or 'ar'. The procedure defaults it to 'en' and folds anything unrecognised down to it. */
  preferredLanguage: string
  /**
   * The seniority tier (1 = the head). The form always sends one — the lowest tier unless another
   * was chosen; null would let the API pick the lowest tier itself (QA3 LEAD-1), never tier 1.
   */
  approvalTier: number | null
}

/** One person of GET /api/employees/{id}/swap-counterparts (QA3 WEB-2). */
export interface SwapCounterpart {
  employeeId: number
  fullName: string
  position: string
  branch: string
  /** Set for a colleague who is leaving later; one who has already left is not listed. */
  terminationDate: string | null
  isRequester: boolean
}

/**
 * GET /api/employees/{id}/swap-counterparts — who the requester can swap a rostered day with: the
 * ACTIVE colleagues of their branch in the same position (the database decides), and the requester
 * themself for the form's wording. Answered for the employee themself, somebody who sees them, or
 * somebody who raises requests for others; anyone else gets the refusal's sentence.
 */
export interface SwapCounterparts {
  requester: SwapCounterpart | null
  counterparts: SwapCounterpart[]
}

/** PUT /api/employees/{id}. */
export interface EmployeeUpdateRequest {
  branchId: number
  departmentId: number
  positionId: number
  fullName: string
  nationalId: string | null
  nssfNumber: string | null
  hireDate: string
  terminationDate: string | null
  /** Optional. Sending null CLEARS what was there — emptying the box is a real edit. */
  email: string | null
  phoneNumber: string | null
  /** 'en' or 'ar'. Never null: the column is NOT NULL and every employee has one. */
  preferredLanguage: string
  /**
   * D7: only read when branchId CHANGES — the day the transfer takes effect (yyyy-MM-dd; omitted = today in Beirut).
   * Days before it stay under the old branch; a date ahead is recorded now and applied on that day.
   */
  branchEffectiveFrom?: string | null
}

/** One row of GET /api/employees/{id}/branch-history: the branch the employee belonged to from a date on. */
export interface EmployeeBranchHistoryRow {
  employeeBranchHistoryId: number
  employeeId: number
  branchId: number
  branchName: string
  effectiveFrom: string
  /** The day before the next transfer; null for the last row (the branch they are in, or will be in). */
  effectiveTo: string | null
  note: string | null
  createdAt: string
  createdBy: number | null
  createdByName: string | null
}

/**
 * Anything an employee picker might be bound to. Deliberately loose: the pickers are fed by several
 * shapes — the employee list (position/branch), the self-service employee (positionName/branchName),
 * and the "Reports to" list, which prepends a synthetic entry carrying only a name.
 */
export interface EmployeeLabelSource {
  fullName: string
  position?: string | null
  positionName?: string | null
  branch?: string | null
  branchName?: string | null
}

/**
 * ONE WORDING for an employee, in every dropdown: "Fadi Ghanem — Cashier · Hamra".
 *
 * A MODULE-LEVEL CONST, not an inline arrow at each call site. DevExtreme compares props by
 * reference, so a fresh function every render is a changed displayExpr, which rebuilds the item
 * templates — the same identity trap that produced the Maximum-update-depth crash on the tip form.
 * Declared once, it is the same function forever.
 *
 * DEGRADES, NEVER THROWS. It prints as much as the shape it is handed actually carries: name +
 * position + branch, name + branch, or just the name. It is also called with null while a SelectBox
 * has no selection, which is why the guard comes first.
 */
export const employeeLabel = (e: EmployeeLabelSource | null | undefined): string => {
  if (!e?.fullName) return ''
  const position = e.position ?? e.positionName ?? null
  const branch = e.branch ?? e.branchName ?? null
  const detail = [position, branch].filter((v): v is string => Boolean(v)).join(' · ')
  return detail ? `${e.fullName} — ${detail}` : e.fullName
}

/**
 * What an employee picker searches. Typing "cashier" filters by role, not only by name — which is
 * how someone looks for a person whose name they cannot spell.
 *
 * Module-level for the same reason as employeeLabel: an inline array literal is a new identity on
 * every render. A row missing `position` simply does not match that term; nothing errors.
 */
export const EMPLOYEE_SEARCH_EXPR: string[] = ['fullName', 'position']

/**
 * One row of hr.APPROVAL_TIER — the seniority dictionary.
 *
 * THE NAMES ARE DATA NOW, not a constant in this file. They were a hard-coded three-item map here
 * (Staff / Management / Executive) until the tiers became a table somebody can edit; a company that
 * calls tier 2 "Supervisors" had no way to say so, and a fourth tier could not exist at all.
 *
 * Read through {@link ../hr/useApprovalTiers}, never fetched per component — every employee row and
 * every org-chart node prints one of these.
 */
export interface ApprovalTier {
  tierNo: number
  name: string
  /** The Arabic name. null falls back to {@link name} rather than to the number. */
  nameAr: string | null

  /* THE BASIC-SALARY BAND FOR THIS TIER. Policy: a DB trigger refuses a BASIC component outside
     it. Surfaced so the salary form can SAY the rule before the save is refused by it. */

  /** The floor. null = no lower bound. */
  minBasicSalary?: number | null
  /** The ceiling. null = no upper bound. */
  maxBasicSalary?: number | null
  /** Which currency the two figures are in. null when the tier has no band at all. */
  salaryCurrency?: string | null
}

/** POST /api/hr/approval-tiers. */
export interface ApprovalTierCreateRequest {
  tierNo: number
  name: string
  nameAr: string | null
}

/** PUT /api/hr/approval-tiers/{tierNo} — the number is identity and travels in the route. */
export interface ApprovalTierNameRequest {
  name: string
  nameAr: string | null
}

/**
 * PUT /api/hr/approval-tiers/{tierNo}/salary-range.
 *
 * Separate from the rename because it needs a different trust: renaming is EMP_EDIT, setting what
 * a rank may be paid is PAYROLL_RUN.
 *
 * EITHER BOUND MAY BE null, and null means "no bound" — not "leave alone". Both null clears the
 * band, which is how a tier goes back to unconstrained.
 */
export interface ApprovalTierSalaryRangeRequest {
  minBasicSalary: number | null
  maxBasicSalary: number | null
  salaryCurrency: string
}

/** What PUT /api/employees/{id}/reports-to returns — the new manager and any login warning. */
export interface EmployeeReportsTo {
  employeeId: number
  fullName: string
  reportsToEmployeeId: number | null
  reportsToName: string | null
  /** Set when the chosen manager has no login, so line-manager approvals above this person would skip. */
  warning: string | null
}

/** One rung of a person's chain of command (GET /api/employees/{id}/reporting-line), bottom-up: lvl 0 = self. */
export interface ReportingLineEntry {
  lvl: number
  employeeId: number
  fullName: string
  /** False when this person has no login — a line-manager step resolving to them would skip. */
  hasLogin: boolean
}

/** One node of the org tree (GET /api/employees/org-tree), pre-sorted depth-first. */
export interface OrgTreeNode {
  employeeId: number
  fullName: string
  reportsToEmployeeId: number | null
  branchName: string
  approvalTier: number
  depth: number
}

/**
 * One salary row on the SALARY ADMINISTRATION page — current or historical.
 *
 * `isCurrent` is the divide: exactly one open row per component, everything else is closed history
 * that must never be edited. A change does not rewrite a row — it closes the standing one the day
 * before and opens a new one — so a month already paid keeps saying what it paid.
 */
export interface EmployeeSalaryComponent {
  salaryComponentId: number
  componentTypeId: number
  componentName: string
  /** Earning / Deduction / EmployerCost. */
  category: string
  /** +1 or -1. The amount is always positive; the sign says which way it moves. */
  sign: number
  amount: number
  currencyCode: string
  effectiveFrom: string
  /** Null while standing. Set means closed — read-only from then on. */
  effectiveTo: string | null
  isCurrent: boolean
}

/**
 * PUT /api/employees/{id}/salary-components.
 *
 * The refusal to expect is the locked-through one, and it names the earliest date that would work —
 * show it verbatim, it teaches the whole model in one sentence.
 */
export interface SalaryComponentSetRequest {
  componentTypeId: number
  /** Above zero. To remove a component, END it instead. */
  amount: number
  currencyCode: string
  /** ISO date. */
  effectiveFrom: string
}

/** POST /api/salary-components/{id}/end — close a standing row. */
export interface SalaryComponentEndRequest {
  /** ISO date. Must be after the last locked month. */
  effectiveTo: string
}

/* The raw create / update request shapes are gone with their routes (QA3 PAY-6): a salary is SET from a
   date (SalaryComponentSetRequest) or ENDED on one (SalaryComponentEndRequest). */

/** Row from GET /api/documents/by-employee/{id}. */
export interface Document {
  documentId: number
  employeeId: number
  fileName: string
  storagePath: string
  contentType: string
  sizeBytes: number
  uploadedUtc: string
}

export interface DocumentCreateRequest {
  employeeId: number
  fileName: string
  storagePath: string
  contentType: string
  sizeBytes: number
}

/** Row from GET /api/leave-ledger/by-employee/{id}. */
export interface LeaveLedgerEntry {
  leaveLedgerId: number
  employeeId: number
  leaveTypeId: number
  periodYearMonth: string
  movementType: string
  leaveRequestId: number | null
  days: number
  effectiveDate: string
  note: string | null
  createdAt: string
  /** What wrote a non-manual row: 'LeaveYear' (the year opening), 'ExitPermission'. Null for a manual movement. */
  sourceType?: string | null
  /** QA3 (LEV-9): only a manual adjustment may be deleted -- see leaveLedgerRows.ts. */
  canDelete?: boolean
}

/**
 * Row from GET /api/leave-ledger/balance/{id}.
 *
 * THE COLUMNS ADD UP: remaining = accrued + carriedOver − used + adjusted. Every part is shown on
 * the profile's balance grid, because a remaining figure nobody can reconstruct is one nobody can
 * check — and the adjustments are exactly the movements somebody may later have to explain.
 */
/**
 * One leave type's balance for ONE LEAVE YEAR — a row of GET /api/employees/{id}/leave-balance
 * (no leaveTypeId). Remaining = entitlement + carriedOver − used + adjusted.
 */
export interface LeaveTypeYearBalance {
  leaveTypeId: number
  leaveType: string
  isPaid: boolean
  /** What opening the year granted (plus any later accrual). */
  entitlement: number
  carriedOver: number
  used: number
  adjusted: number
  remaining: number
  year: number
}

/**
 * GET /api/employees/{id}/leave-balance WITHOUT a leaveTypeId: every type for one leave year.
 *
 * `yearOpened` false — and `balances` EMPTY — means hr.usp_LeaveYear_Open has not been run for
 * this employee and year: there is no entitlement to measure against yet, which is not a balance
 * of zero. The tab says so and links to the Leave policy page, where the year is opened.
 */
export interface LeaveYearBalance {
  employeeId: number
  year: number
  yearOpened: boolean
  balances: LeaveTypeYearBalance[]
}

export interface LeaveBalance {
  employeeId: number
  leaveTypeId: number
  periodYearMonth: string
  accrued: number
  carriedOver: number
  used: number
  /**
   * The Adjustment movements — everything that moved this balance by hand rather than by rule: an
   * HR correction, a discretionary grant waived at approval, the year-close settlement.
   *
   * SIGNED, and both signs are ordinary: positive gave days back, negative took them away.
   */
  adjusted: number
  remaining: number
}

export interface LeaveLedgerPostRequest {
  employeeId: number
  leaveTypeId: number
  movementType: string
  days: number
  effectiveDate: string
  leaveRequestId: number | null
  note: string | null
}

/**
 * What PUT /api/employees/{id}/exempt did (script 124). changed = false: the employee already had that value. Turning
 * the setting on removes what is not paid yet; the counts say how much.
 */
export interface EmployeeExemptResult {
  employeeId: number
  isExempt: boolean
  changed: boolean
  rosterDaysRemoved: number
  attendanceDaysRemoved: number
  /** Unpaid attendance days kept because a correction request points at them (they are hidden like the rest). */
  attendanceDaysKept: number
  payslipsRemoved: number
  /** Payroll runs not approved yet that lost the person's payslip: they must be regenerated before approval. */
  runsOutOfDate: number
  punchesSetAside: number
}

/** One change of "No salary, attendance or roster" — GET /api/employees/{id}/exempt-history, newest first. */
export interface EmployeeExemptChange {
  exemptLogId: number
  employeeId: number
  /** The value set: true = turned on. */
  isExempt: boolean
  changedAtUtc: string
  changedByUserId: number | null
  /** Null when the change was made outside the app. */
  changedByName: string | null
  note: string | null
  rosterDaysRemoved: number
  attendanceDaysRemoved: number
  attendanceDaysKept: number
  payslipsRemoved: number
}
