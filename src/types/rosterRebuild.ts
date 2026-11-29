/**
 * Rebuild a past month's roster from attendance — api/roster/rebuild (docs/125_roster_rebuild_from_attendance.sql).
 * Mirrors MokaCo.HRMS.Model/Attendance/RosterRebuild.cs (camelCase). Dates are 'yyyy-MM-dd…' strings; punches are
 * the terminal's wall clock.
 */

/** POST /api/roster/rebuild/preview. `month` is 'yyyy-MM'; no branch = every branch the caller sees. */
export interface RosterRebuildPreviewRequest {
  month: string
  branchId?: number | null
}

/** A day to confirm the person changed: any active shift, or a rest day (shiftId null). */
export interface RosterRebuildChoice {
  employeeId: number
  workDate: string
  shiftId: number | null
  isRestDay: boolean
}

/** POST /api/roster/rebuild/commit. */
export interface RosterRebuildCommitRequest {
  month: string
  branchId?: number | null
  /** The preview's fingerprint: the commit is refused (409) when the plan moved since. */
  planHash: string
  choices: RosterRebuildChoice[]
  /** "Excuse all late arrivals and early departures of this month". Missing punches are never excused. */
  excuseLateEarly: boolean
}

export interface RosterRebuildSummary {
  monthDate: string
  fromDate: string
  toDate: string
  employees: number
  days: number
  changedDays: number
  toConfirm: number
  leftAloneDays: number
  planHash: string
  /** A payroll run of the month that is not cancelled: it has to be generated again after the rebuild. */
  payrollRunStatus: string | null
}

export interface RosterRebuildBranch {
  branchId: number
  branchName: string
  /** Draft · PendingApproval · Approved · Rejected. */
  monthStatus: string
  /** A roster request still waiting on the month: the rebuild is refused until it is withdrawn. */
  openRequestId: number | null
  employees: number
  changedDays: number
  toConfirm: number
}

export interface RosterRebuildEmployee {
  employeeId: number
  fullName: string
  branchId: number
  days: number
  workingBefore: number
  restBefore: number
  workingAfter: number
  restAfter: number
  changedDays: number
  toConfirm: number
  /** Days counted absent now that become rest days. */
  absencesCleared: number
  restDaysWorked: number
  daysAdded: number
  /** Days with at least one punch; 0 = no punch all month (not on the fingerprint device?). */
  punchedDays: number
}

/**
 * Why a day is what it becomes. Left alone: Paid, Manual, Pinned, Dismissed, Decided, Holiday, NoShift. Leave,
 * HalfDayLeave. Two punches or more: Worked, OtherShift, WorkedRestDay, WorkedNoRow, WorkedHoliday. To confirm:
 * OnePunch, NightNoIn (one punch early the next morning: a night whose IN punch is missing), PrevNightOut (the 1st's one
 * punch early in the morning, of a night worker: the out of the night of the month before's last day, which this month
 * cannot change; a rest day is proposed), PrevNightOutWorked (the 1st worked too: its first punch is that out, set aside
 * in `prevNightOutPunch`, and the day read from its other punches), LongDay (punches longer than any of the branch's shifts
 * by more than 4 hours).
 * No punch: NoPunches, Rest.
 */
export type RosterRebuildReason =
  | 'Paid' | 'Manual' | 'Pinned' | 'Dismissed' | 'Decided' | 'Holiday' | 'NoShift'
  | 'Leave' | 'HalfDayLeave'
  | 'Worked' | 'OtherShift' | 'WorkedRestDay' | 'WorkedNoRow' | 'WorkedHoliday'
  | 'OnePunch' | 'NightNoIn' | 'PrevNightOut' | 'PrevNightOutWorked' | 'LongDay' | 'NoPunches' | 'Rest'

export interface RosterRebuildDay {
  employeeId: number
  branchId: number
  workDate: string
  curExists: boolean
  curShiftId: number | null
  curIsRestDay: boolean | null
  /** The attendance record's status now, null without a record. */
  recStatus: string | null
  punchCount: number
  firstPunch: string | null
  lastPunch: string | null
  suggestedShiftId: number | null
  newExists: boolean
  newShiftId: number | null
  newIsRestDay: boolean | null
  reason: RosterRebuildReason | string
  changed: boolean
  needsConfirm: boolean
  leftAlone: boolean
  /**
   * The 1st only (PrevNightOutWorked): its first punch, early in the morning, set aside as the end of the month before's
   * last night - not in `punchCount`. Once saved it still counts with the 1st, which the result then names to check.
   */
  prevNightOutPunch?: string | null
}

/**
 * Per branch, every active shift with its hours on the 1st of the month. `source` says why it is one of the branch's
 * shifts — Staffing, Roster, Worked, Punches (the punches fit it and no listed shift) or Active (nothing listed) — or
 * 'Other' when it is not (the picker of a day to confirm offers those after the branch's).
 */
export interface RosterRebuildShift {
  branchId: number
  shiftId: number
  name: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  source: string
}

export interface RosterRebuildPreview {
  summary: RosterRebuildSummary
  branches: RosterRebuildBranch[]
  employees: RosterRebuildEmployee[]
  days: RosterRebuildDay[]
  shifts: RosterRebuildShift[]
}

/** A day whose punches the attendance places differently from the preview. */
export interface RosterRebuildDayToCheck {
  employeeId: number
  fullName: string
  branchId: number
  workDate: string
  /** The punches the preview gave the day, and the punches the attendance gives it now. */
  planPunches: number
  savedPunches: number
  /** The day or the day before or after it was a day to confirm: its shift can move a punch, so it may need nothing. */
  nextToConfirmed?: boolean
  /**
   * The 1st whose first punch the preview set aside as the end of the month before's last night: it still counts with
   * the 1st, so the day is entered by hand on Daily attendance with its own times.
   */
  prevNightOut?: boolean
}

export interface RosterRebuildResult {
  rebuildId: number
  monthDate: string
  daysChanged: number
  daysChosen: number
  branchesApproved: number
  branches: number
  excuseLateEarly: boolean
  /**
   * False: saved and approved, but the step after it (working the days out again, then excusing) did not complete; the
   * counts below are then 0. "Try again" calls `finish`; the nightly job also finishes it.
   */
  finished: boolean
  daysRederived: number
  anomaliesExcused: number
  lateEarlyLeft: number
  missingPunchesLeft: number
  /** Days whose punches the attendance places differently from the preview (0 expected; null = not checked). */
  daysToCheck: number | null
  /** Those days, named (empty when none, or when they could not be read: the count still says how many). */
  daysToCheckList?: RosterRebuildDayToCheck[]
  /** The days the run covered: the 1st to yesterday in a month still running. */
  fromDate: string
  toDate: string
}
