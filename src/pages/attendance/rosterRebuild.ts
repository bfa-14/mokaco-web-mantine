/**
 * REBUILD A PAST MONTH'S ROSTER FROM ATTENDANCE — the drawer's rules (docs/125_roster_rebuild_from_attendance.sql).
 *
 * The server decides what each day becomes; the page only lets a person pick the shift (or a rest day) of a day TO
 * CONFIRM — one punch, a night whose IN punch is missing, a day longer than any shift — and counts what will change
 * with those picks. A pick equal to the server's proposal is not sent: only the days a person really changed travel as
 * choices.
 *
 * No imports but types, no Date parsing of 'yyyy-MM-dd' as UTC: run by `npm test` with nothing but Node.
 */
import type {
  RosterRebuildBranch,
  RosterRebuildChoice,
  RosterRebuildDay,
  RosterRebuildEmployee,
  RosterRebuildShift,
} from '../../types/rosterRebuild'

/** The value of "Rest day" in a one-punch day's picker (a shift is its id as a string). */
export const REST = 'rest'

export type RebuildFilter = 'changed' | 'confirm' | 'all'

/** A person's picks for one-punch days, by {@link dayKey}. */
export type RebuildPicks = Readonly<Record<string, string>>

function pad(n: number): string {
  return `${n}`.padStart(2, '0')
}

/**
 * The months that can be rebuilt, newest first: those whose 1st is yesterday or earlier (Beirut's `today`,
 * 'yyyy-MM-dd'). On the 1st of a month the month before is the newest one.
 */
export function rebuildMonths(today: string, count = 36): string[] {
  const [y, m, d] = today.slice(0, 10).split('-').map(Number)
  let year = y
  let month = d > 1 ? m : m - 1
  const months: string[] = []
  while (months.length < count) {
    if (month < 1) {
      month = 12
      year -= 1
    }
    months.push(`${year}-${pad(month)}`)
    month -= 1
  }
  return months
}

/**
 * The first day a rebuild of `month` leaves as it is, 'yyyy-MM-dd': the day after `toDate` while the month is still
 * running (only the days up to yesterday are rebuilt, but the whole month is approved); null once it is over.
 */
export function notRebuiltFrom(month: string, toDate: string): string | null {
  const [y, m] = month.slice(0, 7).split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const [ty, tm, td] = toDate.slice(0, 10).split('-').map(Number)
  if (ty !== y || tm !== m || td >= lastDay) return null
  return `${y}-${pad(m)}-${pad(td + 1)}`
}

/**
 * The branches already approved whose roster the rebuild changes (with the picks): only those are "approved again".
 * A branch that is approved and does not change keeps its approval as it was.
 */
export function approvedAndChanging(
  branches: readonly RosterRebuildBranch[],
  days: readonly RosterRebuildDay[],
  picks: RebuildPicks,
): RosterRebuildBranch[] {
  return branches.filter(
    (b) => b.monthStatus === 'Approved' && days.some((d) => d.branchId === b.branchId && changesWith(d, picks)),
  )
}

/** The month the drawer opens on: the page's month when it can be rebuilt, else the newest that can. */
export function defaultRebuildMonth(period: string, today: string): string {
  const months = rebuildMonths(today)
  return months.includes(period) ? period : months[0]
}

export function dayKey(day: { employeeId: number; workDate: string }): string {
  return `${day.employeeId}|${day.workDate.slice(0, 10)}`
}

/** What a one-punch day is set to: the person's pick, else the server's proposal ('rest' or a shift id). */
export function pickOf(day: RosterRebuildDay, picks: RebuildPicks): string {
  const picked = picks[dayKey(day)]
  if (picked != null) return picked
  return day.newIsRestDay ? REST : String(day.newShiftId ?? '')
}

export interface RowState {
  exists: boolean
  isRestDay: boolean
  shiftId: number | null
}

/** The day as it stands now. */
export function currentOf(day: RosterRebuildDay): RowState {
  return { exists: day.curExists, isRestDay: day.curIsRestDay === true, shiftId: day.curIsRestDay ? null : day.curShiftId }
}

/** The day as it will be saved, with the picks. */
export function plannedOf(day: RosterRebuildDay, picks: RebuildPicks): RowState {
  if (day.needsConfirm) {
    const pick = pickOf(day, picks)
    return pick === REST
      ? { exists: true, isRestDay: true, shiftId: null }
      : { exists: true, isRestDay: false, shiftId: Number(pick) }
  }
  if (!day.newExists) return { exists: false, isRestDay: false, shiftId: null }
  return { exists: true, isRestDay: day.newIsRestDay === true, shiftId: day.newIsRestDay ? null : day.newShiftId }
}

