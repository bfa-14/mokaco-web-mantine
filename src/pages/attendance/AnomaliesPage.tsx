import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { createColumnHelper, flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table'
import type { ColumnFiltersState, SortingState } from '@tanstack/react-table'
import { ActionIcon, Button, Group, Loader, Pagination, SegmentedControl, Select, Table, Textarea, TextInput } from '@mantine/core'
import { DateTimePicker } from '@mantine/dates'
import { notifications } from '@mantine/notifications'
import { IconCalendar, IconCheck, IconClockEdit, IconMinus, IconRefresh, IconSearch } from '@tabler/icons-react'
import { Modal } from '../../components/dialogs'
import { getErrorMessage } from '../../api/errorMessage'
import {
  dateTimeToPicker,
  secondsDateTimeFromPicker,
} from '../../components/date/pickerValue'
import { gridFilterFn, GridFilterRow } from '../../components/grid/GridFilterRow'
import { GridHeaderContent } from '../../components/grid/GridHeaderFilter'
import { PageHelp } from '../../components/PageHelp'
import { attendanceService } from '../../services/attendanceService'
import { branchesService } from '../../services/hrService'
import { useAuth } from '../../auth/useAuth'
import { t as tr } from '../../i18n/t'
import {
  PERMISSIONS,
  type AnomalyDecision,
  type AnomalyType,
  type AttendanceAnomaly,
  type PunchCheck,
} from '../../types/attendance'
import type { Branch } from '../../types/hr'
import { DateRangeField } from '../../components/DateRangeField'
import { bulkTargets, coversWholeMonth, sameRows } from './anomalyBulk'
import { companyToday, dayProgress } from './dayProgress'
import { DeviceQuarantineList } from './AnomalyExtraLists'
import { NotOnRosterSection } from './NotOnRosterPanel'
import { DayReportsQueue } from './DayReports'
import { currentPeriod, formatDayLabel, formatMinutes, formatTime, periodLabel, periodRange } from './attendanceFormat'
import { knownAnomalyNote, lateArrivalAsMissing, lateArrivalLeavesOutMissing, loneSide, loneSwapped, prefillTime } from './missingPunch'
import { dailyAttendanceLink } from './rosterRebuild'
import { rosterDayLink } from './rosterLink'
import { PunchCheckCard } from './PunchCheckCard'
import { PunchPlacementDialog } from './PunchPlacementDialog'
import type { PlacementAsk } from './PunchPlacementDialog'

/* ── words ── */

/* PunchCheck (script 131): "Check the punches" - decided with its own buttons, never in bulk. */
const TYPES: AnomalyType[] = ['LateArrival', 'EarlyDeparture', 'MissingPunch', 'HalfDayAbsence', 'PunchCheck']

/** The three worklists of this page. The two beside the anomalies are not rulings — they are days and punches the
    system could not place: a day worked that the roster does not know, a punch from a PIN that belongs to nobody. */
type PageView = 'anomalies' | 'unrostered' | 'reports' | 'devices'
const DECISIONS: AnomalyDecision[] = ['Excused', 'Deducted', 'Corrected']

/** The type as the words on screen. Unknown codes render as themselves rather than as a missing key. */
function typeText(type: string): string {
  return tr(`attendance.anomalies.type.${type}`, { defaultValue: type })
}

/** The decision as the words on screen; null is 'Undecided', the one value payroll is blocked on. */
function decisionText(decision: string | null): string {
  return tr(`attendance.anomalies.decision.${decision ?? 'Undecided'}`, {
    defaultValue: decision ?? 'Undecided',
  })
}

/** '2026-08-14T09:05:00' → '14/08/2026 09:05' — a decision's timestamp, in the app's day-first shape. */
function formatWhen(value: string | null): string {
  if (!value) return tr('common.dash')
  const [year, month, day] = value.slice(0, 10).split('-')
  return `${day}/${month}/${year} ${formatTime(value)}`
}

/**
 * Which punch a "Correct time" replaces. The API stores it on that side: a late arrival corrects
 * the In, an early departure the Out, a missing punch whichever side is missing - read from the one punch
 * and the shift (a night whose IN is missing has its one punch, the next morning's, stored as the IN).
 */
function correctedSide(row: AttendanceAnomaly): 'in' | 'out' {
  if (row.type === 'LateArrival') return 'in'
  if (row.type === 'EarlyDeparture') return 'out'
  return loneSide(row) ?? (row.punchIn == null ? 'in' : 'out')
}

/* ── small cells ── */

function TypeBadge({ type }: { type: AnomalyType }) {
  const tone =
    type === 'PunchCheck'
      ? 'badge--check'
      : type === 'LateArrival'
      ? 'badge--late'
      : type === 'EarlyDeparture'
        ? 'badge--early'
        : type === 'HalfDayAbsence'
          ? 'badge--halfday'
          : 'badge--missing'
  return <span className={`badge ${tone}`}>{typeText(type)}</span>
}

/**
 * The punch beside the shift time it is measured against — "07:10 · shift 07:00". The side the
 * anomaly is ABOUT is bold, so a reader scanning the In column sees at once which rows it explains.
 */
function PunchVsShift({
  punch,
  shift,
  flagged,
}: {
  punch: string | null
  shift: string | null
  flagged: boolean
}) {
  return (
    <span className="punch-vs-shift">
      <span className={flagged ? 'punch-vs-shift-flagged' : undefined}>{formatTime(punch)}</span>
      <span className="punch-vs-shift-shift">
        {shift ? tr('attendance.anomalies.shiftAt', { time: formatTime(shift) }) : tr('attendance.anomalies.noShift')}
      </span>
    </span>
  )
}

/* First strong isolate ... pop directional isolate: a note shown as written keeps its own direction inside the other
   language's text (an English note in the Arabic page had its full stop and its arrow moved by the right-to-left order). */
const FSI = '\u2068'
const PDI = '\u2069'

/**
 * A note on the anomaly in the words on screen: the server's known notes are translated (the roster rebuild's, and a
 * decision taken back because the punch or the shift changed - its earlier note read the same way); any other note is
 * shown as written, its direction isolated.
 */
function noteText(note: string): string {
  const known = knownAnomalyNote(note)
  if (!known) return `${FSI}${note}${PDI}`
  if (known.key === 'reopenedPunch' || known.key === 'reopenedShift') {
    const main = tr(`attendance.anomalies.note.${known.key}`, {
      decision: decisionText(known.decision),
      minutes: formatMinutes(known.minutes),
      side: tr(`attendance.anomalies.note.side.${known.side}`),
      from: known.from ?? tr('common.dash'),
      to: known.to ?? tr('common.dash'),
    })
    return known.earlier ? `${main} ${tr('attendance.anomalies.note.earlier', { note: noteText(known.earlier) })}` : main
  }
  return tr(`attendance.anomalies.note.${known.key}`, known)
}

/** The ruling, and under it who made it and when. Green means DECIDED, not "good for the employee". An undecided row
    shows its note under the badge, on two lines at most (the whole note in its tooltip and in the dialog): it is where the
    roster rebuild says why it left a row undecided. */
/** A punch check's minutes in words: held while undecided, counted after "It was worked", not counted after "Count the
    shift only". */
function checkMinutesKey(decision: AttendanceAnomaly['decision']): string {
  if (decision === 'Excused') return 'attendance.anomalies.countedMinutes'
  if (decision === 'Deducted') return 'attendance.anomalies.notCountedMinutes'
  return 'attendance.anomalies.heldMinutes'
}

function DecisionCell({ row }: { row: AttendanceAnomaly }) {
  if (!row.decision) {
    const note = row.note ? noteText(row.note) : null
    return (
      <span className="decision-cell">
        <span className="badge badge--muted">{decisionText(null)}</span>
        {note && (
          <span className="decision-note" title={note}>
            {note}
          </span>
        )}
      </span>
    )
  }
  const who = row.decidedBy ?? tr('attendance.anomalies.automatic')
  return (
    <span className="decision-cell" title={row.note ? noteText(row.note) : undefined}>
      <span className="badge badge--on">{decisionText(row.decision)}</span>
      <span className="decision-meta">
        {tr('attendance.anomalies.decidedLine', { who, when: formatWhen(row.decidedAt) })}
      </span>
    </span>
  )
}

/** The decision one row is being given, and the row it is about. `via`: the late arrival a missing punch's correction was
    opened from (a day whose one punch is its OUT: the "late" IN is the missing IN, see lateArrivalAsMissing). */
interface DecideTarget {
  row: AttendanceAnomaly
  mode: 'Excuse' | 'Deduct' | 'Correct'
  via?: AttendanceAnomaly
}

/* ── grid ── */

const columnHelper = createColumnHelper<AttendanceAnomaly>()

const PAGE_SIZES = ['15', '30', '50']

function AnomaliesGrid({
  rows,
  allRows,
  canCorrect,
  onDecide,
  onDecideCheck,
  onVisibleChange,
}: {
  rows: AttendanceAnomaly[]
  /** Every row read, whatever the type filter: a late arrival finds its day's missing punch here. */
  allRows: AttendanceAnomaly[]
  canCorrect: boolean
  onDecide: (target: DecideTarget) => void
  /** "Decide…" on a punch check: its own card (script 131). */
  onDecideCheck: (row: AttendanceAnomaly) => void
  /** The ids left by THIS list's own search and column filters (every page of them), and whether
      either is on. The page's bulk buttons act on exactly these rows - see anomalyBulk.ts. */
  onVisibleChange: (visibleIds: Set<number>, narrowed: boolean) => void
}) {
  const { t } = useTranslation()
  const [sorting, setSorting] = useState<SortingState>([])
  const [globalFilter, setGlobalFilter] = useState('')
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  /** The company's day (Beirut): today's open day is a shift in progress (dayProgress.ts). */
  const companyDay = companyToday()

  const columns = useMemo(
    () => [
      columnHelper.accessor('fullName', { header: t('attendance.anomalies.columns.employee') }),
      // The accessor stays the raw timestamp so the sort is chronological; the MATCH is against
      // the rendered date, because that is the string on screen to type at.
      columnHelper.accessor('workDate', {
        header: t('attendance.anomalies.columns.date'),
        cell: (info) => formatDayLabel(info.getValue()),
        meta: { filterText: formatDayLabel },
      }),
      columnHelper.accessor('type', {
        header: t('attendance.anomalies.columns.type'),
        // A missing punch on TODAY's open day is somebody still at work: said under the badge, so the
        // row is not corrected in a hurry. From tomorrow it is a missing punch like any other.
        cell: (info) => (
          <>
            <TypeBadge type={info.getValue()} />
            {info.getValue() === 'MissingPunch' &&
              info.row.original.decision == null &&
              dayProgress(info.row.original, companyDay) && (
                <div className="day-progress" title={t('attendance.daily.inProgressTitle')}>
                  {t('attendance.daily.dayInProgress')}
                </div>
              )}
            {/* A late arrival whose one punch is the day's OUT (a night whose IN punch is missing): its "lateness" is the
                missing IN, which its Correct time enters. */}
            {info.getValue() === 'LateArrival' && lateArrivalAsMissing(info.row.original, allRows) && (
              <div className="decision-note" title={t('attendance.anomalies.lateIsMissingInRow')}>
                {t('attendance.anomalies.lateIsMissingInRow')}
              </div>
            )}
          </>
        ),
        meta: { filterText: typeText, filterOptions: TYPES.map(typeText) },
      }),
      /* Zero for a missing punch is not "zero minutes late" — there is nothing to measure — so it
         prints as a dash. Sorting stays numeric on the raw value. */
      columnHelper.accessor('minutes', {
        header: t('attendance.anomalies.columns.minutes'),
        // A punch check's minutes are the overtime it holds until somebody decides (script 131); once decided, the same
        // minutes are counted ("It was worked", stored Excused) or not ("Count the shift only", stored Deducted).
        cell: (info) =>
          info.row.original.type === 'MissingPunch'
            ? t('common.dash')
            : info.row.original.type === 'PunchCheck'
              ? t(checkMinutesKey(info.row.original.decision), { minutes: formatMinutes(info.getValue()) })
              : formatMinutes(info.getValue()),
        meta: {
          filterText: (v, r) => (r.type === 'MissingPunch' ? '' : formatMinutes(v)),
          noHeaderFilter: true,
        },
      }),
      columnHelper.accessor('punchIn', {
        header: t('attendance.anomalies.columns.in'),
        cell: (info) => (
          <PunchVsShift
            punch={info.getValue()}
            shift={info.row.original.shiftStart}
            flagged={correctedSide(info.row.original) === 'in'}
          />
        ),
        meta: { filterText: formatTime, noHeaderFilter: true },
      }),
      columnHelper.accessor('punchOut', {
        header: t('attendance.anomalies.columns.out'),
        cell: (info) => (
          <PunchVsShift
            punch={info.getValue()}
            shift={info.row.original.shiftEnd}
            flagged={correctedSide(info.row.original) === 'out'}
          />
        ),
        meta: { filterText: formatTime, noHeaderFilter: true },
      }),
      columnHelper.accessor('branchName', {
        header: t('attendance.anomalies.columns.branch'),
        cell: (info) => info.getValue() ?? t('common.dash'),
        meta: { filterText: (v) => v ?? '' },
      }),
      columnHelper.accessor('decision', {
        header: t('attendance.anomalies.columns.decision'),
        cell: (info) => <DecisionCell row={info.row.original} />,
        meta: {
          filterText: (v, r) =>
            `${decisionText(v)} ${r.decidedBy ?? ''} ${formatWhen(r.decidedAt)}`.trim(),
          filterOptions: [decisionText(null), ...DECISIONS.map(decisionText)],
        },
      }),
      /* The column is ALWAYS rendered and only the BUTTONS are permission-gated: the page names
         minutes that will or will not be paid, and without a way to rule on them it is just a list
         of accusations. The rules, in words rather than greyed buttons:
           - a missing punch can only be corrected (there are no minutes to excuse or deduct);
           - Excused ↔ Deducted may be changed;
           - Corrected is final — the punch is on the day now. */
      columnHelper.display({
        id: 'actions',
        header: t('attendance.anomalies.columns.actions'),
        cell: (info) => {
          const row = info.row.original
          if (!canCorrect) {
            return <span className="hint">{t('attendance.anomalies.actions.needsPermission')}</span>
          }
          if (row.decision === 'Corrected') {
            return <span className="hint">{t('attendance.anomalies.actions.final')}</span>
          }
          // A punch check's only action: its card, with the choices its reasons allow - or, once decided, the decision
          // (the card has no second decision: a new punch withdraws it and the check is open again).
          if (row.type === 'PunchCheck') {
            return (
              <Button variant="subtle" size="compact-sm" leftSection={<IconCheck size={14} />} onClick={() => onDecideCheck(row)}>
                {t(row.decision ? 'attendance.anomalies.actions.seeCheck' : 'attendance.anomalies.actions.decideCheck')}
              </Button>
            )
          }
          const missing = row.type === 'MissingPunch'
          return (
            <Group gap={4} wrap="nowrap">
              {!missing && row.decision !== 'Excused' && (
                <Button
                  variant="subtle"
                  size="compact-sm"
                  leftSection={<IconCheck size={14} />}
                  onClick={() => onDecide({ row, mode: 'Excuse' })}
                >
                  {t('attendance.anomalies.actions.excuse')}
                </Button>
              )}
              {!missing && row.decision !== 'Deducted' && (
                <Button
                  variant="subtle"
                  size="compact-sm"
                  color="red"
                  leftSection={<IconMinus size={14} />}
                  onClick={() => onDecide({ row, mode: 'Deduct' })}
                >
                  {t('attendance.anomalies.actions.deduct')}
                </Button>
              )}
              <Button
                variant="subtle"
                size="compact-sm"
                leftSection={<IconClockEdit size={14} />}
                title={missing ? t('attendance.anomalies.actions.missingOnlyCorrect') : undefined}
                onClick={() => onDecide({ row, mode: 'Correct' })}
              >
                {t('attendance.anomalies.actions.correctTime')}
              </Button>
            </Group>
          )
        },
      }),
    ],
    [allRows, canCorrect, companyDay, onDecide, onDecideCheck, t],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, globalFilter, columnFilters },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    defaultColumn: { filterFn: gridFilterFn },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    enableMultiSort: true,
    initialState: { pagination: { pageSize: 15 } },
    // ONE ROW PER ANOMALY: a day with a late arrival AND an early departure is two rows sharing an
    // attendanceId, so the key has to be the anomaly's own id.
    getRowId: (r) => String(r.anomalyId),
  })

  // Tell the page what is left after the search box and the column filters. The filtered row model
  // keeps its identity until the rows or a filter change, so this runs on those changes only.
  const filteredRows = table.getFilteredRowModel().rows
  // Judged by the result, not by the look of the filter text: a search of spaces still filters.
  const narrowed = filteredRows.length !== rows.length
  useEffect(() => {
    onVisibleChange(new Set(filteredRows.map((row) => row.original.anomalyId)), narrowed)
  }, [filteredRows, narrowed, onVisibleChange])

  const pageCount = table.getPageCount()
  const pageIndex = table.getState().pagination.pageIndex
  const pageSize = table.getState().pagination.pageSize
  const total = table.getFilteredRowModel().rows.length

  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <Group justify="flex-end" p="xs">
        <TextInput
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.currentTarget.value)}
          placeholder={`${t('common.search')}…`}
          leftSection={<IconSearch size={14} />}
          w={240}
          size="xs"
        />
      </Group>

      <div className="table-scroll">
        <Table striped verticalSpacing="xs" fz="sm">
          <Table.Thead>
            {table.getHeaderGroups().map((hg) => (
              <Table.Tr key={hg.id}>
                {hg.headers.map((header) => (
                  <Table.Th
                    key={header.id}
                    style={{
                      cursor: header.column.getCanSort() ? 'pointer' : undefined,
                      whiteSpace: 'nowrap',
                      userSelect: 'none',
                    }}
                    onClick={header.column.getToggleSortingHandler()}
                  >
                    <GridHeaderContent header={header} table={table} />
                  </Table.Th>
                ))}
              </Table.Tr>
            ))}
            <GridFilterRow table={table} />
          </Table.Thead>
          <Table.Tbody>
            {table.getRowModel().rows.length === 0 ? (
              <Table.Tr>
                <Table.Td colSpan={columns.length}>
                  <div className="empty-hint" style={{ padding: 16 }}>
                    {t('attendance.anomalies.empty.noMatch')}
                  </div>
                </Table.Td>
              </Table.Tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <Table.Tr key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <Table.Td key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </Table>
      </div>

      <Group justify="space-between" p="xs">
        <span className="hint" style={{ margin: 0 }}>
          {total === 0 ? 0 : pageIndex * pageSize + 1}–
          {Math.min((pageIndex + 1) * pageSize, total)} of {total}
        </span>
        <Group gap="xs">
          <Select
            data={PAGE_SIZES}
            value={String(pageSize)}
            onChange={(v) => v && table.setPageSize(Number(v))}
            w={80}
            size="xs"
          />
          <Pagination
            value={pageIndex + 1}
            onChange={(p) => table.setPageIndex(p - 1)}
            total={Math.max(pageCount, 1)}
            size="sm"
          />
        </Group>
      </Group>
    </div>
  )
}

