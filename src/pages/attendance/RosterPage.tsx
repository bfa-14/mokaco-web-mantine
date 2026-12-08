import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ActionIcon,
  Button,
  Checkbox,
  Loader,
  MultiSelect,
  SegmentedControl,
  Select,
  Tooltip,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { RosterDayList } from './RosterDayList'
import type { RosterDayCell } from './RosterDayList'
import { companyToday } from './dayProgress'
import { Modal } from '../../components/dialogs'
import { DatePickerInput } from '@mantine/dates'
import { DateRangeField } from '../../components/DateRangeField'
import { t } from '../../i18n/t'
import { Trans } from 'react-i18next'
import { notifications } from '@mantine/notifications'
import {
  IconCalendar,
  IconCalendarCheck,
  IconCalendarEvent,
  IconCalendarRepeat,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconLock,
  IconPinFilled,
  IconPlus,
  IconRefresh,
  IconRefreshDot,
  IconSettings,
} from '@tabler/icons-react'
import { rosterService, shiftsService } from '../../services/attendanceService'
import { autoRosterService } from '../../services/autoRosterService'
import { holidaysService } from '../../services/coreService'
import { branchesService, employeesService } from '../../services/hrService'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { useLive } from '../../live/useLive'
import { useLiveEnabled } from '../../live/useLiveSettings'
import { PageHelp } from '../../components/PageHelp'
import { PERMISSIONS } from '../../types/attendance'
import type {
  AutoRosterIssue,
  AutoRosterRequest,
  AutoRosterSetup,
  RosterCellInfo,
  RosterGap,
  Shift,
  ShiftAssignment,
  ShiftPatternUpsertRequest,
} from '../../types/attendance'
import type { Holiday } from '../../types/core'
import type { Branch, EmployeeListItem } from '../../types/hr'
import {
  currentPeriod,
  daysInPeriod,
  formatDayLabel,
  isWeekend,
  periodLabel,
  periodRange,
  previousPeriod,
  toDateString,
  weekdayInitial,
} from './attendanceFormat'
import { useApprovedLeaveDays } from './useApprovedLeaveDays'
import { gapsOfBranch, oneBranchOf, rederiveBlocked } from './rosterBranch'
import { rosterFocusOf } from './rosterLink'
import { RosterApprovalBanner } from './RosterApprovalBanner'
import type { RosterEditState } from './RosterApprovalBanner'
import { chevronBack, chevronForward } from '../../i18n/physical'
import { referenceName } from '../../i18n/referenceName'
import { AutoRosterDrawer } from './AutoRosterDrawer'
import { RosterRebuildDrawer } from './RosterRebuildDrawer'
import { AutoRosterPreviewCard } from './AutoRosterPreviewCard'
import { useRosterDraft } from './useRosterDraft'
import type { DraftCell } from './useRosterDraft'
import { daysMovedUnderDraft } from './rosterDraftCells'
import {
  employeeCounts,
  isMonday,
  onDutyByDay,
  onDutyUnderDraft,
  onShiftUnderDraft,
  rosterWindow,
  staffingForDay,
  stripText,
  weekStartsBetween,
  weekStrip,
} from './rosterCounters'
import type { CounterCell, EmployeeCounts, ShiftMove, StripWeek } from './rosterCounters'
import { setupAfterStaffingSave, shiftInText } from './shiftCover'
/* Script 124: somebody set to "No salary, attendance or roster" has no roster - never a row of the grid. */
import { peopleIn } from '../../hr/listPeople'
import { useSettings } from '../../settings/useSettings'

/**
 * The roster matrix. Employees down the side, days across the top, one month at a time.
 *
 * This is deliberately a hand-rolled <table> and not a DataGrid: the whole point of the
 * screen is dragging across a run of cells to set a week at a time, and a DataGrid cannot
 * do a rectangular drag-selection across its cells.
 */

/**
 * A stable colour per shift, so "the green one" means the same thing on every row and in
 * the legend. Assigned by the shift's position in the list, not by its id, so the palette
 * stays contiguous even after shifts are deleted.
 */
const SHIFT_COLORS = [
  '#7d8f69',
  '#5b7c99',
  '#4a4a52',
  '#b07d4a',
  '#8a6f9e',
  '#6f8a86',
]

/**
 * Monday first, because the weekday mask the API expects ('1111100' = Mon–Fri) is Monday first.
 * Keys of attendance.rosterPage.weekdayShort; the full names are common.weekday.1–7 (Monday = 1).
 */
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** Mon–Fri on, weekend off: the shape most coffee-shop rosters actually start from. */
const DEFAULT_WEEKDAYS = [true, true, true, true, true, false, false]