function sameRow(a: RowState, b: RowState): boolean {
  if (a.exists !== b.exists) return false
  if (!a.exists) return true
  return a.isRestDay === b.isRestDay && (a.isRestDay || a.shiftId === b.shiftId)
}

/** Whether the day changes once saved, with the picks. */
export function changesWith(day: RosterRebuildDay, picks: RebuildPicks): boolean {
  if (!day.needsConfirm) return day.changed
  return !sameRow(currentOf(day), plannedOf(day, picks))
}

/** The days a filter shows: the days that change, the one-punch days to confirm, or every day. */
export function visibleDays(
  days: readonly RosterRebuildDay[],
  filter: RebuildFilter,
  picks: RebuildPicks,
): RosterRebuildDay[] {
  if (filter === 'confirm') return days.filter((d) => d.needsConfirm)
  if (filter === 'changed') return days.filter((d) => changesWith(d, picks) || d.needsConfirm)
  return [...days]
}

/** The choices to send: the one-punch days whose pick is not the server's proposal. */
export function choicesToSend(days: readonly RosterRebuildDay[], picks: RebuildPicks): RosterRebuildChoice[] {
  const choices: RosterRebuildChoice[] = []
  for (const day of days) {
    if (!day.needsConfirm) continue
    const picked = picks[dayKey(day)]
    if (picked == null) continue
    const proposal = day.newIsRestDay ? REST : String(day.newShiftId ?? '')
    if (picked === proposal) continue
    choices.push({
      employeeId: day.employeeId,
      workDate: day.workDate.slice(0, 10),
      shiftId: picked === REST ? null : Number(picked),
      isRestDay: picked === REST,
    })
  }
  return choices
}

export interface RebuildCounts {
  days: number
  changed: number
  toConfirm: number
  workingBefore: number
  restBefore: number
  workingAfter: number
  restAfter: number
  absencesCleared: number
}

/** The counts of some days (a whole month, or one person's), with the picks. */
export function countsOf(days: readonly RosterRebuildDay[], picks: RebuildPicks): RebuildCounts {
  const counts: RebuildCounts = {
    days: days.length, changed: 0, toConfirm: 0, workingBefore: 0, restBefore: 0, workingAfter: 0, restAfter: 0, absencesCleared: 0,
  }
  for (const day of days) {
    const now = currentOf(day)
    const planned = plannedOf(day, picks)
    const changes = !sameRow(now, planned)
    if (changes) counts.changed += 1
    if (day.needsConfirm) counts.toConfirm += 1
    if (now.exists) {
      if (now.isRestDay) counts.restBefore += 1
      else counts.workingBefore += 1
    }
    if (planned.exists) {
      if (planned.isRestDay) counts.restAfter += 1
      else counts.workingAfter += 1
    }
    if (changes && planned.isRestDay && day.recStatus === 'Absent') counts.absencesCleared += 1
  }
  return counts
}

/** One person's days, by employee and branch (a transfer splits a month into two lines). */
export function daysOf(days: readonly RosterRebuildDay[], employeeId: number, branchId: number): RosterRebuildDay[] {
  return days.filter((d) => d.employeeId === employeeId && d.branchId === branchId)
}

/** The source of a shift that is not one of the branch's: the picker offers those after the branch's. */
export const OTHER = 'Other'

/** The branch's shifts — what a day may be given — with why each is one of them (never the 'Other' ones). */
export function branchShifts(shifts: readonly RosterRebuildShift[], branchId: number): RosterRebuildShift[] {
  return shifts.filter((s) => s.branchId === branchId && s.source !== OTHER)
}

/**
 * Whether the page should name a branch's shifts and say where they came from: some of them are not its staffing
 * requirements (the roster being corrected, the records, the punches, or every active shift). A shift the branch works
 * that none of those knows is never given, so the person checks the list first.
 */
export function shiftListToCheck(shifts: readonly RosterRebuildShift[], branchId: number): boolean {
  return branchShifts(shifts, branchId).some((s) => s.source !== 'Staffing')
}

/**
 * The shifts a day to confirm of a branch may take: the branch's first, then every other active shift (any active
 * shift may be chosen — the person knows a shift the list may lack), plus the proposal when it is on neither.
 */
export function shiftChoices(
  shifts: readonly RosterRebuildShift[],
  branchId: number,
  proposalShiftId: number | null,
): RosterRebuildShift[] {
  const own = branchShifts(shifts, branchId)
  const others = shifts.filter((s) => s.branchId === branchId && s.source === OTHER)
  const list = [...own, ...others]
  if (proposalShiftId != null && !list.some((s) => s.shiftId === proposalShiftId)) {
    const other = shifts.find((s) => s.shiftId === proposalShiftId)
    if (other) list.push({ ...other, branchId, source: OTHER })
  }
  return list
}