/* ── page ── */

/** The Decision filter's values. 'undecided' is the worklist and the default; the rest are for looking back. */
type DecisionFilter = 'undecided' | 'all' | AnomalyDecision

function parseDecisionFilter(value: string | null): DecisionFilter {
  if (value === 'all') return 'all'
  if (value && (DECISIONS as string[]).includes(value)) return value as AnomalyDecision
  return 'undecided'
}

function parseTypeFilter(value: string | null): AnomalyType | '' {
  return value && (TYPES as string[]).includes(value) ? (value as AnomalyType) : ''
}

export default function AnomaliesPage() {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  // Every button here moves what somebody is paid, so it is HR-only. Anyone else sees the list
  // (the route itself needs the same right) with the reason in place of the buttons.
  const canCorrect = hasPermission(PERMISSIONS.correct)

  /**
   * THE FILTERS LIVE IN THE URL.
   *
   * Payroll readiness links here with THIS month's range and "undecided", and landing on a different
   * month — or on decided rows — would read as "there is nothing to do", which is the most dangerous
   * thing this page could say. `from`/`to` are kept (older links carry them); the month control
   * writes a whole month into them, and the bulk actions act on the month of `from`.
   */
  const [searchParams, setSearchParams] = useSearchParams()
  const defaultRange = periodRange(currentPeriod())
  const from = searchParams.get('from') ?? defaultRange.from
  const to = searchParams.get('to') ?? defaultRange.to
  const month = from.slice(0, 7)
  const typeFilter = parseTypeFilter(searchParams.get('type'))
  const decisionFilter = parseDecisionFilter(searchParams.get('decision'))
  const branchId = Number(searchParams.get('branchId')) || null
  const viewParam = searchParams.get('view')
  const view: PageView =
    viewParam === 'unrostered' || viewParam === 'devices' || viewParam === 'reports' ? viewParam : 'anomalies'
  /** Bumped by the refresh button and after a PIN is mapped — the two side lists re-read on it. */
  const [extraReload, setExtraReload] = useState(0)

  function setParams(next: Record<string, string | null>) {
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current)
        for (const [key, value] of Object.entries(next)) {
          if (value == null || value === '') params.delete(key)
          else params.set(key, value)
        }
        return params
      },
      // Replace rather than push: changing a filter should not bury the page the user came from
      // under a dozen history entries.
      { replace: true },
    )
  }

  const [rows, setRows] = useState<AttendanceAnomaly[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  /** The punch checks' details of the same period, by anomaly id (their card's words). Failing costs the card, not the list. */
  const [checks, setChecks] = useState<Map<number, PunchCheck>>(() => new Map())
  const [checkRow, setCheckRow] = useState<AttendanceAnomaly | null>(null)
  const [placement, setPlacement] = useState<PlacementAsk | null>(null)
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // The API filters by range, branch and "undecided only"; type and a specific decision are
  // narrowed here, on the same list, so switching between them costs no round trip.
  const onlyUndecided = decisionFilter === 'undecided'

  const load = useCallback(async () => {
    attendanceService
      .getPunchChecks(from, to, branchId)
      .then((list) => setChecks(new Map(list.map((c) => [c.anomalyId, c]))))
      .catch(() => setChecks(new Map()))
    try {
      setRows(await attendanceService.getAnomalies(from, to, onlyUndecided, branchId))
      setError(null)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [from, to, onlyUndecided, branchId])

  useEffect(() => {
    let cancelled = false
    async function initialLoad() {
      // Changing the filters must show the spinner, not leave the PREVIOUS filters' rows on
      // screen: stale rows read as "these are still undecided" and invite a second ruling.
      setLoading(true)
      // The punch checks' details beside the list (script 131): their card's words. A failure costs the card only.
      attendanceService
        .getPunchChecks(from, to, branchId)
        .then((list) => {
          if (!cancelled) setChecks(new Map(list.map((c) => [c.anomalyId, c])))
        })
        .catch(() => {
          if (!cancelled) setChecks(new Map())
        })
      try {
        const data = await attendanceService.getAnomalies(from, to, onlyUndecided, branchId)
        if (!cancelled) {
          setRows(data)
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
  }, [from, to, onlyUndecided, branchId])

  useEffect(() => {
    // The branch list is a filter, not a fact about the month: failing to load it costs the
    // dropdown, never the page.
    branchesService
      .getAll()
      .then(setBranches)
      .catch(() => setBranches([]))
  }, [])

  function refresh() {
    setExtraReload((n) => n + 1)
    setLoading(true)
    void load()
  }

  const shown = useMemo(
    () =>
      rows.filter(
        (row) =>
          (!typeFilter || row.type === typeFilter) &&
          (decisionFilter === 'undecided'
            ? row.decision == null
            : decisionFilter === 'all' || row.decision === decisionFilter),
      ),
    [rows, typeFilter, decisionFilter],
  )

  /* The bulk buttons act on the UNDECIDED rows on screen: what the filters above leave AND what the
     list's own search and column filters leave (anomalyBulk.ts). A missing punch has no minutes to
     excuse or deduct and is skipped — counted and said, never silently. */
  const [listVisible, setListVisible] = useState<{ ids: Set<number>; narrowed: boolean } | null>(null)
  const onListVisible = useCallback(
    (ids: Set<number>, narrowed: boolean) => setListVisible({ ids, narrowed }),
    [],
  )
  const listNarrowed = listVisible?.narrowed ?? false
  const { rows: bulkRows, skipped: bulkSkipped, checks: bulkChecks } = useMemo(
    () => bulkTargets(shown, listVisible?.ids ?? null),
    [shown, listVisible],
  )

  /* ── one row ── */

  const [target, setTarget] = useState<DecideTarget | null>(null)
  const [note, setNote] = useState('')
  const [correctedTime, setCorrectedTime] = useState<string | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /**
   * "Correct time" opens prefilled with the punch it replaces — the late In, the early Out — so HR
   * edits the one time that is wrong. A MISSING side has no punch to start from, so it opens on the
   * shift time for that side: the most likely answer, and one that is on the work date.
   */
  const openDecide = useCallback((opened: DecideTarget) => {
    /* "Correct time" on a late arrival whose one punch is the day's OUT opens the day's missing punch: the time entered is
       the IN, the punch the OUT (the server rules it the same way, script 125). */
    const asMissing = opened.mode === 'Correct' ? lateArrivalAsMissing(opened.row, rows) : null
    const next: DecideTarget = asMissing ? { row: asMissing, mode: 'Correct', via: opened.row } : opened
    const { row } = next
    const side = correctedSide(row)
    setTarget(next)
    setNote('')
    setCorrectedTime(
      row.type === 'MissingPunch'
        ? prefillTime(row, side)
        : side === 'in'
          ? (row.punchIn ?? row.shiftStart)
          : (row.punchOut ?? row.shiftEnd),
    )
    setDialogError(null)
  }, [rows])

  function closeDecide() {
    if (saving) return
    setTarget(null)
  }

  async function submitDecision() {
    if (!target) return
    const { row, mode } = target

    if (mode === 'Correct' && !correctedTime) {
      setDialogError(t('attendance.anomalies.dialog.correctedTimeRequired'))
      return
    }

    setSaving(true)
    setDialogError(null)
    try {
      const result = await attendanceService.decideAnomaly(row.anomalyId, {
        decision: mode,
        correctedTime: mode === 'Correct' ? correctedTime : null,
        note: note.trim() || null,
      })
      const decided: AnomalyDecision =
        mode === 'Excuse' ? 'Excused' : mode === 'Deduct' ? 'Deducted' : 'Corrected'
      notifications.show({
        message: t(`attendance.anomalies.saved.${decided}`, {
          name: row.fullName,
          date: formatDayLabel(row.workDate),
          minutes: formatMinutes(row.minutes),
          worked: formatMinutes(result.workedMinutes),
        }),
        color: 'green',
        autoClose: 4000,
      })
      setTarget(null)
      // Reload rather than patch: the decider's NAME comes only from the list, and a re-derived day
      // may have changed other rows of the same day.
      await load()
    } catch (err) {
      // The procedure's own sentence ("A missing punch can only be corrected", "the corrected time
      // must fall on the work date") is the message; it stays in the dialog where the fix is.
      setDialogError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  /* ── every row shown ── */

  const [bulkMode, setBulkMode] = useState<'Excuse' | 'Deduct' | null>(null)
  const [bulkNote, setBulkNote] = useState('')
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [bulkSaving, setBulkSaving] = useState(false)

  function openBulk(mode: 'Excuse' | 'Deduct') {
    setBulkMode(mode)
    setBulkNote('')
    setBulkError(null)
  }

  /**
   * The month's bulk endpoint covers exactly "every undecided late/early of the month, optionally
   * of one branch". When the rows on screen ARE that set — a whole month, no type narrowing — one
   * call does it. With a type filter or a partial range, the set on screen is smaller than the
   * endpoint's, so each row is decided on its own; the words on the button promised the rows shown.
   */
  const monthRange = periodRange(month)
  const bulkViaMonthEndpoint = coversWholeMonth({
    typeFilter,
    listNarrowed,
    from,
    to,
    monthFrom: monthRange.from,
    monthTo: monthRange.to,
  })

  async function submitBulk() {
    if (!bulkMode) return
    setBulkSaving(true)
    setBulkError(null)
    const noteValue = bulkNote.trim() || null
    try {
      let decided = 0
      let skipped = bulkSkipped
      if (bulkViaMonthEndpoint) {
        // The month's one call decides whatever is undecided in the database AT THAT MOMENT. This page
        // does not refresh by itself, so the list is read again first: when it no longer holds exactly
        // the rows on screen, nothing is decided and the reader is shown the list as it is now.
        const fresh = await attendanceService.getAnomalies(from, to, onlyUndecided, branchId)
        const now = bulkTargets(
          fresh.filter(
            (row) =>
              (!typeFilter || row.type === typeFilter) &&
              (decisionFilter === 'undecided' ? row.decision == null : decisionFilter === 'all' || row.decision === decisionFilter),
          ),
          null,
        )
        if (!sameRows(now.rows, bulkRows)) {
          setRows(fresh)
          setBulkError(t('attendance.anomalies.bulk.changed'))
          return
        }
        const result = await attendanceService.decideAllAnomalies({
          month,
          branchId,
          decision: bulkMode,
          note: noteValue,
        })
        decided = result.decided
        skipped = result.skipped
      } else {
        let failed = 0
        let firstError: string | null = null
        for (const row of bulkRows) {
          try {
            await attendanceService.decideAnomaly(row.anomalyId, { decision: bulkMode, note: noteValue })
            decided++
          } catch (err) {
            failed++
            firstError ??= getErrorMessage(err)
          }
        }
        if (failed > 0) {
          // Some went through: say how many, keep the dialog open with the reason, and let the
          // reload show which rows are still undecided.
          setBulkError(
            t('attendance.anomalies.bulk.partial', { decided, failed, error: firstError ?? '' }),
          )
          await load()
          return
        }
      }
      notifications.show({
        message:
          t('attendance.anomalies.bulk.done', {
            decided,
            skipped: skipped > 0 ? t('attendance.anomalies.bulk.doneSkipped', { count: skipped }) : '',
          }) + (bulkChecks > 0 ? t('attendance.anomalies.bulk.doneChecks', { count: bulkChecks }) : ''),
        color: 'green',
        autoClose: 5000,
      })
      setBulkMode(null)
      await load()
    } catch (err) {
      setBulkError(getErrorMessage(err))
    } finally {
      setBulkSaving(false)
    }
  }

  /* ── render ── */

  const branchName = branchId ? (branches.find((b) => b.branchId === branchId)?.name ?? null) : null
  const branchSuffix = branchName ? t('attendance.anomalies.empty.forBranch', { branch: branchName }) : ''

  const side = target ? correctedSide(target.row) : 'in'

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('attendance.anomalies.title')}</h1>
          <p className="page-subtitle">{t('attendance.anomalies.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          {/* The month-end ruling, one click for the lot. Disabled — with the reason on hover —
              when nothing on screen is undecided, rather than hidden: an HR user who cannot find
              the button assumes it does not exist. */}
          {canCorrect && view === 'anomalies' && (
            <>
              <Button
                variant="default"
                leftSection={<IconCheck size={16} />}
                disabled={loading || bulkRows.length === 0}
                title={bulkRows.length === 0 ? t('attendance.anomalies.toolbar.nothingToDecide') : undefined}
                onClick={() => openBulk('Excuse')}
              >
                {t('attendance.anomalies.toolbar.decideAllExcuse')}
              </Button>
              <Button
                variant="default"
                color="red"
                leftSection={<IconMinus size={16} />}
                disabled={loading || bulkRows.length === 0}
                title={bulkRows.length === 0 ? t('attendance.anomalies.toolbar.nothingToDecide') : undefined}
                onClick={() => openBulk('Deduct')}
              >
                {t('attendance.anomalies.toolbar.decideAllDeduct')}
              </Button>
            </>
          )}
          <ActionIcon
            variant="default"
            size="lg"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            onClick={refresh}
          >
            <IconRefresh size={18} />
          </ActionIcon>
        </div>
      </div>

      <SegmentedControl
        mb="md"
        value={view}
        onChange={(v) => setParams({ view: v === 'anomalies' ? null : v })}
        data={[
          { value: 'anomalies', label: t('attendance.anomalies.views.anomalies') },
          { value: 'unrostered', label: t('attendance.anomalies.views.unrostered') },
          { value: 'reports', label: t('attendance.dayReport.tab') },
          { value: 'devices', label: t('attendance.anomalies.views.devices') },
        ]}
      />

      {view === 'anomalies' ? (
        <>
          <PageHelp>{t('attendance.anomalies.help')}</PageHelp>
          <p className="hint">
            <Trans i18nKey="attendance.anomalies.blockNote" components={{ strong: <strong /> }} />
          </p>
        </>
      ) : (
        <PageHelp>
          {t(
            view === 'unrostered'
              ? 'attendance.unrostered.help'
              : view === 'reports'
                ? 'attendance.dayReport.help'
                : 'attendance.quarantine.help',
          )}
        </PageHelp>
      )}

      <div className="filter-bar">
        <div className="filter-field" style={view === 'devices' ? { display: 'none' } : undefined}>
          <span className="filter-field-label">{t('common.period')}</span>
          {/* A RANGE, like every other attendance list — "This month" / "Last month" are one click in its shortcuts.
              Not clearable (the endpoint takes a range); the X goes back to this month. The bulk ruling still acts on
              the month of `from`, and only goes through the month endpoint while the range IS that whole month. */}
          <DateRangeField
            id="anomaly-period"
            w={230}
            from={from}
            to={to}
            defaultFrom={defaultRange.from}
            defaultTo={defaultRange.to}
            onChange={(nextFrom, nextTo) => {
              if (nextFrom && nextTo) setParams({ from: nextFrom, to: nextTo })
            }}
          />
        </div>
        <div className="filter-field" style={view !== 'anomalies' ? { display: 'none' } : undefined}>
          <span className="filter-field-label">{t('attendance.anomalies.filters.type')}</span>
          <Select
            data={[
              { value: 'all', label: t('attendance.anomalies.filters.allTypes') },
              ...TYPES.map((type) => ({ value: type, label: typeText(type) })),
            ]}
            value={typeFilter || 'all'}
            allowDeselect={false}
            onChange={(v) => setParams({ type: v === 'all' ? null : v })}
          />
        </div>
        <div className="filter-field" style={view !== 'anomalies' ? { display: 'none' } : undefined}>
          <span className="filter-field-label">{t('attendance.anomalies.filters.decision')}</span>
          <Select
            data={[
              { value: 'undecided', label: t('attendance.anomalies.filters.undecidedOnly') },
              { value: 'all', label: t('attendance.anomalies.filters.allDecisions') },
              ...DECISIONS.map((decision) => ({ value: decision, label: decisionText(decision) })),
            ]}
            value={decisionFilter}
            allowDeselect={false}
            onChange={(v) => setParams({ decision: v === 'undecided' ? null : v })}
          />
        </div>
        <div className="filter-field">
          <span className="filter-field-label">{t('attendance.anomalies.filters.branch')}</span>
          <Select
            data={[
              { value: 'all', label: t('attendance.anomalies.filters.allBranches') },
              ...branches
                .filter((b) => b.isActive || b.branchId === branchId)
                .map((b) => ({ value: String(b.branchId), label: b.name })),
            ]}
            value={branchId ? String(branchId) : 'all'}
            allowDeselect={false}
            onChange={(v) => setParams({ branchId: v === 'all' ? null : v })}
          />
        </div>
      </div>

      {view === 'anomalies' && error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      {view === 'reports' ? (
        <DayReportsQueue />
      ) : view === 'unrostered' ? (
        <NotOnRosterSection from={from} to={to} branchId={branchId} reloadKey={extraReload} />
      ) : view === 'devices' ? (
        /* A mapped PIN replays its punches, which can raise or clear anomalies — the first view is re-read too. */
        <DeviceQuarantineList branchId={branchId} reloadKey={extraReload} onMapped={() => void load()} />
      ) : loading ? (
        <div className="page-loading">
          <Loader size={40} />
        </div>
      ) : shown.length === 0 ? (
        <div className="card">
          {/* Two different empty states, because "nothing undecided" and "nothing at all" are
              different claims — the first is the good news HR is after, the second is worth a
              second look at the month. */}
          <div className="empty-hint">
            <div className="empty-hint-main">
              {t(
                onlyUndecided
                  ? 'attendance.anomalies.empty.undecidedTitle'
                  : 'attendance.anomalies.empty.allTitle',
                { month: periodLabel(month) },
              )}
            </div>
            {t(
              onlyUndecided
                ? 'attendance.anomalies.empty.undecidedText'
                : 'attendance.anomalies.empty.allText',
              { branch: branchSuffix },
            )}
          </div>
        </div>
      ) : (
        <AnomaliesGrid
          rows={shown}
          allRows={rows}
          canCorrect={canCorrect}
          onDecide={openDecide}
          onDecideCheck={setCheckRow}
          onVisibleChange={onListVisible}
        />
      )}

      {/* "CHECK THE PUNCHES" (script 131): its card, with the choices its reasons allow. A placement opens its preview;
          "Enter the real times" and "Open the roster" go to the day on Daily attendance and on the roster. */}
      {checkRow && (
        <Modal
          opened
          onClose={() => setCheckRow(null)}
          title={t('attendance.anomalies.checkDialogTitle', { name: checkRow.fullName, date: formatDayLabel(checkRow.workDate) })}
          size={620}
          centered
        >
          {checks.get(checkRow.anomalyId) ? (
            <PunchCheckCard
              check={checks.get(checkRow.anomalyId) as PunchCheck}
              canCorrect={canCorrect}
              onDecided={async () => {
                setCheckRow(null)
                await load()
              }}
              onPlace={(ask) => {
                setCheckRow(null)
                setPlacement(ask)
              }}
              onEnterTimes={() => navigate(dailyAttendanceLink(checkRow.workDate, checkRow.employeeId))}
              onOpenRoster={() =>
                navigate(rosterDayLink({ employeeId: checkRow.employeeId, workDate: checkRow.workDate, branchId: checkRow.branchId }))
              }
            />
          ) : (
            <p className="hint">
              {t('attendance.punchCheck.notFound')}{' '}
              <Link to={dailyAttendanceLink(checkRow.workDate, checkRow.employeeId)}>{t('attendance.anomalies.dialog.openDaily')}</Link>
            </p>
          )}
        </Modal>
      )}
      {placement && (
        <PunchPlacementDialog
          key={JSON.stringify(placement)}
          ask={placement}
          onClose={() => setPlacement(null)}
          onDone={load}
          onAsk={setPlacement}
        />
      )}

      {/* ONE ROW. Mounted only once `target` exists, so the title needs no fallback. The same
          dialog carries all three rulings: what is on record (punches beside shift times) at the
          top, then the ruling's effect in words, then — for Correct time — the one time to enter. */}
      {target && (
        <Modal
          opened
          onClose={closeDecide}
          title={t(`attendance.anomalies.dialog.title${target.mode}`, {
            name: target.row.fullName,
            date: formatDayLabel(target.row.workDate),
          })}
          size={480}
          centered
          closeOnClickOutside={!saving}
        >
          <div>
            <div className="card" style={{ marginBottom: 14 }}>
              <div className="empty-hint-main">
                <TypeBadge type={target.row.type} />{' '}
                {target.row.type !== 'MissingPunch' && formatMinutes(target.row.minutes)}
              </div>
              <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                {target.mode === 'Excuse' &&
                  t('attendance.anomalies.dialog.excuseEffect', { minutes: formatMinutes(target.row.minutes) })}
                {target.mode === 'Deduct' &&
                  t('attendance.anomalies.dialog.deductEffect', { minutes: formatMinutes(target.row.minutes) })}
                {target.mode === 'Correct' &&
                  t(side === 'in' ? 'attendance.anomalies.dialog.correctEffectIn' : 'attendance.anomalies.dialog.correctEffectOut')}
              </p>
              {target.mode === 'Correct' && target.row.type === 'MissingPunch' && loneSwapped(target.row) && (
                <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                  {t(side === 'in' ? 'attendance.missingPunch.loneIsOut' : 'attendance.missingPunch.loneIsIn', {
                    time: formatTime(target.row.punchIn ?? target.row.punchOut),
                  })}
                </p>
              )}
              {/* A late IN on a day whose out is missing too: correcting the IN alone leaves the day with no time out. */}
              {target.mode === 'Correct' && lateArrivalLeavesOutMissing(target.row, rows) && (
                <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                  {t('attendance.anomalies.dialog.outAlsoMissing')}
                </p>
              )}
              {/* Opened from the late arrival: say that it is settled by the same time. */}
              {target.via && (
                <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                  {t('attendance.anomalies.dialog.lateIsMissingIn', { late: formatMinutes(target.via.minutes) })}
                </p>
              )}
              {/* The note on record (the roster rebuild says here why it left a late arrival undecided). */}
              {[target.via?.note, target.row.note]
                .filter((n, i, all): n is string => !!n && all.indexOf(n) === i)
                .map((n) => (
                  <p key={n} className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                    {t('attendance.anomalies.dialog.noteOnRecord', { note: noteText(n) })}
                  </p>
                ))}
            </div>

            {/* Re-ruling is allowed between Excused and Deducted; say that a ruling is being
                replaced, and that Correct is the one that cannot be. */}
            {target.row.decision && (
              <p className="hint">
                {t('attendance.anomalies.dialog.reDecide', { decision: decisionText(target.row.decision) })}
              </p>
            )}

            <div className="diff-col">
              <div className="diff-title">{t('attendance.anomalies.dialog.onRecord')}</div>
              <div className="diff-line">
                <span className="diff-line-label">{t('attendance.anomalies.dialog.shiftStart')}</span>
                <span>{formatTime(target.row.shiftStart)}</span>
              </div>
              <div className="diff-line">
                <span className="diff-line-label">{t('attendance.anomalies.dialog.punchIn')}</span>
                <span className={side === 'in' ? 'punch-vs-shift-flagged' : undefined}>
                  {formatTime(target.row.punchIn)}
                </span>
              </div>
              <div className="diff-line">
                <span className="diff-line-label">{t('attendance.anomalies.dialog.shiftEnd')}</span>
                <span>{formatTime(target.row.shiftEnd)}</span>
              </div>
              <div className="diff-line">
                <span className="diff-line-label">{t('attendance.anomalies.dialog.punchOut')}</span>
                <span className={side === 'out' ? 'punch-vs-shift-flagged' : undefined}>
                  {formatTime(target.row.punchOut)}
                </span>
              </div>
            </div>

            {target.mode === 'Correct' && (
              <div className="form-field">
                <label className="form-label">
                  {t(side === 'in' ? 'attendance.anomalies.dialog.correctedIn' : 'attendance.anomalies.dialog.correctedOut')}
                </label>
                {/* Not clearable: a correction IS a time. The state keeps the API's
                    'yyyy-MM-ddTHH:mm:ss' shape through the shared adapters. */}
                <DateTimePicker
                  valueFormat="DD/MM/YYYY HH:mm"
                  leftSection={<IconCalendar size={14} />}
                  value={dateTimeToPicker(correctedTime)}
                  disabled={saving}
                  onChange={(v) => {
                    setCorrectedTime(secondsDateTimeFromPicker(v))
                    if (dialogError) setDialogError(null)
                  }}
                />
                <span className="hint">{t('attendance.anomalies.dialog.correctedTimeHint')}</span>
                {/* A missing punch on a day with no shift (a rest day's lone punch: the end of the night before, the 1st's
                    from last month's last night): a time after the punch makes it a worked day. */}
                {target.row.type === 'MissingPunch' && !target.row.shiftStart && !target.row.shiftEnd && (
                  <span className="hint">
                    {t('attendance.anomalies.dialog.noShiftLone')}{' '}
                    <Link to={dailyAttendanceLink(target.row.workDate, target.row.employeeId)}>
                      {t('attendance.anomalies.dialog.openDaily')}
                    </Link>
                  </span>
                )}
              </div>
            )}

            <div className="form-field">
              <label className="form-label">{t('attendance.anomalies.dialog.note')}</label>
              <Textarea
                minRows={2}
                placeholder={t('attendance.anomalies.dialog.notePlaceholder')}
                value={note}
                disabled={saving}
                onChange={(e) => setNote(e.currentTarget.value)}
              />
            </div>

            {dialogError && (
              <div className="alert alert--error" role="alert">
                {dialogError}
              </div>
            )}

            <div className="form-actions">
              <Button variant="default" onClick={closeDecide} disabled={saving}>
                {t('common.cancel')}
              </Button>
              <Button
                color={target.mode === 'Deduct' ? 'red' : undefined}
                onClick={() => void submitDecision()}
                loading={saving}
                disabled={saving}
              >
                {t(`attendance.anomalies.dialog.confirm${target.mode}`)}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* EVERY ROW SHOWN. The confirmation names the scope (month, branch), the count, what is
          skipped and why, and the effect — a month's pay changes on this click. */}
      {bulkMode && (
        <Modal
          opened
          onClose={() => !bulkSaving && setBulkMode(null)}
          title={t(`attendance.anomalies.bulk.title${bulkMode}`)}
          size={480}
          centered
          closeOnClickOutside={!bulkSaving}
        >
          <div>
            <div className="card" style={{ marginBottom: 14 }}>
              <div className="empty-hint-main">
                {t('attendance.anomalies.bulk.scope', {
                  month: periodLabel(month),
                  branch: branchName ? t('attendance.anomalies.bulk.branchScope', { branch: branchName }) : '',
                  count: bulkRows.length,
                })}
              </div>
              <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                {t(bulkMode === 'Excuse' ? 'attendance.anomalies.bulk.excuseEffect' : 'attendance.anomalies.bulk.deductEffect')}
                {bulkSkipped > 0 && <> {t('attendance.anomalies.bulk.skipped', { count: bulkSkipped })}</>}
                {bulkChecks > 0 && <>{t('attendance.anomalies.bulk.doneChecks', { count: bulkChecks })}</>}
              </p>
              {/* Said in the dialog, because the search box is out of sight behind it. */}
              {listNarrowed && (
                <p className="hint" style={{ marginTop: 6, marginBottom: 0 }}>
                  {t('attendance.anomalies.bulk.narrowed')}
                </p>
              )}
            </div>

            <div className="form-field">
              <label className="form-label">{t('attendance.anomalies.bulk.note')}</label>
              <Textarea
                minRows={2}
                placeholder={t('attendance.anomalies.bulk.notePlaceholder')}
                value={bulkNote}
                disabled={bulkSaving}
                onChange={(e) => setBulkNote(e.currentTarget.value)}
              />
            </div>

            {bulkError && (
              <div className="alert alert--error" role="alert">
                {bulkError}
              </div>
            )}

            <div className="form-actions">
              <Button variant="default" onClick={() => setBulkMode(null)} disabled={bulkSaving}>
                {t('common.cancel')}
              </Button>
              <Button
                color={bulkMode === 'Deduct' ? 'red' : undefined}
                onClick={() => void submitBulk()}
                loading={bulkSaving}
                disabled={bulkSaving}
              >
                {t(`attendance.anomalies.bulk.confirm${bulkMode}`, { count: bulkRows.length })}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