/** The month after a 'yyyy-MM' period — the other half of the previous/next pair. */
function nextPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number)
  const date = new Date(year, month, 1)
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}`
}

/** A shift's start/end as 'HH:mm'. The API sends '08:00:00'; the seconds are noise here. */
function clockTime(value: string | null): string {
  return value ? value.slice(0, 5) : '—'
}

/**
 * The direction-aware "previous"/"next" chevrons. chevronBack() still speaks DevExtreme's icon
 * vocabulary ('chevronleft'/'chevronright') so it keeps working for both directions; here it is
 * mapped onto the Tabler glyphs.
 */
function BackChevron() {
  return chevronBack() === 'chevronleft' ? (
    <IconChevronLeft size={16} />
  ) : (
    <IconChevronRight size={16} />
  )
}

function ForwardChevron() {
  return chevronForward() === 'chevronleft' ? (
    <IconChevronLeft size={16} />
  ) : (
    <IconChevronRight size={16} />
  )
}

/**
 * One employee-day: the key of both the assignment lookup and the drag selection.
 *
 * The date is TRUNCATED TO 'yyyy-MM-dd' here, and that is the whole point of this function.
 * The two sides of the lookup arrive in different shapes: the API serialises WorkDate (a SQL
 * DATE) as a full .NET timestamp — "2026-06-02T00:00:00" — while the matrix's columns come from
 * daysInPeriod(), which yields "2026-06-02". Keying on the raw strings means every lookup misses,
 * every cell renders as an empty hole, and a roster that saved perfectly well looks like it never
 * saved at all. Normalising in ONE place is what stops the two shapes ever meeting.
 */
function cellKey(employeeId: number, workDate: string): string {
  return `${employeeId}|${workDate.slice(0, 10)}`
}

/** Always yields a plain 'yyyy-MM-dd' workDate, because cellKey only ever stores one. */
function parseCellKey(key: string): { employeeId: number; workDate: string } {
  const [employeeId, workDate] = key.split('|')
  return { employeeId: Number(employeeId), workDate }
}

/** The date number shown in the column header: '2026-06-03' → '3'. */
function dayNumber(date: string): string {
  return String(Number(date.slice(8, 10)))
}

interface SetDayFormState {
  shiftId: number | null
  isRestDay: boolean
  /** "Keep when regenerating". Only sent when the box was touched — see pinTouched. */
  isPinned: boolean
}

/**
 * A cell as the grid draws it, whichever side it comes from: the draft (a preview is open) or the
 * saved row. Normalised here so the drawing, the counters and the dialog read one shape.
 */
interface ShownCell {
  state: 'work' | 'rest' | 'none'
  shiftId: number | null
  /** The saved row, when the cell is not a draft cell — it carries the shift's name and times. */
  saved?: ShiftAssignment
  draft?: DraftCell
}

function shownFromSaved(saved: ShiftAssignment | undefined): ShownCell | undefined {
  if (!saved) return undefined
  return {
    state: saved.isRestDay ? 'rest' : saved.shiftId != null ? 'work' : 'none',
    shiftId: saved.isRestDay ? null : saved.shiftId,
    saved,
  }
}

function shownFromDraft(cell: DraftCell): ShownCell {
  const state = cell.state === 'work' || cell.state === 'rest' ? cell.state : 'none'
  return { state, shiftId: state === 'work' ? cell.shiftId : null, draft: cell }
}

/**
 * A reason code with its figures, in words: 'Rest: owed a weekend day off · owed 0.9'.
 *
 * A shift the reason names ('Moved to Evening so that shift is covered') is part of the sentence,
 * not a figure after it. A saved day carries no figures (only its code is stored), and its own
 * shift — `shift`, the day's — is the one the planner moved it to.
 */
function reasonText(code: string | null, args: string | null, shift = ''): string {
  if (!code) return ''
  let figures: Record<string, unknown> = {}
  if (args) {
    try {
      const parsed: unknown = JSON.parse(args)
      if (parsed != null && typeof parsed === 'object') figures = parsed as Record<string, unknown>
    } catch {
      /* not JSON: the code alone still says why */
    }
  }
  const named = typeof figures.shift === 'string' && figures.shift !== '' ? figures.shift : shift
  let text = t(`attendance.roster.auto.reason.${code}`, { defaultValue: code, shift: shiftInText(named) })
  const parts = Object.entries(figures)
    .filter(([key, value]) => value != null && key !== 'holiday' && key !== 'shift')
    .map(([key, value]) =>
      t(`attendance.roster.auto.reasonArgs.${key}`, {
        value: typeof value === 'number' ? Math.round(value * 100) / 100 : String(value),
        defaultValue: `${key} ${String(value)}`,
      }),
    )
  if (typeof figures.holiday === 'string') text = `${text} — ${figures.holiday}`
  if (parts.length > 0) text = `${text} · ${parts.join(' · ')}`
  return text
}

/** One week of the strip, in words, for its tooltip. */
function stripWeekTitle(week: StripWeek): string {
  const parts = [t('attendance.roster.auto.strip.week', { count: week.rests, date: formatDayLabel(week.weekStart) })]
  if (week.type != null) parts.push(t('attendance.roster.auto.strip.type', { type: week.type }))
  if (week.ok === false) {
    parts.push(
      week.quota != null
        ? t('attendance.roster.auto.strip.should', { quota: week.quota })
        : t('attendance.roster.auto.strip.broken'),
    )
  }
  if (week.ok === null) parts.push(t('attendance.roster.auto.strip.unjudged'))
  return parts.join(' · ')
}

/** The trailing summary column of one row: Work · Rest · Sat · Sun · the 6·5 strip. */
function SummaryCells({
  counts,
  strip,
  owed,
}: {
  counts: EmployeeCounts
  strip: StripWeek[]
  owed: { sat: number; sun: number } | null
}) {
  return (
    <div className="roster-sum-grid">
      <span title={t('attendance.roster.auto.sum.workTitle')}>{counts.workDays}</span>
      <span title={t('attendance.roster.auto.sum.restTitle')}>{counts.restDays}</span>
      <span
        title={
          owed
            ? t('attendance.roster.auto.sum.owed', { sat: owed.sat.toFixed(1), sun: owed.sun.toFixed(1) })
            : t('attendance.roster.auto.sum.satTitle')
        }
      >
        {counts.saturdaysOff}
      </span>
      <span
        title={
          owed
            ? t('attendance.roster.auto.sum.owed', { sat: owed.sat.toFixed(1), sun: owed.sun.toFixed(1) })
            : t('attendance.roster.auto.sum.sunTitle')
        }
      >
        {counts.sundaysOff}
      </span>
      <span className="roster-strip" aria-label={stripText(strip)}>
        {strip.map((week) => (
          <span
            key={week.weekStart}
            className={
              week.ok === false
                ? 'roster-strip-week roster-strip-week--bad'
                : week.ok === null
                  ? 'roster-strip-week roster-strip-week--na'
                  : 'roster-strip-week'
            }
            title={stripWeekTitle(week)}
          >
            {week.type ?? '–'}
          </span>
        ))}
      </span>
    </div>
  )
}

interface GenerateFormState {
  employeeIds: number[]
  fromDate: string
  toDate: string
  shiftId: number | null
  weekdays: boolean[]
  overwrite: boolean
}

interface PatternRow {
  dayOfWeek: number
  shiftId: number | null
  isRestDay: boolean
}

/**
 * The sentence that has to appear under every "Overwrite existing" tick box. Overwriting is
 * the one action on this page that can silently destroy work HR already did by hand.
 */
function OverwriteField({
  value,
  onChange,
  disabled,
}: {
  value: boolean
  onChange: (value: boolean) => void
  disabled: boolean
}) {
  return (
    <div className="form-field">
      <Checkbox
        label={t('attendance.rosterPage.overwrite.label')}
        checked={value}
        onChange={(e) => onChange(e.currentTarget.checked)}
        disabled={disabled}
      />
      <div className="hint">{t('attendance.rosterPage.overwrite.hint')}</div>
    </div>
  )
}

/** Scroll one cell of the grid into the middle of the view and flash it. */
function flashCell(target: HTMLElement) {
  target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  // Straight on the element: React leaves a class it did not set alone, and nothing re-renders for it.
  target.classList.add('roster-flash')
  window.setTimeout(() => target.classList.remove('roster-flash'), 1800)
}

export default function RosterPage() {
  const { hasPermission, user } = useAuth()
  // Script 134: whether people who have left, or the owner, are listed again (Settings > Preferences).
  const { listRules } = useSettings()
  // Rostering is an ATTENDANCE_MANAGE job. A viewer sees the month but no way to change it.
  const canManage = hasPermission(PERMISSIONS.manage)
  // Script 125: rebuild a past month's roster from attendance and approve it - the owner's action (Owner and Admin).
  const canRebuild = hasPermission(PERMISSIONS.rosterRebuild)

  /* ?period=yyyy-MM opens the page ON that month — the "Not on roster" list links here for the month the
     unrostered day is in. Read once: after that the picker owns the month.
     ?employeeId=&date= (and &branchId=, the branch of that day) also name ONE DAY OF ONE PERSON: the page opens
     on that branch and month, scrolls the cell into view and flashes it (rosterLink.ts), so nobody hunts for
     one small cell in a month-wide grid. */
  const [searchParams] = useSearchParams()
  const pendingFocus = useRef(rosterFocusOf(searchParams))
  const focusSince = useRef<number | null>(null)
  const [period, setPeriod] = useState(() => {
    const asked = searchParams.get('period')
    if (asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) return asked
    return rosterFocusOf(searchParams)?.date.slice(0, 7) ?? currentPeriod()
  })
  /* THE BRANCH FILTER. "All branches" by default. One branch = the roster rows of the people who belonged to it ON
     each work date (the API decides that, from the branch history), so a transferred employee's earlier days stay with
     the branch they were in. Remembered per user, in this browser: a branch manager opens the page on their branch. */
  const branchKey = `mokaco.roster.branch.${user?.username ?? ''}`
  const [branchFilter, setBranchFilter] = useState<number | null>(() => {
    // A link to one person's day carries the branch of that day: it wins over the remembered branch for this
    // visit (and is not written over it), or the person could be filtered off the grid the link points into.
    const asked = rosterFocusOf(searchParams)?.branchId
    if (asked != null) return asked
    try {
      return Number(localStorage.getItem(branchKey)) || null
    } catch {
      return null
    }
  })
  const [branches, setBranches] = useState<Branch[]>([])
  useEffect(() => {
    // Without EMP_VIEW the list is refused: no filter is offered, and the page works as before.
    branchesService
      .getAll()
      .then(setBranches)
      .catch(() => setBranches([]))
  }, [])
  function chooseBranch(next: number | null) {
    try {
      if (next == null) localStorage.removeItem(branchKey)
      else localStorage.setItem(branchKey, String(next))
    } catch {
      /* private window: the filter still works, it is just not remembered */
    }
    setLoading(true)
    clearSelection()
    setBranchFilter(next)
  }

  const [allEmployees, setEmployees] = useState<EmployeeListItem[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [assignments, setAssignments] = useState<ShiftAssignment[]>([])
  const [allGaps, setGaps] = useState<RosterGap[]>([])
  const [loading, setLoading] = useState(true)

  /** The auto-roster's draft, drawn over the grid while a preview is open. Nothing in it is saved until Save. */
  const draft = useRosterDraft()

  /* WHO IS ON THE GRID under a branch filter: the people in that branch today, plus anybody with a roster row the API
     attributed to it this month (someone transferred out since still shows on the days that were this branch's), plus
     anybody the open draft plans a day for (someone transferring IN later this month has no row here yet).
     Everything below — the grid, the gaps banner, the pickers in the dialogs — reads these filtered lists.
     `assignments` covers the whole Monday–Sunday window; only the month's rows decide who is shown. */
  const employees = useMemo(() => {
    const { from, to } = periodRange(period)
    const rostered = new Set(
      assignments
        .filter((a) => a.workDate.slice(0, 10) >= from && a.workDate.slice(0, 10) <= to)
        .map((a) => a.employeeId),
    )
    for (const cell of draft.cells.values()) {
      if (cell.workDate >= from && cell.workDate <= to) rostered.add(cell.employeeId)
    }
    /* Script 134: only the people employed on a day of the month, never somebody exempt (unless the settings show them
       again); anybody with a roster row or a planned day this month stays, so it can be seen and cleared. */
    const listed = peopleIn(allEmployees, listRules, from, to, { keep: rostered })
    if (branchFilter == null) return listed
    const branchName = branches.find((b) => b.branchId === branchFilter)?.name
    return listed.filter((e) => e.branch === branchName || rostered.has(e.employeeId))
  }, [allEmployees, assignments, branches, branchFilter, period, draft.cells, listRules])
  /* QA3 (ROS-8): the server answers for the branch on screen, by the branch of the DAY; each gap says its branch. */
  const gaps = useMemo(
    () => gapsOfBranch(allGaps, branchFilter, new Set(employees.map((e) => e.employeeId))),
    [allGaps, employees, branchFilter],
  )
  const [error, setError] = useState<string | null>(null)

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const selectedRef = useRef<Set<string>>(new Set())
  const draggingRef = useRef(false)
  const anchorRef = useRef<{ row: number; col: number } | null>(null)

  /* WHETHER THE MONTH MAY BE EDITED, as the approval banner reports it. Read-only while a request
     is open on the month: the server refuses every cell edit then, so the grid stops offering them
     rather than collecting the 409 per click. Starts editable — a banner that cannot answer (no
     branch chosen, older API) leaves the server's refusal as the rule, exactly as before. */
  const [editState, setEditState] = useState<RosterEditState>({
    readOnly: false,
    openRequestId: null,
    changedSinceApproval: false,
  })
  const editable = canManage && !editState.readOnly
  /** Bumped after every roster write, so the banner re-reads the month's status. */
  const [rosterVersion, setRosterVersion] = useState(0)

  const [setDayVisible, setSetDayVisible] = useState(false)
  /** The server's refusal of a set-day, kept IN the dialog the person is looking at. */
  const [setDayError, setSetDayError] = useState<string | null>(null)
  const [setDayForm, setSetDayForm] = useState<SetDayFormState>({
    shiftId: null,
    isRestDay: false,
    isPinned: false,
  })
  /* A pin is only sent when the box was touched: a multi-day selection starts unticked, and saving
     that untouched would silently unpin every pinned day in it. */
  const [pinTouched, setPinTouched] = useState(false)
  /** One selected cell's pin as it was when the dialog opened (null = none known). */
  const [pinInitial, setPinInitial] = useState<boolean | null>(null)
  const [generateVisible, setGenerateVisible] = useState(false)
  const [generateForm, setGenerateForm] = useState<GenerateFormState>({
    employeeIds: [],
    fromDate: periodRange(currentPeriod()).from,
    toDate: periodRange(currentPeriod()).to,
    shiftId: null,
    weekdays: DEFAULT_WEEKDAYS,
    overwrite: false,
  })
  const [copyVisible, setCopyVisible] = useState(false)
  const [copyOverwrite, setCopyOverwrite] = useState(false)
  const [applyVisible, setApplyVisible] = useState(false)
  const [applyOverwrite, setApplyOverwrite] = useState(false)
  const [rederiveVisible, setRederiveVisible] = useState(false)
  const [rebuildOpen, setRebuildOpen] = useState(false)
  const [patternsVisible, setPatternsVisible] = useState(false)
  const [patternEmployeeId, setPatternEmployeeId] = useState<number | null>(
    null,
  )
  const [patternRows, setPatternRows] = useState<PatternRow[]>([])
  const [patternsLoading, setPatternsLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const days = useMemo(() => daysInPeriod(period), [period])

  /* ON A PHONE the month grid shows five or six days at a time and needs pin-point taps; "By day" lists
     the people of one day as large rows instead. The grid stays one tap away. */
  const isCompact = useMediaQuery('(max-width: 560px)', false, { getInitialValueInEffect: false })
  const [phoneLayout, setPhoneLayout] = useState<'day' | 'grid'>('day')
  const companyDay = companyToday()
  const [listDay, setListDay] = useState<string | null>(null)
  // The day shown: the chosen one while it is in the month, else today when the month holds it, else the 1st.
  const shownListDay =
    listDay && days.includes(listDay) ? listDay : days.includes(companyDay) ? companyDay : (days[0] ?? companyDay)

  /**
   * Who is on approved leave this month: the approved leave requests, day by day, of the branch on
   * screen by the branch of the day (QA3 ROS-4 / LEV-5). The roster asks the QUESTION and lets one
   * file own the answer. See useApprovedLeaveDays.
   *
   * Read over the WINDOW (whole Monday–Sunday weeks around the month), not the month: the 6·5 strip
   * judges the first and last weeks too, and a leave day there is what excuses a short week.
   *
   * The generators themselves keep a leave day off the rest days (QA3, rule D5: a leave day is never
   * a rest day; an empty one gets a working shift, a day already planned inside a leave is kept), so
   * the page no longer rewrites anything after a generation.
   */
  const leaveRange = useMemo(() => periodRange(period), [period])
  const windowRange = useMemo(() => rosterWindow(leaveRange.from, leaveRange.to), [leaveRange])
  const leave = useApprovedLeaveDays(windowRange.from, windowRange.to, branchFilter)

  /* ── AUTO-ROSTER (docs/AUTO_ROSTER.md §5) ── */

  const [autoOpen, setAutoOpen] = useState(false)
  /**
   * The saved rows and pins the page held when the draft's preview was asked for. Measured against
   * the rows read since, they tell a roster that moved under the draft from a re-read that changed
   * nothing — see daysMovedUnderDraft.
   */
  const [draftBase, setDraftBase] = useState<{
    rows: Map<string, ShiftAssignment>
    pins: Map<string, RosterCellInfo> | null
  } | null>(null)

  /* THE BRANCH THE AUTO-ROSTER PLANS — and the one "Copy previous month", "Apply weekly patterns" and
     "Re-derive month" work on (QA3 ROS-3). Each is one branch-month, so "All branches" has none — unless
     there is only one active branch, when the filter is not even offered and "all" IS that branch. */
  const autoBranchId = oneBranchOf(branchFilter, branches)
  const autoBranchName = branches.find((b) => b.branchId === autoBranchId)?.name ?? ''

  /* The branch-month's auto-roster setup: the drawer opens on it, and outside a preview the footer
     measures the day against its minimums. An API without the endpoint simply has neither. */
  const [setup, setSetup] = useState<AutoRosterSetup | null>(null)
  const [setupError, setSetupError] = useState<string | null>(null)
  const [setupVersion, setSetupVersion] = useState(0)
  useEffect(() => {
    let cancelled = false
    setSetup(null)
    setSetupError(null)
    if (autoBranchId == null) return
    autoRosterService
      .setup(autoBranchId, period)
      .then((result) => {
        if (!cancelled) setSetup(result)
      })
      .catch((err) => {
        if (!cancelled) setSetupError(getErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [autoBranchId, period, setupVersion])

  /** Public holidays: shaded columns, and a day with no row on one is a day off rather than a hole. */
  const [holidays, setHolidays] = useState<Holiday[]>([])
  useEffect(() => {
    let cancelled = false
    holidaysService
      .getAll(Number(period.slice(0, 4)), autoBranchId)
      .then((list) => {
        if (!cancelled) setHolidays(list)
      })
      .catch(() => {
        // Without them the grid is the grid it always was; the auto-roster reads holidays server side.
        if (!cancelled) setHolidays([])
      })
    return () => {
      cancelled = true
    }
  }, [period, autoBranchId])
  /** Date → holiday. A branch's own holidays only show under that branch; "all branches" shows the company's. */
  const holidayByDate = useMemo(() => {
    const map = new Map<string, Holiday>()
    for (const h of holidays) {
      if (h.branchId != null && h.branchId !== autoBranchId) continue
      map.set(h.holidayDate.slice(0, 10), h)
    }
    return map
  }, [holidays, autoBranchId])

  /** Employee-day → what they were supposed to work. A missing key is a HOLE, not a rest day. */
  const lookup = useMemo(() => {
    const map = new Map<string, ShiftAssignment>()
    for (const assignment of assignments) {
      map.set(cellKey(assignment.employeeId, assignment.workDate), assignment)
    }
    return map
  }, [assignments])

  const shiftColor = useMemo(() => {
    const map = new Map<number, string>()
    shifts.forEach((shift, index) => {
      map.set(shift.shiftId, SHIFT_COLORS[index % SHIFT_COLORS.length])
    })
    return map
  }, [shifts])

  /**
   * The pre-flight names people, because "employee 10 is on leave" is not something anybody can act
   * on. Falls back to the id only if the employee list failed to load, which is still better than
   * hiding the day.
   */
  const employeeName = useCallback(
    (employeeId: number) =>
      employees.find((e) => e.employeeId === employeeId)?.fullName ??
      t('attendance.rosterPage.employeeFallback', { id: employeeId }),
    [employees],
  )

  const shiftById = useMemo(() => {
    const map = new Map<number, Shift>()
    for (const shift of shifts) map.set(shift.shiftId, shift)
    return map
  }, [shifts])

  /* PINS AND "SET BY THE AUTO-ROSTER" MARKERS of the saved days (ROSTER_CELL), for the branch the
     auto-roster plans. Re-read with every load. An API without the endpoint leaves the map empty,
     and the pin box stays hidden outside a preview. */
  const [cellInfo, setCellInfo] = useState<Map<string, RosterCellInfo> | null>(null)
  useEffect(() => {
    let cancelled = false
    if (autoBranchId == null) {
      setCellInfo(null)
      return
    }
    const { from, to } = periodRange(period)
    autoRosterService
      .cells(autoBranchId, from, to)
      .then((rows) => {
        if (!cancelled) setCellInfo(new Map(rows.map((r) => [cellKey(r.employeeId, r.workDate), r])))
      })
      .catch(() => {
        if (!cancelled) setCellInfo(null)
      })
    return () => {
      cancelled = true
    }
  }, [autoBranchId, period, rosterVersion])

  /** What a cell shows: the draft's day while a preview is open, else the saved row (draft ?? lookup). */
  const shownCell = useCallback(
    (key: string): ShownCell | undefined => {
      const planned = draft.active ? draft.cells.get(key) : undefined
      return planned ? shownFromDraft(planned) : shownFromSaved(lookup.get(key))
    },
    [draft.active, draft.cells, lookup],
  )
  // The window-level mouseup handler below is registered once, so it cannot see the current cells
  // through a closure. It reads them from here instead.
  const shownCellRef = useRef(shownCell)
  const cellInfoRef = useRef(cellInfo)
  // The preview reads the rows as the page holds them when it is asked for, not as a closure saw them.
  const lookupRef = useRef(lookup)
  useEffect(() => {
    shownCellRef.current = shownCell
    cellInfoRef.current = cellInfo
    lookupRef.current = lookup
  }, [shownCell, cellInfo, lookup])

  /** One person-day in words, for the phone's day list: approved leave outranks the shift, as on the grid. */
  const dayListCell = useCallback(
    (employeeId: number, date: string): RosterDayCell => {
      const holiday = holidayByDate.get(date)
      const note = holiday ? t('attendance.rosterDay.holiday', { name: holiday.name }) : null
      if (leave.isOnLeave(employeeId, date)) {
        const half = leave.daysOnLeave(employeeId, date) < 1
        return { label: t(half ? 'attendance.rosterDay.halfLeave' : 'attendance.rosterDay.leave'), tone: 'leave', note }
      }
      const cell = shownCell(cellKey(employeeId, date))
      if (!cell || cell.state === 'none') return { label: t('attendance.rosterDay.nothing'), tone: 'none', note }
      if (cell.state === 'rest') return { label: t('attendance.rosterDay.rest'), tone: 'rest', note }
      const shift = cell.shiftId != null ? shiftById.get(cell.shiftId) : undefined
      const name = cell.saved?.shiftName ?? shift?.name ?? ''
      const start = (cell.saved?.startTime ?? shift?.startTime ?? '').slice(0, 5)
      const end = (cell.saved?.endTime ?? shift?.endTime ?? '').slice(0, 5)
      return { label: `${name} ${start}–${end}`.trim(), tone: 'work', note: cell.draft ? t('attendance.rosterDay.draft') : note }
    },
    [holidayByDate, leave, shownCell, shiftById],
  )

  /* The roster rows are read over the WINDOW — the whole Monday–Sunday weeks around the month — so
     the 6·5 strip can judge the first and last weeks; the grid still draws only the month's days. */
  const load = useCallback(async () => {
    const { from, to } = periodRange(period)
    const span = rosterWindow(from, to)
    try {
      const [employeeList, shiftList, assignmentList, gapList] =
        await Promise.all([
          employeesService.getAll(),
          shiftsService.getAll(),
          rosterService.get(span.from, span.to, undefined, branchFilter ?? undefined),
          rosterService.getGaps(from, to, branchFilter),
        ])
      setEmployees(employeeList)
      setShifts(shiftList)
      setAssignments(assignmentList)
      setGaps(gapList)
      setError(null)
      // Every reload follows a write (or a Refresh), so the banner re-reads the month with it.
      setRosterVersion((v) => v + 1)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [period, branchFilter])

  useEffect(() => {
    let cancelled = false
    const { from, to } = periodRange(period)
    const span = rosterWindow(from, to)
    async function initialLoad() {
      try {
        const [employeeList, shiftList, assignmentList, gapList] =
          await Promise.all([
            employeesService.getAll(),
            shiftsService.getAll(),
            rosterService.get(span.from, span.to, undefined, branchFilter ?? undefined),
            rosterService.getGaps(from, to, branchFilter),
          ])
        if (!cancelled) {
          setEmployees(employeeList)
          setShifts(shiftList)
          setAssignments(assignmentList)
          setGaps(gapList)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void initialLoad()
    return () => {
      cancelled = true
    }
  }, [period, branchFilter])

  function refresh() {
    setLoading(true)
    void load()
  }

  /* LIVE. A roster changes under this page from elsewhere — a shift swap applied, a colleague's edit — and its APPROVAL
     always does: the last approver signs on the Requests page. 'workflow' is the topic a decision raises, 'attendance'
     the one a roster write raises; either re-reads the month, and the banner re-reads its status with it. */
  useLive(['attendance', 'workflow'], () => void load(), useLiveEnabled('attendance'))

  /** Moving month re-fetches everything, so show the spinner rather than a stale grid. */
  function goToPeriod(next: string) {
    setLoading(true)
    clearSelection()
    setPeriod(next)
  }

  function applySelection(next: Set<string>) {
    selectedRef.current = next
    setSelected(next)
  }

  function clearSelection() {
    applySelection(new Set())
  }

  const openSetDayForSelection = useCallback(() => {
    const keys = [...selectedRef.current]
    if (keys.length === 0) return
    // One cell selected: show what it is now, so the popup edits rather than blanks it. With a draft
    // open that is the draft's day, not the saved row underneath it.
    if (keys.length === 1) {
      const existing = shownCellRef.current(keys[0])
      const pinned =
        existing?.draft != null
          ? (existing.draft.isPinned ?? existing.draft.origin === 'pinned')
          : (cellInfoRef.current?.get(keys[0])?.isPinned ?? false)
      setSetDayForm({
        shiftId: existing?.shiftId ?? null,
        isRestDay: existing?.state === 'rest',
        isPinned: pinned,
      })
      setPinInitial(existing?.draft != null ? existing.draft.isPinned : pinned)
    } else {
      setSetDayForm({ shiftId: null, isRestDay: false, isPinned: false })
      setPinInitial(null)
    }
    setPinTouched(false)
    setSetDayError(null)
    setSetDayVisible(true)
  }, [])

  // The drag can end anywhere — off the table, off the window — so the end of it is a
  // window-level event, not a cell event. Registered once and cleaned up on unmount.
  useEffect(() => {
    function endDrag() {
      if (!draggingRef.current) return
      draggingRef.current = false
      anchorRef.current = null
      openSetDayForSelection()
    }
    window.addEventListener('mouseup', endDrag)
    return () => {
      window.removeEventListener('mouseup', endDrag)
    }
  }, [openSetDayForSelection])

  /* A Regenerate or Save in flight answers with the cells it started from, so the grid takes no edit
     until it is back: one made meanwhile would vanish without a word, or be dropped by the save. */
  const draftBusy = draft.busy != null

  function startDrag(row: number, col: number) {
    if (!editable || draftBusy) return
    draggingRef.current = true
    anchorRef.current = { row, col }
    applySelection(new Set([cellKey(employees[row].employeeId, days[col])]))
  }

  function extendDrag(row: number, col: number) {
    const anchor = anchorRef.current
    if (!draggingRef.current || !anchor) return
    const firstRow = Math.min(anchor.row, row)
    const lastRow = Math.max(anchor.row, row)
    const firstCol = Math.min(anchor.col, col)
    const lastCol = Math.max(anchor.col, col)
    const next = new Set<string>()
    for (let r = firstRow; r <= lastRow; r++) {
      for (let c = firstCol; c <= lastCol; c++) {
        next.add(cellKey(employees[r].employeeId, days[c]))
      }
    }
    applySelection(next)
  }

  async function submitSetDay() {
    const keys = [...selectedRef.current]
    if (keys.length === 0) return
    if (!setDayForm.isRestDay && setDayForm.shiftId == null) {
      notifications.show({
        message: t('attendance.rosterPage.setDay.pickShiftOrRest'),
        color: 'red',
        autoClose: 4000,
      })
      return
    }

    // WITH A DRAFT OPEN, THE DIALOG EDITS THE DRAFT. No server call: the day is saved with the rest
    // of the draft, or thrown away with it.
    if (draft.active) {
      if (!draftBusy) applyToDraft(keys)
      return
    }

    setSaving(true)
    setSetDayError(null)
    let written = 0
    try {
      for (const key of keys) {
        const { employeeId, workDate } = parseCellKey(key)
        // Only pinning a day that already says this: re-writing the identical row would gain nothing
        // and could mark an approved month as changed.
        const current = lookup.get(key)
        const same =
          current != null &&
          (setDayForm.isRestDay
            ? current.isRestDay
            : !current.isRestDay && current.shiftId === setDayForm.shiftId)
        if (pinTouched && same) {
          written++
          continue
        }
        await rosterService.setDay({
          employeeId,
          workDate,
          // A rest day is an assignment with NO shift — not the absence of an assignment.
          shiftId: setDayForm.isRestDay ? null : setDayForm.shiftId,
          isRestDay: setDayForm.isRestDay,
        })
        written++
      }
      // The pin goes on after the day is written: only a saved day can be pinned. It changes no
      // roster row, so a refusal here leaves the days set and says so.
      if (pinTouched && cellInfo != null) {
        try {
          for (const key of keys) {
            const { employeeId, workDate } = parseCellKey(key)
            await autoRosterService.setPin({ employeeId, workDate, isPinned: setDayForm.isPinned })
          }
        } catch (err) {
          notifications.show({
            message: t('attendance.roster.auto.pin.failed', { error: getErrorMessage(err) }),
            color: 'red',
            autoClose: 6000,
          })
        }
      }
      notifications.show({
        message: t('attendance.rosterPage.setDay.done', { count: keys.length }),
        color: 'green',
        autoClose: 2500,
      })
      setSetDayVisible(false)
      clearSelection()
      await load()
    } catch (err) {
      /* THE SERVER'S SENTENCE, IN THE DIALOG. A locked past day ("already in an approved roster
         and attendance was recorded — correct the attendance record instead") or an open request
         ("Waiting for approval — request #N …") is a 409 whose whole value is its wording, so it
         stays in front of the person with the cells still selected, rather than fading as a toast
         over a dialog that closed. A run that got part-way says how far, because those days ARE
         written. */
      const message = getErrorMessage(err)
      setSetDayError(
        written > 0 ? t('attendance.rosterPage.setDay.partial', { message, written, count: keys.length }) : message,
      )
      notifications.show({ message, color: 'red', autoClose: 5000 })
      if (written > 0) await load()
    } finally {
      setSaving(false)
    }
  }

  /** The Set-day dialog during a preview: the selected days change in the draft only. */
  function applyToDraft(keys: string[]) {
    // Refused here rather than at Save: a holiday off is a day with NO row (D4), and a rest row on it
    // would hide the holiday from attendance (REST_ON_HOLIDAY).
    const onHoliday = keys.some((key) => {
      const { workDate } = parseCellKey(key)
      return holidayByDate.has(workDate) || draft.cells.get(key)?.origin === 'holiday'
    })
    if (setDayForm.isRestDay && onHoliday) {
      setSetDayError(t('attendance.roster.auto.edit.restOnHoliday'))
      return
    }

    /* A RETIRED SHIFT IS NEVER WRITTEN BY THE DRAFT. The dialog only offers one when it is the day's
       own (so the day still shows what it is), and the save checks every day it sends against the
       active shifts — an untouched day sent back with it would refuse the whole draft. So the day is
       left as it stands: nothing to do when only Set was pressed, and no way to pin it here. */
    const chosen = setDayForm.isRestDay || setDayForm.shiftId == null ? undefined : shiftById.get(setDayForm.shiftId)
    if (chosen && !chosen.isActive) {
      const pinChanged = pinTouched && setDayForm.isPinned !== (pinInitial ?? false)
      if (pinChanged) {
        setSetDayError(t('attendance.roster.auto.edit.inactivePin', { name: chosen.name }))
        return
      }
      notifications.show({
        message: t('attendance.roster.auto.edit.inactiveKept', { name: chosen.name }),
        color: 'gray',
        autoClose: 4000,
      })
      setSetDayVisible(false)
      clearSelection()
      return
    }
    const { applied, skipped } = draft.applyEdit(keys, {
      shiftId: setDayForm.isRestDay ? null : setDayForm.shiftId,
      isRestDay: setDayForm.isRestDay,
      isPinned: pinTouched ? setDayForm.isPinned : pinInitial,
    })
    if (applied === 0) {
      setSetDayError(t('attendance.roster.auto.edit.nothing'))
      return
    }
    notifications.show({
      message:
        t('attendance.roster.auto.edit.applied', { count: applied }) +
        (skipped > 0 ? ` ${t('attendance.roster.auto.edit.skipped', { count: skipped })}` : ''),
      color: skipped > 0 ? 'yellow' : 'green',
      autoClose: skipped > 0 ? 6000 : 2500,
    })
    setSetDayVisible(false)
    clearSelection()
  }

  function openGenerate(employeeIds: number[] = []) {
    const range = periodRange(period)
    setGenerateForm({
      employeeIds,
      fromDate: range.from,
      toDate: range.to,
      shiftId: shifts.length === 1 ? shifts[0].shiftId : null,
      weekdays: DEFAULT_WEEKDAYS,
      overwrite: false,
    })
    setGenerateVisible(true)
  }

  /** "Fix these" on the gap banner: same dialog, but aimed at the people who actually have holes. */
  function openGenerateForGaps() {
    openGenerate([...new Set(gaps.map((gap) => gap.employeeId))])
  }

  async function submitGenerate() {
    if (generateForm.employeeIds.length === 0 || generateForm.shiftId == null) {
      notifications.show({
        message: t('attendance.rosterPage.generate.pickEmployeesAndShift'),
        color: 'red',
        autoClose: 4000,
      })
      return
    }

    setSaving(true)
    try {
      const outcome = await rosterService.generateBulk({
        employeeIds: generateForm.employeeIds,
        fromDate: generateForm.fromDate,
        toDate: generateForm.toDate,
        shiftId: generateForm.shiftId,
        weekdays: generateForm.weekdays.map((on) => (on ? '1' : '0')).join(''),
        overwrite: generateForm.overwrite,
        // QA3 (ROS-14): under a branch filter, only the days these people belong to the branch on screen
        branchId: branchFilter,
      })

      notifications.show({
        // QA3 (ROS-13): the days actually written, when the API says (an older one counted only the people)
        message:
          (outcome.rowsInserted != null
            ? t('attendance.roster.generate.bulkDone', {
                employees: outcome.employeesProcessed,
                count: outcome.rowsInserted,
              })
            : t('attendance.rosterPage.generate.employeesRostered', { count: outcome.employeesProcessed })) +
          // Script 124: somebody set to "No salary, attendance or roster" has no roster and is skipped, said so
          ((outcome.skippedNoRoster ?? 0) > 0
            ? ` ${t('attendance.roster.generate.bulkSkipped', { count: outcome.skippedNoRoster })}`
            : ''),
        color: 'green',
        autoClose: 3500,
      })
      setGenerateVisible(false)
      await load()
    } catch (err) {
      notifications.show({ message: getErrorMessage(err), color: 'red', autoClose: 4000 })
    } finally {
      setSaving(false)
    }
  }

  async function submitCopy() {
    // QA3 (ROS-3): one branch-month — the button is off under "All branches"
    if (autoBranchId == null) return
    setSaving(true)
    try {
      const outcome = await rosterService.copyPeriod({
        sourceYearMonth: previousPeriod(period),
        targetYearMonth: period,
        employeeId: null,
        overwrite: copyOverwrite,
        branchId: autoBranchId,
      })

      notifications.show({
        message: t('attendance.roster.generate.rowsDone', { count: outcome.rowsInserted }),
        color: 'green',
        autoClose: 3500,
      })
      setCopyVisible(false)
      await load()
    } catch (err) {
      notifications.show({ message: getErrorMessage(err), color: 'red', autoClose: 4000 })
    } finally {
      setSaving(false)
    }
  }

  async function submitApplyPatterns() {
    // QA3 (ROS-3): one branch-month — the button is off under "All branches"
    if (autoBranchId == null) return
    setSaving(true)
    try {
      const outcome = await rosterService.applyPattern({
        yearMonth: period,
        employeeId: null,
        overwrite: applyOverwrite,
        branchId: autoBranchId,
      })

      notifications.show({
        message: t('attendance.roster.generate.rowsDone', { count: outcome.rowsInserted }),
        color: 'green',
        autoClose: 3500,
      })
      setApplyVisible(false)
      await load()
    } catch (err) {
      notifications.show({ message: getErrorMessage(err), color: 'red', autoClose: 4000 })
    } finally {
      setSaving(false)
    }
  }

  /**
   * QA3 (REL-16): "Re-derive month" — the branch-month's completed days derived again against the
   * roster as it stands (after a shift, holiday or setting changed). Approving the month does this by
   * itself; paid days and days entered by hand are left as they are.
   */
  async function submitRederive() {
    if (autoBranchId == null) return
    setSaving(true)
    try {
      const outcome = await rosterService.rederiveMonth({ branchId: autoBranchId, yearMonth: period })
      notifications.show({
        message: t('attendance.roster.rederive.done', { count: outcome.daysRederived }),
        color: 'green',
        autoClose: 3500,
      })
      setRederiveVisible(false)
      await load()
    } catch (err) {
      notifications.show({ message: getErrorMessage(err), color: 'red', autoClose: 4000 })
    } finally {
      setSaving(false)
    }
  }

  function openPatterns() {
    setPatternEmployeeId(null)
    setPatternRows([])
    setPatternsVisible(true)
  }

  async function loadPatterns(employeeId: number) {
    setPatternEmployeeId(employeeId)
    setPatternsLoading(true)
    try {
      const saved = await rosterService.getPatterns(employeeId)
      // The editor always shows all seven days, whether or not the employee has a row for
      // each: a default week with gaps in it is what put holes in the roster to begin with.
      setPatternRows(
        [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => {
          const match = saved.find((row) => row.dayOfWeek === dayOfWeek)
          return {
            dayOfWeek,
            shiftId: match?.shiftId ?? null,
            isRestDay: match?.isRestDay ?? false,
          }
        }),
      )
    } catch (err) {
      notifications.show({ message: getErrorMessage(err), color: 'red', autoClose: 4000 })
      setPatternRows([])
    } finally {
      setPatternsLoading(false)
    }
  }

  async function submitPatterns() {
    if (patternEmployeeId == null) return
    setSaving(true)
    try {
      const payload: ShiftPatternUpsertRequest[] = patternRows.map((row) => ({
        dayOfWeek: row.dayOfWeek,
        shiftId: row.isRestDay ? null : row.shiftId,
        isRestDay: row.isRestDay,
      }))
      await rosterService.savePatterns(patternEmployeeId, payload)
      notifications.show({
        message: t('attendance.rosterPage.patterns.saved'),
        color: 'green',
        autoClose: 3000,
      })
      setPatternsVisible(false)
    } catch (err) {
      notifications.show({ message: getErrorMessage(err), color: 'red', autoClose: 4000 })
    } finally {
      setSaving(false)
    }
  }

  /* ── AUTO-ROSTER: the drawer, the draft, and the grid's counters ── */

  function openAuto() {
    // The setup was read with the branch-month and is re-read after every save — the only writes that
    // move the stored rhythms and the last run the drawer starts from.
    draft.clearError()
    setAutoOpen(true)
  }

  /* The rows the page holds are taken BEFORE the request: a re-read landing while it runs (the live
     signal of the drawer's own staffing save) then reads as nothing moved, while a row that really
     changed after the preview read it still differs from both. */
  async function runPreview(request: AutoRosterRequest) {
    const base = { rows: lookupRef.current, pins: cellInfoRef.current }
    const ok = await draft.start(request)
    if (ok) {
      setDraftBase(base)
      setAutoOpen(false)
      clearSelection()
    }
  }

  async function regenerateDraft() {
    const base = { rows: lookupRef.current, pins: cellInfoRef.current }
    const ok = await draft.regenerate()
    if (ok) setDraftBase(base)
  }

  async function saveDraft() {
    const result = await draft.commit(setup)
    if (!result) return
    notifications.show({
      message: t('attendance.roster.auto.card.saved', {
        inserted: result.rowsInserted,
        updated: result.rowsUpdated,
        deleted: result.rowsDeleted,
      }),
      color: 'green',
      autoClose: 6000,
    })
    // The stored rhythms changed with the save; the next drawer starts from them.
    setSetupVersion((v) => v + 1)
    await load()
  }

  /** An issue is about a day: scroll the grid to it and flash it, so "too many days in a row" points at the row. */
  function focusIssue(issue: AutoRosterIssue) {
    const date = issue.date ? issue.date.slice(0, 10) : null
    const inMonth = date != null && date >= leaveRange.from && date <= leaveRange.to
    const selector =
      issue.employeeId != null && inMonth
        ? `[data-cell="${cellKey(issue.employeeId, date)}"]`
        : issue.employeeId != null
          ? `[data-emp="${issue.employeeId}"]`
          : inMonth
            ? `[data-duty="${date}"]`
            : null
    // A shift's issue (D16) points at that shift's footer cell, when the footer shows the shift.
    const shiftCell =
      issue.shiftId != null && inMonth
        ? document.querySelector<HTMLElement>(`[data-shift-duty="${issue.shiftId}|${date}"]`)
        : null
    const target = shiftCell ?? (selector ? document.querySelector<HTMLElement>(selector) : null)
    if (!target) return
    flashCell(target)
  }

  /* THE DAY A LINK ASKED FOR (pendingFocus, a ref: nothing is drawn from it). Tried each time the people on the
     grid change until the cell is there - the people of a branch appear only once the branch list has arrived -
     then never again: the live re-reads of the month must not flash it a second time. Given up ten seconds
     after the first try, or when the reader has moved to another month: the person is then simply not on this
     grid, which is not an error. */
  useEffect(() => {
    const focus = pendingFocus.current
    if (!focus || loading) return
    focusSince.current ??= Date.now()
    if (focus.date.slice(0, 7) !== period || Date.now() - focusSince.current > 10000) {
      pendingFocus.current = null
      return
    }
    const target =
      document.querySelector<HTMLElement>(`[data-cell="${cellKey(focus.employeeId, focus.date)}"]`) ??
      document.querySelector<HTMLElement>(`[data-emp="${focus.employeeId}"]`)
    if (!target) return
    flashCell(target)
    pendingFocus.current = null
  }, [loading, period, employees])

  /* DAYS THE SAVED ROSTER MOVED UNDER THE DRAFT — counted from the rows, not from the number of
     re-reads. Every 'attendance' signal re-reads the month, the page's own staffing save included,
     and a re-read that finds the same rows is no reason to Regenerate. */
  const draftMoved = useMemo(() => {
    if (!draft.active || !draftBase) return 0
    return daysMovedUnderDraft(
      draft.cells.values(),
      leaveRange.from,
      leaveRange.to,
      (key) => lookup.get(key),
      (key) => draftBase.rows.get(key),
      (key) => cellInfo?.get(key)?.isPinned === true,
      (key) => draftBase.pins?.get(key)?.isPinned === true,
    )
  }, [draft.active, draft.cells, draftBase, lookup, cellInfo, leaveRange])

  /**
   * One employee-day as the counters see it. UNDEFINED — not judged — outside their employment (a
   * hire's first week is not a broken week) and on a day with no row at all: a gap is a decision
   * nobody has made, and an unrostered month would otherwise read as a wall of broken weeks. A day
   * with no row on a public holiday is a holiday off, which is a known day.
   *
   * LEAVE AS THE PLANNER READS IT (D5): a rest row on ANY leave day, half included, is not a rest
   * day; only a FULL-day leave takes the person off duty. The approved leave requests say how much of
   * a day is leave. A draft day of origin 'leave' is a leave not approved yet (Pending,
   * OnHold) and may be a half day, so it is known as leave but not as a full day — which is why the
   * footer takes its on-duty count from the preview while a draft is open.
   */
  const counterCell = useCallback(
    (employee: EmployeeListItem, date: string): CounterCell | undefined => {
      if (employee.hireDate && date < employee.hireDate.slice(0, 10)) return undefined
      if (employee.terminationDate && date > employee.terminationDate.slice(0, 10)) return undefined
      const shown = shownCell(cellKey(employee.employeeId, date))
      const booked = leave.daysOnLeave(employee.employeeId, date)
      const onLeave = booked > 0 || shown?.draft?.origin === 'leave'
      if (!shown && !onLeave && !holidayByDate.has(date)) return undefined
      return { state: shown?.state ?? 'none', onLeave, fullDayLeave: booked >= 1 }
    },
    [shownCell, leave, holidayByDate],
  )

  const monthWeeks = useMemo(() => weekStartsBetween(leaveRange.from, leaveRange.to), [leaveRange])
  const serverCounters = useMemo(
    () => new Map((draft.preview?.perEmployee ?? []).map((p) => [p.employeeId, p])),
    [draft.preview],
  )

  /* Each person's week types as the branch setup says them (a saved month has no preview to ask): what tells a new
     hire's 6-day weeks in a row from a broken 6/5. */
  const expectedWeeks = useMemo(() => {
    const map = new Map<number, Map<string, number>>()
    for (const s of setup?.staff ?? []) {
      if (s.weeks && s.weeks.length > 0) map.set(s.employeeId, new Map(s.weeks.map((w) => [w.weekStart.slice(0, 10), w.workDays])))
    }
    return map
  }, [setup])

  /** Work · Rest · Sat · Sun · 6·5 for every row, counted from what the grid shows. */
  const rowCounters = useMemo(() => {
    const map = new Map<
      number,
      { counts: EmployeeCounts; strip: StripWeek[]; owed: { sat: number; sun: number } | null }
    >()
    for (const employee of employees) {
      const cellOf = (date: string) => counterCell(employee, date)
      const server = serverCounters.get(employee.employeeId)
      map.set(employee.employeeId, {
        counts: employeeCounts(days, cellOf),
        strip: weekStrip(monthWeeks, cellOf, server?.weeks, expectedWeeks.get(employee.employeeId)),
        owed: server ? { sat: server.owedSaturday, sun: server.owedSunday } : null,
      })
    }
    return map
  }, [employees, days, monthWeeks, counterCell, serverCounters, expectedWeeks])

  /* The minimum a day is measured against: the preview's (which knows each holiday's cover), else the
     branch's staffing rows — except on a holiday, whose cover only a preview knows. */
  const previewDays = useMemo(
    () => new Map((draft.preview?.perDay ?? []).map((d) => [d.date.slice(0, 10), d])),
    [draft.preview],
  )

  /* THE FOOTER: on duty per day. On a saved month, counted from the grid. Under a draft, the
     preview's own count moved by the days edited since: the planner knows which leave is a half day
     (a half day is on duty) and the page does not for a leave still waiting for approval. An edited
     day is never a leave day (those are frozen), so its move is plain work or not. */
  const dutyByDay = useMemo(() => {
    const byId = new Map(employees.map((e) => [e.employeeId, e]))
    const counted = onDutyByDay(days, [...byId.keys()], (employeeId, date) => {
      const employee = byId.get(employeeId)
      return employee ? counterCell(employee, date) : undefined
    })
    if (!draft.active) return counted
    const moves: { date: string; was: boolean; now: boolean }[] = []
    for (const cell of draft.cells.values()) {
      if (!cell.edited) continue
      const away = leave.daysOnLeave(cell.employeeId, cell.workDate) >= 1
      moves.push({
        date: cell.workDate,
        was: cell.previewState === 'work' && !away,
        now: cell.state === 'work' && !away,
      })
    }
    const fromPreview = new Map([...previewDays].map(([date, d]) => [date, d.onDuty]))
    return onDutyUnderDraft(counted, fromPreview, moves)
  }, [employees, days, counterCell, draft.active, draft.cells, previewDays, leave])
  function dayMinimum(date: string): number | null {
    if (draft.active) return previewDays.get(date)?.min ?? null
    if (!setup || holidayByDate.has(date)) return null
    return staffingForDay(setup.staffing ?? [], date).min
  }

  /* UNDER A DRAFT, ONE FOOTER ROW PER SHIFT THE DAYS MUST COVER (D16) — every shift the preview lists
     on any day, in the order they start. Outside a draft there are none: what each shift has to cover
     is the planner's reading (detected, or stored), and only a preview carries it. */
  const footShifts = useMemo(() => {
    if (!draft.active) return []
    const ids = new Set<number>()
    for (const day of draft.preview?.perDay ?? []) {
      for (const counter of day.shifts ?? []) ids.add(counter.shiftId)
    }
    const start = (shiftId: number) => shiftById.get(shiftId)?.startTime ?? '~'
    return [...ids].sort((a, b) => start(a).localeCompare(start(b)) || a - b)
  }, [draft.active, draft.preview, shiftById])

  /* On duty per shift and day under the draft: the preview's counts, moved by the days edited since —
     the rule of the row above, shift by shift. A day on full-day leave is on no shift. */
  const shiftDuty = useMemo(() => {
    if (!draft.active) return new Map<string, Map<number, number>>()
    const moves: ShiftMove[] = []
    for (const cell of draft.cells.values()) {
      if (!cell.edited) continue
      const away = leave.daysOnLeave(cell.employeeId, cell.workDate) >= 1
      moves.push({
        date: cell.workDate,
        was: cell.previewState === 'work' && !away ? cell.previewShiftId : null,
        now: cell.state === 'work' && !away ? cell.shiftId : null,
      })
    }
    return onShiftUnderDraft(draft.preview?.perDay ?? [], moves)
  }, [draft.active, draft.cells, draft.preview, leave])

  /**
   * THE FOOTER'S ROWS STACK at the bottom of the scroll: every footer cell is sticky, and a row sits
   * on the rows under it, at their height — measured, since a row holds one line or two. The tfoot is
   * keyed on its rows, so a row added, removed or moved mounts it afresh; a height that changes after
   * that (a font arriving) is caught by the observer.
   */
  const stackFoot = useCallback((foot: HTMLTableSectionElement | null) => {
    if (!foot) return
    const place = () => {
      let below = 0
      for (let i = foot.rows.length - 1; i >= 0; i--) {
        const row = foot.rows[i]
        row.style.setProperty('--roster-foot-below', `${below}px`)
        below += row.getBoundingClientRect().height
      }
    }
    place()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(place)
    Array.from(foot.rows).forEach((row) => observer.observe(row))
    return () => observer.disconnect()
  }, [])

  /** QA3 (REL-16): why "Re-derive month" is off — no branch chosen, or no completed day in the month yet. */
  const rederiveReason = rederiveBlocked(autoBranchId, period, toDateString(new Date()))

  /** Why the auto-roster button is off, when it is. Read-only means a request is open on the month. */
  const autoBlockedReason =
    autoBranchId == null
      ? t('attendance.roster.auto.disabled.allBranches')
      : editState.readOnly
        ? t('attendance.roster.auto.disabled.readOnly', { id: editState.openRequestId ?? '' })
        : null

  const selectedCount = selected.size

  /** The shift dropdown's rows, shared by the Set-day and Generate dialogs (same displayExpr). */
  const shiftOptions = shifts.map((shift) => ({
    value: String(shift.shiftId),
    label: `${shift.name} (${clockTime(shift.startTime)}–${clockTime(shift.endTime)})`,
  }))
  /* With a draft open the Set-day dialog offers ACTIVE shifts only — the save refuses an inactive one
     ("Shift … is not active.") — plus the day's own shift, so a single cell still shows what it is. */
  const setDayShiftOptions = draft.active
    ? shifts
        .filter((shift) => shift.isActive || shift.shiftId === setDayForm.shiftId)
        .map((shift) => ({
          value: String(shift.shiftId),
          label: shift.isActive
            ? `${shift.name} (${clockTime(shift.startTime)}–${clockTime(shift.endTime)})`
            : t('common.inactiveOption', { name: shift.name }),
        }))
    : shiftOptions
  /** The pin box: always with a draft open; outside one, only where saved days can be pinned. */
  const pinAvailable = draft.active || cellInfo != null

  /** A day column's classes, shared by the header, the cells and the footer: weekend, holiday, week start. */
  function dayColumnClass(date: string, extra?: string): string | undefined {
    const classes = [
      isWeekend(date) ? 'roster-weekend' : '',
      holidayByDate.has(date) ? 'roster-holiday' : '',
      // A rule before every Monday, so the 6- and 5-day weeks read as weeks.
      isMonday(date) ? 'roster-week-start' : '',
      extra ?? '',
    ].filter(Boolean)
    return classes.length > 0 ? classes.join(' ') : undefined
  }


  /* Script 125: the month's roster rebuilt from the punches. Shown to whoever holds ROSTER_REBUILD (Owner and Admin
     always), in the managers' toolbar or on its own. */
  const rebuildButton = canRebuild ? (
    <Tooltip
      label={draft.active ? t('attendance.roster.auto.disabled.draftOpen') : t('attendance.rosterRebuild.buttonHint')}
      withArrow
      multiline
      w={300}
    >
      <span>
        <Button
          variant="subtle"
          leftSection={<IconCalendarCheck size={16} />}
          onClick={() => setRebuildOpen(true)}
          disabled={draft.active}
        >
          {t('attendance.rosterRebuild.button')}
        </Button>
      </span>
    </Tooltip>
  ) : null
  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('attendance.rosterPage.title')}</h1>
          <p className="page-subtitle">{t('attendance.rosterPage.subtitle')}</p>
        </div>
        {/* The generation tools all live together on the month toolbar below, ranked by how often
            they are the right answer. A second, competing primary button up here would undo that
            ranking — "Generate" was never the default; expanding the weekly patterns is. */}
        <div className="page-head-actions">
          <ActionIcon
            variant="default"
            size="lg"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            onClick={refresh}
          >
            <IconRefresh size={16} />
          </ActionIcon>
        </div>
      </div>

      <PageHelp>{t('attendance.rosterPage.help')}</PageHelp>

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      {leave.error && (
        <div className="alert alert--warning" role="status">
          {t('attendance.roster.leaveUnread', { error: leave.error })}
        </div>
      )}

      <div className="filter-bar">
        <ActionIcon
          variant="default"
          size="lg"
          title={draft.active ? t('attendance.roster.auto.disabled.draftOpen') : t('attendance.rosterPage.previousMonth')}
          aria-label={t('attendance.rosterPage.previousMonth')}
          onClick={() => goToPeriod(previousPeriod(period))}
          // The draft is one branch-month: moving away would leave it drawn over the wrong grid.
          disabled={draft.active}
        >
          <BackChevron />
        </ActionIcon>
        <div className="filter-field">
          <span className="filter-field-label">{t('attendance.roster.auto.drawer.month')}</span>
          <strong>{periodLabel(period)}</strong>
        </div>
        <ActionIcon
          variant="default"
          size="lg"
          title={draft.active ? t('attendance.roster.auto.disabled.draftOpen') : t('attendance.rosterPage.nextMonth')}
          aria-label={t('attendance.rosterPage.nextMonth')}
          onClick={() => goToPeriod(nextPeriod(period))}
          disabled={draft.active}
        >
          <ForwardChevron />
        </ActionIcon>

        {branches.length > 1 && (
          <div className="filter-field">
            <span className="filter-field-label">{t('common.branch')}</span>
            <Select
              aria-label={t('attendance.rosterPage.branchFilter')}
              w={200}
              data={[
                { value: 'all', label: t('attendance.rosterPage.allBranches') },
                ...branches
                  .filter((b) => b.isActive || b.branchId === branchFilter)
                  .map((b) => ({ value: String(b.branchId), label: b.name })),
              ]}
              value={branchFilter != null ? String(branchFilter) : 'all'}
              allowDeselect={false}
              onChange={(v) => chooseBranch(v == null || v === 'all' ? null : Number(v))}
              disabled={draft.active}
            />
          </div>
        )}

        {canManage && (
          <div className="filter-spacer">
            {/* PRIMARY. A weekly pattern is the stable, recurring truth — "Rami works Mon–Fri
                Morning" — so expanding it produces a clean month. It is the accent-coloured,
                first-listed default because it is the right answer nearly every time. */}
            {/* QA3 (ROS-3): one branch-month at a time — off under "All branches", with the reason. */}
            <Tooltip
              label={
                draft.active
                  ? t('attendance.roster.auto.disabled.draftOpen')
                  : t('attendance.roster.branch.applyNeedsOne')
              }
              disabled={!draft.active && autoBranchId != null}
              withArrow
              multiline
              w={280}
            >
              <span>
                <Button
                  leftSection={<IconCalendarEvent size={16} />}
                  onClick={() => {
                    setApplyOverwrite(false)
                    setApplyVisible(true)
                  }}
                  // The generators below write rows straight away; under an open draft they would move the
                  // rows the draft was planned against, and its save would be refused.
                  disabled={draft.active || autoBranchId == null}
                >
                  {t('attendance.rosterPage.apply.title')}
                </Button>
              </span>
            </Tooltip>
            {/* The 6/5 rotation for one branch-month: previewed on the grid, saved in one call. A
                secondary button — expanding the weekly patterns stays the default. */}
            <Tooltip
              label={draft.active ? t('attendance.roster.auto.disabled.draftOpen') : autoBlockedReason}
              disabled={autoBlockedReason == null && !draft.active}
              withArrow
              multiline
              w={280}
            >
              {/* A span so the tooltip still fires over a disabled button. */}
              <span>
                <Button
                  variant="default"
                  leftSection={<IconCalendarRepeat size={16} />}
                  onClick={openAuto}
                  disabled={autoBlockedReason != null || draft.active}
                >
                  {t('attendance.roster.auto.button')}
                </Button>
              </span>
            </Tooltip>
            {/* Secondary: ad-hoc fills — a new hire mid-month, temporary cover. */}
            <Button
              variant="default"
              leftSection={<IconPlus size={16} />}
              onClick={() => openGenerate()}
              disabled={draft.active}
            >
              {t('attendance.rosterPage.generate.button')}
            </Button>
            {/* Secondary: the seasonal case — a temporary rota that repeats month to month.
                DEMOTED from the default because copying a month copies that month's NOISE too:
                the swaps, the corrections, the one-off days off that applied to June and have no
                business in July. A pattern carries the schedule; a copy carries the history. */}
            <Tooltip
              label={
                draft.active
                  ? t('attendance.roster.auto.disabled.draftOpen')
                  : t('attendance.roster.branch.copyNeedsOne')
              }
              disabled={!draft.active && autoBranchId != null}
              withArrow
              multiline
              w={280}
            >
              <span>
                <Button
                  variant="default"
                  leftSection={<IconCopy size={16} />}
                  onClick={() => {
                    setCopyOverwrite(false)
                    setCopyVisible(true)
                  }}
                  disabled={draft.active || autoBranchId == null}
                >
                  {t('attendance.rosterPage.copy.title')}
                </Button>
              </span>
            </Tooltip>
            {/* The editor for the thing the primary action expands. */}
            <Button
              variant="default"
              leftSection={<IconSettings size={16} />}
              onClick={openPatterns}
            >
              {t('attendance.rosterPage.patterns.button')}
            </Button>
            {/* QA3 (REL-16): the month's completed days derived again against the roster as it stands. */}
            <Tooltip
              label={
                draft.active
                  ? t('attendance.roster.auto.disabled.draftOpen')
                  : rederiveReason === 'branch'
                    ? t('attendance.roster.branch.rederiveNeedsOne')
                    : rederiveReason === 'notStarted'
                      ? t('attendance.roster.rederive.notStarted')
                      : t('attendance.roster.rederive.hint')
              }
              withArrow
              multiline
              w={300}
            >
              <span>
                <Button
                  variant="subtle"
                  leftSection={<IconRefreshDot size={16} />}
                  onClick={() => setRederiveVisible(true)}
                  disabled={draft.active || rederiveReason != null}
                >
                  {t('attendance.roster.rederive.button')}
                </Button>
              </span>
            </Tooltip>
            {/* Script 125: the month's roster rebuilt from the punches, previewed first, then approved. */}
            {rebuildButton}
          </div>
        )}
        {/* ROSTER_REBUILD without ATTENDANCE_MANAGE (a role given only this on the Roles page): the button alone. */}
        {!canManage && rebuildButton && <div className="filter-spacer">{rebuildButton}</div>}
      </div>

      {/* Whether this month has been SIGNED FOR, and the one button that asks for it. Above the
          gaps banner deliberately: the gaps are what stop the month being worth approving. */}
      <RosterApprovalBanner
        period={period}
        branchId={branchFilter}
        canManage={canManage}
        onCleared={refresh}
        onApproved={() => void load()}
        onEditState={setEditState}
        refreshToken={rosterVersion}
        // Clearing or submitting the month would move or freeze the rows the draft was planned on,
        // exactly like the generators that are held off above; its save would then be refused.
        heldReason={draft.active ? t('attendance.roster.auto.disabled.draftOpen') : null}
      />

      {/* The draft's panel, above the grid it is drawn on. Sticky, so Save and the issues stay in
          reach while the person scrolls the month. */}
      {draft.active && autoBranchId != null && (
        <AutoRosterPreviewCard
          draft={draft}
          monthLabel={periodLabel(period)}
          branchName={autoBranchName}
          employeeName={employeeName}
          shiftName={(shiftId) => shiftById.get(shiftId)?.name ?? `#${shiftId}`}
          stale={draftMoved}
          onSave={() => void saveDraft()}
          onRegenerate={() => void regenerateDraft()}
          onOptions={() => {
            draft.clearError()
            setAutoOpen(true)
          }}
          onIssue={focusIssue}
        />
      )}

      {/* Hidden under a draft: the draft fills those days, and "Fix these" would write rows under it. */}
      {!loading && !draft.active && gaps.length > 0 && (
        // Amber, not red: a gap is not a failure, it is a decision nobody has made yet.
        <div
          className="card"
          style={{ marginBottom: 16, borderInlineStart: '4px solid #c9922b' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>{t('attendance.rosterPage.gaps.title', { count: gaps.length })}</strong>
              <div className="hint">{t('attendance.rosterPage.gaps.hint')}</div>
            </div>
            {canManage && (
              <Button
                variant="default"
                leftSection={<IconPlus size={16} />}
                onClick={openGenerateForGaps}
              >
                {t('attendance.rosterPage.gaps.fix')}
              </Button>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="page-loading">
          <Loader size={40} />
        </div>
      ) : error ? // The load FAILED, so we do not know who exists or what shifts there are. The
      // alert above already says why. Saying "there is nobody to roster" here would be a
      // different claim, and a false one — an empty list and an unread list are not the same.
      null : employees.length === 0 ? (
        <div className="card">
          <div className="empty-hint">
            <div className="empty-hint-main">{t('attendance.rosterPage.empty.noEmployees')}</div>
            {t('attendance.rosterPage.empty.noEmployeesHint')}
          </div>
        </div>
      ) : shifts.length === 0 ? (
        <div className="card">
          <div className="empty-hint">
            <div className="empty-hint-main">{t('attendance.rosterPage.empty.noShifts')}</div>
            {t('attendance.rosterPage.empty.noShiftsHint')}
          </div>
        </div>
      ) : (
        <>
          {isCompact && (
            <SegmentedControl
              fullWidth
              value={phoneLayout}
              onChange={(value) => setPhoneLayout(value as 'day' | 'grid')}
              data={[
                { value: 'day', label: t('attendance.rosterDay.byDay') },
                { value: 'grid', label: t('attendance.rosterDay.monthGrid') },
              ]}
              style={{ marginBottom: 10 }}
            />
          )}
          {isCompact && phoneLayout === 'day' ? (
            <RosterDayList
              employees={employees}
              days={days}
              date={shownListDay}
              today={companyDay}
              onDateChange={setListDay}
              cellOf={dayListCell}
              onPick={(employeeId, workDate) => {
                applySelection(new Set([cellKey(employeeId, workDate)]))
                openSetDayForSelection()
              }}
              editable={editable}
            />
          ) : (
          <div className="roster-scroll">
            <table className="roster-table" aria-busy={draftBusy || undefined}>
              <thead>
                <tr>
                  <th className="roster-emp">{t('attendance.roster.auto.staff.name')}</th>
                  {days.map((date) => {
                    const holiday = holidayByDate.get(date)
                    return (
                      <th
                        key={date}
                        className={dayColumnClass(date)}
                        title={
                          holiday
                            ? t('attendance.roster.auto.holidayHeader', { name: referenceName(holiday) })
                            : undefined
                        }
                      >
                        {dayNumber(date)}
                        <div className="roster-dow">{weekdayInitial(date)}</div>
                      </th>
                    )
                  })}
                  <th className="roster-sum">
                    <div className="roster-sum-grid">
                      <span title={t('attendance.roster.auto.sum.workTitle')}>{t('attendance.roster.auto.sum.work')}</span>
                      <span title={t('attendance.roster.auto.sum.restTitle')}>{t('attendance.roster.auto.sum.rest')}</span>
                      <span title={t('attendance.roster.auto.sum.satTitle')}>{t('attendance.roster.auto.sum.sat')}</span>
                      <span title={t('attendance.roster.auto.sum.sunTitle')}>{t('attendance.roster.auto.sum.sun')}</span>
                      <span title={t('attendance.roster.auto.sum.weeksTitle')}>{t('attendance.roster.auto.sum.weeks')}</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {employees.map((employee, row) => {
                  const counters = rowCounters.get(employee.employeeId)
                  return (
                  <tr key={employee.employeeId}>
                    <td className="roster-emp" data-emp={employee.employeeId}>{employee.fullName}</td>
                    {days.map((date, col) => {
                      const key = cellKey(employee.employeeId, date)
                      // draft.get(key) ?? lookup.get(key): the draft's day while a preview is open.
                      const shown = shownCell(key)
                      const planned = shown?.draft
                      const info = cellInfo?.get(key)
                      const holiday = holidayByDate.get(date)
                      const isSelected = selected.has(key)

                      let cellClass = 'roster-cell'
                      let label = ''
                      let title: string
                      let background: string | undefined

                      const shift = shown?.shiftId != null ? shiftById.get(shown.shiftId) : undefined
                      const shiftName = shift?.name ?? shown?.saved?.shiftName ?? ''

                      // LEAVE IS CHECKED FIRST, and that ordering is the feature: a leave day reads as
                      // leave whatever the roster holds under it. A WORKING ROW UNDER LEAVE IS THE
                      // NORMAL STATE now, not a conflict — a leave is priced on the rostered working
                      // days (rest days cost nothing), so the auto-roster keeps the day's shift under
                      // it and the payroll's unpaid-leave deduction does not move. The tooltip names
                      // the shift instead of asking anyone to undo it.
                      const onLeave =
                        leave.isOnLeave(employee.employeeId, date) || planned?.origin === 'leave'

                      if (onLeave) {
                        const amount = leave.daysOnLeave(employee.employeeId, date)
                        cellClass += ' roster-cell--leave'
                        label = t('attendance.rosterPage.cell.leave')
                        title = `${t('attendance.rosterPage.cell.leaveTitle', {
                          name: employee.fullName,
                          date,
                          booked: amount && amount !== 1 ? ` ${t('attendance.rosterPage.cell.leaveBooked', { count: amount })}` : '',
                        })}${
                          shown?.state === 'work' && shiftName
                            ? ` ${t('attendance.roster.auto.cell.leaveWork', { shift: shiftName })}`
                            : ''
                        }`
                      } else if (shown?.state === 'rest') {
                        cellClass += ' roster-cell--rest'
                        label = t('attendance.roster.auto.sum.rest')
                        title = t('attendance.rosterPage.cell.restTitle', { name: employee.fullName, date })
                      } else if (shown?.state === 'work' && shown.shiftId != null) {
                        label = shiftName.slice(0, 3)
                        background = shiftColor.get(shown.shiftId)
                        title = `${employee.fullName} — ${date}: ${shiftName} ${clockTime(
                          shift?.startTime ?? shown.saved?.startTime ?? null,
                        )}–${clockTime(shift?.endTime ?? shown.saved?.endTime ?? null)}`
                      } else if (holiday || planned?.origin === 'holiday') {
                        // A holiday off is a day with NO row (D4) — the right state, not a hole.
                        cellClass += ' roster-cell--holiday'
                        label = t('attendance.roster.auto.cell.holidayOff')
                        title = t('attendance.roster.auto.cell.holidayOffTitle', {
                          name: holiday ? referenceName(holiday) : '',
                          date: formatDayLabel(date),
                        })
                      } else {
                        cellClass += ' roster-cell--empty'
                        title = t('attendance.rosterPage.cell.emptyTitle')
                      }

                      /* THE DRAFT'S MARKS: dashed = planned by the generator, accent = your edit, a
                         lock where the server will not let the day change. The tooltip says where the
                         day came from and why. */
                      const pinned = planned
                        ? (planned.isPinned ?? planned.origin === 'pinned')
                        : info?.isPinned === true
                      if (planned) {
                        // Dashed: what the generator decided — every planned day, and a holiday or leave
                        // day the save will actually write (a cover shift, a working row under leave).
                        const writes = ['insert', 'update', 'delete'].includes(planned.change)
                        if (planned.edited || planned.origin === 'draft') cellClass += ' roster-cell--edited'
                        else if (planned.origin === 'planned' || writes) cellClass += ' roster-cell--draft'
                        if (planned.origin === 'locked') cellClass += ' roster-cell--locked'
                        const why = [
                          t(`attendance.roster.auto.origin.${planned.origin}`, { defaultValue: planned.origin }),
                          planned.change !== 'kept'
                            ? t(`attendance.roster.auto.change.${planned.change}`, { defaultValue: planned.change })
                            : '',
                          reasonText(planned.reasonCode, planned.reasonArgs, shiftName),
                        ].filter(Boolean)
                        title += ` — ${why.join(' · ')}`
                      } else if (info && shown) {
                        title += ` — ${
                          info.isAuto
                            ? [t('attendance.roster.auto.cell.auto'), reasonText(info.reasonCode ?? null, null, shiftName)]
                                .filter(Boolean)
                                .join(': ')
                            : t('attendance.roster.auto.cell.setByHand')
                        }`
                      }
                      if (pinned) {
                        cellClass += ' roster-cell--pinned'
                        if (planned?.origin !== 'pinned') title += ` · ${t('attendance.roster.auto.origin.pinned')}`
                      }

                      if (isSelected) cellClass += ' roster-cell--selected'

                      const glyphs = (
                        <>
                          {pinned && <IconPinFilled size={9} className="roster-glyph roster-glyph--pin" aria-hidden />}
                          {planned?.origin === 'locked' && (
                            <IconLock size={9} className="roster-glyph roster-glyph--lock" aria-hidden />
                          )}
                        </>
                      )

                      return (
                        <td key={key} className={dayColumnClass(date)} data-cell={key}>
                          {editable ? (
                            <button
                              type="button"
                              className={cellClass}
                              style={background ? { background } : undefined}
                              title={title}
                              aria-label={title}
                              onMouseDown={(e) => {
                                // Stops the browser text-selecting across the table mid-drag.
                                e.preventDefault()
                                startDrag(row, col)
                              }}
                              onMouseEnter={() => extendDrag(row, col)}
                              onClick={(e) => {
                                // Enter or Space on a focused cell arrives as a click with no mouse
                                // behind it (detail 0): the keyboard's way to set one day.
                                if (e.detail !== 0 || draftBusy) return
                                applySelection(new Set([key]))
                                openSetDayForSelection()
                              }}
                            >
                              {label}
                              {glyphs}
                            </button>
                          ) : (
                            <span
                              className={cellClass}
                              style={background ? { background } : undefined}
                              title={title}
                            >
                              {label}
                              {glyphs}
                            </span>
                          )}
                        </td>
                      )
                    })}
                    <td className="roster-sum">
                      {counters && (
                        <SummaryCells counts={counters.counts} strip={counters.strip} owed={counters.owed} />
                      )}
                    </td>
                  </tr>
                  )
                })}
              </tbody>
              {/* ON DUTY PER DAY, against the minimum: red under it. Rest days beat staffing, so a
                  short day is reported, not fixed by taking someone's rest day away. Under a draft,
                  a row per shift to cover follows (D16). */}
              <tfoot key={footShifts.join(',')} ref={stackFoot}>
                <tr>
                  <th className="roster-emp" scope="row">
                    {t('attendance.roster.auto.foot.onDuty')}
                  </th>
                  {days.map((date) => {
                    const count = dutyByDay.get(date) ?? 0
                    const min = dayMinimum(date)
                    const short = min != null && count < min
                    return (
                      <td
                        key={date}
                        data-duty={date}
                        className={dayColumnClass(date, short ? 'roster-duty roster-duty--short' : 'roster-duty')}
                        title={
                          min == null
                            ? t('attendance.roster.auto.foot.title', { count })
                            : short
                              ? t('attendance.roster.auto.foot.short', { count, min })
                              : t('attendance.roster.auto.foot.min', { count, min })
                        }
                      >
                        {count}
                        {min != null && <div className="roster-duty-min">{min}</div>}
                      </td>
                    )
                  })}
                  <td className="roster-sum" />
                </tr>
                {/* Each shift the days must cover: who is on it, against its minimum — red under it,
                    and nobody at all stands out. A day that need not cover the shift is left blank. */}
                {footShifts.map((shiftId) => {
                  const name = shiftById.get(shiftId)?.name ?? `#${shiftId}`
                  const shift = shiftInText(name)
                  return (
                    <tr key={shiftId}>
                      <th
                        className="roster-emp roster-foot-shift"
                        scope="row"
                        title={t('attendance.roster.auto.foot.shift.label', { shift })}
                      >
                        {name}
                      </th>
                      {days.map((date) => {
                        const counter = previewDays.get(date)?.shifts?.find((s) => s.shiftId === shiftId)
                        if (!counter) {
                          return (
                            <td
                              key={date}
                              data-shift-duty={`${shiftId}|${date}`}
                              className={dayColumnClass(date, 'roster-duty')}
                              title={t('attendance.roster.auto.foot.shift.off', { shift })}
                            />
                          )
                        }
                        const count = shiftDuty.get(date)?.get(shiftId) ?? counter.onDuty
                        const none = count === 0 && counter.min > 0
                        const short = count < counter.min
                        const said = t(
                          none
                            ? 'attendance.roster.auto.foot.shift.none'
                            : short
                              ? 'attendance.roster.auto.foot.shift.short'
                              : 'attendance.roster.auto.foot.shift.min',
                          { shift, count, min: counter.min },
                        )
                        return (
                          <td
                            key={date}
                            data-shift-duty={`${shiftId}|${date}`}
                            className={dayColumnClass(
                              date,
                              none
                                ? 'roster-duty roster-duty--short roster-duty--none'
                                : short
                                  ? 'roster-duty roster-duty--short'
                                  : 'roster-duty',
                            )}
                            title={
                              counter.target != null
                                ? `${said} · ${t('attendance.roster.auto.foot.shift.target', { target: counter.target })}`
                                : said
                            }
                          >
                            {count}
                            <div className="roster-duty-min">{counter.min}</div>
                          </td>
                        )
                      })}
                      <td className="roster-sum" />
                    </tr>
                  )
                })}
              </tfoot>
            </table>
          </div>
          )}

          <div className="roster-legend">
            {shifts.map((shift) => (
              <span className="roster-legend-item" key={shift.shiftId}>
                <span
                  className="roster-swatch"
                  style={{ background: shiftColor.get(shift.shiftId) }}
                />
                {shift.name} ({clockTime(shift.startTime)}–
                {clockTime(shift.endTime)})
              </span>
            ))}
            <span className="roster-legend-item">
              <span
                className="roster-swatch"
                style={{ background: '#e6e3dc' }}
              />
              {t('attendance.rosterPage.legend.rest')}
            </span>
            <span className="roster-legend-item">
              <span
                className="roster-swatch"
                style={{ background: '#dfeee4' }}
              />
              {t('attendance.rosterPage.legend.leave')}
            </span>
            <span className="roster-legend-item">
              <span
                className="roster-swatch"
                style={{
                  background:
                    'repeating-linear-gradient(45deg,#fff,#fff 4px,#f4e6d6 4px,#f4e6d6 8px)',
                  border: '1px solid var(--border)',
                }}
              />
              {t('attendance.rosterPage.legend.empty')}
            </span>
            {holidayByDate.size > 0 && (
              <span className="roster-legend-item">
                <span className="roster-swatch roster-swatch--holiday" />
                {t('attendance.roster.auto.legend.holiday')}
              </span>
            )}
            {draft.active && (
              <>
                <span className="roster-legend-item">
                  <span className="roster-swatch roster-swatch--draft" />
                  {t('attendance.roster.auto.legend.draft')}
                </span>
                <span className="roster-legend-item">
                  <span className="roster-swatch roster-swatch--edited" />
                  {t('attendance.roster.auto.legend.edited')}
                </span>
                <span className="roster-legend-item">
                  <IconLock size={12} />
                  {t('attendance.roster.auto.legend.locked')}
                </span>
              </>
            )}
            {pinAvailable && (
              <span className="roster-legend-item">
                <IconPinFilled size={12} />
                {t('attendance.roster.auto.legend.pinned')}
              </span>
            )}
            <span className="roster-legend-item">
              <span className="roster-swatch roster-swatch--week" />
              {t('attendance.roster.auto.legend.weekStart')}
            </span>
            {editable && (
              <span className="roster-legend-item">
                {t('attendance.rosterPage.legend.clickHint')}
              </span>
            )}
            {canManage && editState.readOnly && editState.openRequestId != null && (
              <span className="roster-legend-item">
                {t('attendance.rosterApproval.readOnly', { id: editState.openRequestId })}
              </span>
            )}
          </div>
        </>
      )}

      <Modal
        opened={setDayVisible}
        onClose={() => {
          setSetDayVisible(false)
          clearSelection()
        }}
        title={
          selectedCount === 1
            ? (() => {
                // Whose day and which: after a tap on a small cell, the title confirms the right one was hit.
                const { employeeId, workDate } = parseCellKey([...selected][0])
                return `${employeeName(employeeId)} — ${formatDayLabel(workDate)}`
              })()
            : t('attendance.rosterPage.setDay.title', { count: selectedCount })
        }
        size={480}
        centered
      >
        {setDayError && (
          <div className="alert alert--error" role="alert">
            {setDayError}
          </div>
        )}

        <div className="form-field">
          <label className="form-label" htmlFor="roster-day-shift">
            {t('attendance.roster.auto.shiftCover.shift')}
          </label>
          <Select
            id="roster-day-shift"
            data={setDayShiftOptions}
            value={setDayForm.shiftId != null ? String(setDayForm.shiftId) : null}
            onChange={(v) =>
              setSetDayForm((f) => ({
                ...f,
                shiftId: v != null ? Number(v) : null,
              }))
            }
            placeholder={t('attendance.rosterPage.pickShift')}
            allowDeselect={false}
            disabled={saving || setDayForm.isRestDay}
          />
          {/* NO required-field validator here — and the DevExtreme crash it used to cause is gone
              with DevExtreme. The rule it enforced is not lost: submitSetDay() checks the same
              thing and says the same sentence, and it stays true for the rest-day case too, which
              a required rule on a disabled field never could. */}
        </div>

        <div className="form-field">
          <Checkbox
            label={t('attendance.rosterDay.rest')}
            checked={setDayForm.isRestDay}
            onChange={(e) => {
              const checked = e.currentTarget.checked
              setSetDayForm((f) => ({
                ...f,
                isRestDay: checked,
                shiftId: checked ? null : f.shiftId,
              }))
            }}
            disabled={saving}
          />
          <div className="hint">{t('attendance.rosterPage.setDay.restHint')}</div>
        </div>

        {pinAvailable && (
          <div className="form-field">
            <Checkbox
              label={t('attendance.roster.auto.pin.label')}
              checked={setDayForm.isPinned}
              onChange={(e) => {
                const checked = e.currentTarget.checked
                setSetDayForm((f) => ({ ...f, isPinned: checked }))
                setPinTouched(true)
              }}
              disabled={saving}
            />
            <div className="hint">
              {draft.active ? t('attendance.roster.auto.pin.hintDraft') : t('attendance.roster.auto.pin.hintSaved')}
            </div>
          </div>
        )}

        <div className="form-actions">
          <Button
            variant="default"
            onClick={() => {
              setSetDayVisible(false)
              clearSelection()
            }}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submitSetDay()} disabled={saving || (draft.active && draftBusy)}>
            {saving ? t('common.saving') : t('attendance.rosterPage.setDay.submit', { count: selectedCount })}
          </Button>
        </div>
      </Modal>

      <Modal
        opened={generateVisible}
        onClose={() => setGenerateVisible(false)}
        title={t('attendance.rosterPage.generate.title')}
        size={560}
        centered
      >
        <div className="form-field">
          <label className="form-label" htmlFor="roster-gen-employees">
            {t('attendance.rosterPage.generate.employees')}
          </label>
          {/* PORT NOTE: the inline RequiredRule is gone with DevExtreme; submitGenerate() keeps
              the same gate ("Pick at least one employee and a shift."). */}
          <MultiSelect
            id="roster-gen-employees"
            data={employees.map((employee) => ({
              value: String(employee.employeeId),
              label: employee.fullName,
            }))}
            value={generateForm.employeeIds.map(String)}
            onChange={(values) =>
              setGenerateForm((f) => ({
                ...f,
                employeeIds: values.map(Number),
              }))
            }
            placeholder={t('attendance.rosterPage.generate.selectEmployees')}
            searchable
            disabled={saving}
          />
        </div>

        <div className="form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="roster-gen-period">
              {t('common.period')}
            </label>
            {/* NOT CLEARABLE: generating a roster over "no period" is not a thing to ask for, so
                the standing range is kept until a complete one replaces it. */}
            <DateRangeField
              id="roster-gen-period"
              presets={false}
              from={generateForm.fromDate}
              to={generateForm.toDate}
              onChange={(nextFrom, nextTo) => {
                if (nextFrom && nextTo) {
                  setGenerateForm((f) => ({ ...f, fromDate: nextFrom, toDate: nextTo }))
                }
              }}
              disabled={saving}
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="roster-gen-to">
              {t('common.to')}
            </label>
            <DatePickerInput
              id="roster-gen-to"
              valueFormat="DD/MM/YYYY"
              leftSection={<IconCalendar size={14} />}
              value={generateForm.toDate}
              onChange={(v) => {
                setGenerateForm((f) => ({ ...f, toDate: v || f.toDate }))
              }}
              disabled={saving}
            />
          </div>
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="roster-gen-shift">
            {t('attendance.roster.auto.shiftCover.shift')}
          </label>
          <Select
            id="roster-gen-shift"
            data={shiftOptions}
            value={generateForm.shiftId != null ? String(generateForm.shiftId) : null}
            onChange={(v) =>
              setGenerateForm((f) => ({
                ...f,
                shiftId: v != null ? Number(v) : null,
              }))
            }
            placeholder={t('attendance.rosterPage.pickShift')}
            allowDeselect={false}
            disabled={saving}
          />
        </div>

        <div className="form-field">
          <span className="form-label">{t('attendance.rosterPage.generate.workingDays')}</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {WEEKDAY_KEYS.map((day, index) => (
              <Checkbox
                key={day}
                label={t(`attendance.rosterPage.weekdayShort.${day}`)}
                checked={generateForm.weekdays[index]}
                onChange={(e) => {
                  const checked = e.currentTarget.checked
                  setGenerateForm((f) => ({
                    ...f,
                    weekdays: f.weekdays.map((on, i) =>
                      i === index ? checked : on,
                    ),
                  }))
                }}
                disabled={saving}
              />
            ))}
          </div>
          <div className="hint">{t('attendance.rosterPage.generate.restHint')}</div>
        </div>

        <p className="hint">
          {branchFilter != null &&
            `${t('attendance.roster.branch.generateOnly', { branch: autoBranchName })} `}
          {t('attendance.roster.generate.leaveRule')}
        </p>

        <OverwriteField
          value={generateForm.overwrite}
          onChange={(value) =>
            setGenerateForm((f) => ({ ...f, overwrite: value }))
          }
          disabled={saving}
        />

        <div className="form-actions">
          <Button
            variant="default"
            onClick={() => setGenerateVisible(false)}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submitGenerate()} disabled={saving}>
            {saving ? t('common.saving') : t('attendance.rosterPage.generate.submit')}
          </Button>
        </div>
      </Modal>

      <Modal
        opened={copyVisible}
        onClose={() => setCopyVisible(false)}
        title={t('attendance.rosterPage.copy.title')}
        size={480}
        centered
      >
        <div className="form-field">
          <p style={{ margin: 0 }}>
            <Trans
              i18nKey="attendance.rosterPage.copy.body"
              values={{ from: periodLabel(previousPeriod(period)), to: periodLabel(period) }}
              components={{ b: <strong /> }}
            />
          </p>
          {/* Said out loud, because this is the reason it is no longer the default. */}
          <p className="hint" style={{ marginBottom: 0 }}>
            <Trans i18nKey="attendance.rosterPage.copy.hint" components={{ b: <strong /> }} />
          </p>
        </div>

        <p className="hint">
          <strong>{t('attendance.roster.branch.copyOnly', { branch: autoBranchName })}</strong>{' '}
          {t('attendance.roster.generate.leaveRule')}
        </p>

        <OverwriteField
          value={copyOverwrite}
          onChange={setCopyOverwrite}
          disabled={saving}
        />

        <div className="form-actions">
          <Button
            variant="default"
            onClick={() => setCopyVisible(false)}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submitCopy()} disabled={saving}>
            {saving ? t('attendance.rosterPage.copy.running') : t('attendance.rosterPage.copy.submit')}
          </Button>
        </div>
      </Modal>

      <Modal
        opened={applyVisible}
        onClose={() => setApplyVisible(false)}
        title={t('attendance.rosterPage.apply.title')}
        size={480}
        centered
      >
        <div className="form-field">
          <p style={{ margin: 0 }}>
            <Trans
              i18nKey="attendance.rosterPage.apply.body"
              values={{ month: periodLabel(period) }}
              components={{ b: <strong /> }}
            />
          </p>
          <p className="hint" style={{ marginBottom: 0 }}>
            {t('attendance.rosterPage.apply.hint')}
          </p>
        </div>

        <p className="hint">
          <strong>{t('attendance.roster.branch.applyOnly', { branch: autoBranchName })}</strong>{' '}
          {t('attendance.roster.generate.leaveRule')}
        </p>

        <OverwriteField
          value={applyOverwrite}
          onChange={setApplyOverwrite}
          disabled={saving}
        />

        <div className="form-actions">
          <Button
            variant="default"
            onClick={() => setApplyVisible(false)}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submitApplyPatterns()} disabled={saving}>
            {saving ? t('attendance.rosterPage.apply.running') : t('attendance.rosterPage.apply.submit')}
          </Button>
        </div>
      </Modal>

      <Modal
        opened={rederiveVisible}
        onClose={() => setRederiveVisible(false)}
        title={t('attendance.roster.rederive.title', { month: periodLabel(period) })}
        size={480}
        centered
      >
        <div className="form-field">
          <p style={{ margin: 0 }}>
            {t('attendance.roster.rederive.body', { branch: autoBranchName, month: periodLabel(period) })}
          </p>
          <p className="hint" style={{ marginBottom: 0 }}>
            {t('attendance.roster.rederive.note')}
          </p>
        </div>

        <div className="form-actions">
          <Button
            variant="default"
            onClick={() => setRederiveVisible(false)}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submitRederive()} disabled={saving}>
            {saving ? t('attendance.roster.rederive.running') : t('attendance.roster.rederive.confirm')}
          </Button>
        </div>
      </Modal>

      <Modal
        opened={patternsVisible}
        onClose={() => setPatternsVisible(false)}
        title={t('attendance.rosterPage.patterns.title')}
        size={560}
        centered
      >
        <div className="form-field">
          <label className="form-label" htmlFor="roster-pattern-employee">
            {t('attendance.roster.auto.staff.name')}
          </label>
          <Select
            id="roster-pattern-employee"
            data={employees.map((employee) => ({
              value: String(employee.employeeId),
              label: employee.fullName,
            }))}
            value={patternEmployeeId != null ? String(patternEmployeeId) : null}
            onChange={(v) => {
              if (v != null) void loadPatterns(Number(v))
            }}
            placeholder={t('attendance.rosterPage.patterns.pickEmployee')}
            searchable
            allowDeselect={false}
            disabled={saving}
          />
          <div className="hint">{t('attendance.rosterPage.patterns.hint')}</div>
        </div>

        {patternsLoading ? (
          <div className="page-loading">
            <Loader size={32} />
          </div>
        ) : (
          patternEmployeeId != null &&
          patternRows.map((row, index) => (
            <div
              className="form-field"
              key={row.dayOfWeek}
              style={{
                display: 'grid',
                gridTemplateColumns: '96px 1fr 90px',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <span className="form-label" style={{ margin: 0 }}>
                {t(`common.weekday.${index + 1}`)}
              </span>
              <Select
                data={shifts.map((shift) => ({
                  value: String(shift.shiftId),
                  label: shift.name,
                }))}
                value={row.shiftId != null ? String(row.shiftId) : null}
                onChange={(v) =>
                  setPatternRows((rows) =>
                    rows.map((r) =>
                      r.dayOfWeek === row.dayOfWeek
                        ? { ...r, shiftId: v != null ? Number(v) : null }
                        : r,
                    ),
                  )
                }
                placeholder={t('attendance.rosterPage.patterns.noShift')}
                clearable
                disabled={saving || row.isRestDay}
              />
              <Checkbox
                label={t('attendance.roster.auto.sum.rest')}
                checked={row.isRestDay}
                onChange={(e) => {
                  const checked = e.currentTarget.checked
                  setPatternRows((rows) =>
                    rows.map((r) =>
                      r.dayOfWeek === row.dayOfWeek
                        ? {
                            ...r,
                            isRestDay: checked,
                            shiftId: checked ? null : r.shiftId,
                          }
                        : r,
                    ),
                  )
                }}
                disabled={saving}
              />
            </div>
          ))
        )}

        <div className="form-actions">
          <Button
            variant="default"
            onClick={() => setPatternsVisible(false)}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => void submitPatterns()}
            disabled={saving || patternEmployeeId == null}
          >
            {saving ? t('common.saving') : t('attendance.rosterPage.patterns.submit')}
          </Button>
        </div>
      </Modal>

      {canManage && autoBranchId != null && (
        <AutoRosterDrawer
          opened={autoOpen}
          onClose={() => setAutoOpen(false)}
          branchId={autoBranchId}
          branchName={autoBranchName}
          period={period}
          setup={setup}
          setupError={setupError}
          current={draft.request}
          busy={draft.busy === 'preview'}
          error={autoOpen ? draft.error : null}
          onPreview={(request) => void runPreview(request)}
          onStaffingSaved={(rows) => setSetup((current) => (current ? setupAfterStaffingSave(current, rows) : current))}
        />
      )}

      {/* Mounted only while open: each opening starts from the month and branch on screen. */}
      {canRebuild && rebuildOpen && (
        <RosterRebuildDrawer
          opened={rebuildOpen}
          onClose={() => setRebuildOpen(false)}
          period={period}
          branchId={branchFilter}
          branches={branches}
          shiftNames={new Map(shifts.map((s) => [s.shiftId, s.name]))}
          onDone={() => void load()}
        />
      )}
    </div>
  )
}