/**
 * Somebody with no punch all month: every working day becomes a rest day. That usually means "not on the fingerprint
 * device" rather than "off all month", so the page says so.
 */
export function noPunchAllMonth(employee: Pick<RosterRebuildEmployee, 'days' | 'punchedDays'>): boolean {
  return employee.days > 0 && employee.punchedDays === 0
}

/**
 * Whether a person picked a rest day for a day to confirm that has punches. The punch stays: once the day is worked
 * out again it keeps a missing punch to decide, which only a rest day entered by hand on Daily attendance clears.
 */
export function restPickedWithPunch(day: RosterRebuildDay, picks: RebuildPicks): boolean {
  return day.needsConfirm && day.punchCount > 0 && pickOf(day, picks) === REST
}

/** Whether a punch (a timestamp) falls after the day it belongs to: a night's out, or a night whose IN is missing. */
export function punchOnLaterDay(workDate: string, punch: string | null | undefined): boolean {
  return !!punch && punch.slice(0, 10) > workDate.slice(0, 10)
}

/** Daily attendance on one day for one person: where a day to check is looked at. */
export function dailyAttendanceLink(workDate: string, employeeId: number): string {
  const day = workDate.slice(0, 10)
  return `/attendance/daily?from=${day}&to=${day}&view=days&employeeId=${employeeId}`
}

/**
 * Whether a person picked, for a one-punch day, a shift that runs past midnight other than the server's proposal. The
 * preview counted the next morning's punches against the proposal; once a night is saved, a punch early the next
 * morning counts with that night (attendance.fn_AttributedWorkDate), so the page says so under the picker and the
 * result may then name those two days as "to check".
 */
export function nightPicked(day: RosterRebuildDay, picks: RebuildPicks, shifts: readonly RosterRebuildShift[]): boolean {
  if (!day.needsConfirm) return false
  const pick = pickOf(day, picks)
  const proposal = day.newIsRestDay ? REST : String(day.newShiftId ?? '')
  if (pick === REST || pick === proposal) return false
  return shiftChoices(shifts, day.branchId, day.newShiftId).some((s) => String(s.shiftId) === pick && s.crossesMidnight)
}

/**
 * Whether a person gave a night whose IN punch is missing (NightNoIn) a shift that does not run past midnight: its one
 * punch is the next morning's, so once saved it counts with the next day - and this day keeps no punch.
 */
export function dayPickedForNight(day: RosterRebuildDay, picks: RebuildPicks, shifts: readonly RosterRebuildShift[]): boolean {
  if (!day.needsConfirm || day.reason !== 'NightNoIn') return false
  const pick = pickOf(day, picks)
  if (pick === REST) return false
  return shiftChoices(shifts, day.branchId, day.newShiftId).some((s) => String(s.shiftId) === pick && !s.crossesMidnight)
}

/** The people with no punch all month: named above the list whatever its filter ("To check" never lists them). */
export function noPunchPeople<T extends Pick<RosterRebuildEmployee, 'days' | 'punchedDays'>>(employees: readonly T[]): T[] {
  return employees.filter(noPunchAllMonth)
}

/**
 * Whether the result's days to check may simply follow the shifts of days to confirm: one was chosen in this commit, or
 * a listed day is next to a day to confirm (a choice kept from an earlier rebuild counts too - it is reused, not sent).
 */
export function choicesMayExplain(result: {
  daysChosen: number
  daysToCheckList?: readonly { nextToConfirmed?: boolean }[] | null
}): boolean {
  return result.daysChosen > 0 || (result.daysToCheckList ?? []).some((d) => !!d.nextToConfirmed)
}

/** The translation key for a refused commit, when the page has its own words for it (409: the plan moved). */
export function commitErrorKey(status: number | null | undefined): string | null {
  return status === 409 ? 'attendance.rosterRebuild.conflict' : null
}

/** The branches whose month still has a roster request waiting: the rebuild is refused until it is withdrawn. */
export function blockingRequests(branches: readonly RosterRebuildBranch[]): RosterRebuildBranch[] {
  return branches.filter((b) => b.openRequestId != null)
}

/** 'HH:mm' of a 'HH:mm:ss' time or a timestamp. */
export function clock(value: string | null | undefined): string {
  if (!value) return ''
  const time = value.includes('T') ? value.split('T')[1] : value
  return time.slice(0, 5)
}
