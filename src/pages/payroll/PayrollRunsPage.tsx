/* src/pages/payroll/PayrollRunsPage.tsx */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { createColumnHelper, flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table'
import type { ColumnFiltersState, SortingState } from '@tanstack/react-table'
import { ActionIcon, Button, Group, Pagination, Radio, Select, Table, Textarea } from '@mantine/core'
import { MonthPickerInput } from '@mantine/dates'
import { notifications } from '@mantine/notifications'
import { IconCalendar, IconClock, IconPlus, IconRefresh } from '@tabler/icons-react'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { monthFromPicker, monthToPicker } from '../../components/date/pickerValue'
import { gridFilterFn, GridFilterRow, optionsFrom } from '../../components/grid/GridFilterRow'
import { PageHelp } from '../../components/PageHelp'
import { GridHeaderContent } from '../../components/grid/GridHeaderFilter'
import { useLive } from '../../live/useLive'
import { useLiveEnabled } from '../../live/useLiveSettings'
import { payrollRunsService } from '../../services/payrollService'
import { sisSendsService } from '../../services/sisService'
import { exitPermissionsService } from '../../services/workflowService'
import { dateTime } from '../workflow/workflowFormat'
import { leaveTypesService } from '../../services/hrService'
import type { AttendanceReadiness, PayBasis, PayrollRunListItem, PayrollRunType } from '../../types/payroll'
import type { LeaveType } from '../../types/hr'
import { payrollError } from './payrollChangeUi'
import { sisNotPostedRunIds } from './sisSendRules'
import './payroll.css'

const EMPTY_RUNS: PayrollRunListItem[] = []
const fmt = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function currentPeriod(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/**
 * The two kinds of run, as the picker offers them.
 *
 * Module-level so the radio group's dataSource is referentially stable — a fresh array on every
 * render would rebuild the widget whenever anything else in the panel changed.
 */
const RUN_TYPES: { value: PayrollRunType; textKey: string }[] = [
  { value: 'Primary', textKey: 'payroll.runType.Primary' },
  { value: 'Supplemental', textKey: 'payroll.runType.SupplementalLong' },
]


/** Today in Beirut as yyyy-MM-dd — the same "today" the API's readiness gate counts up to. */
function beirutToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut' }).format(new Date())
}
/**
 * Each readiness count links to the page where it gets fixed. The link is built FROM the readiness
 * row, so a count can carry its own period into the page it opens: "3 undecided anomalies" must land
 * on THIS month's undecided rows, not on whatever month that page defaults to.
 */
const READINESS_ITEMS: {
  /** Also its words: payroll.runs.ready.<key>. */
  key: keyof AttendanceReadiness
  to: (ready: AttendanceReadiness) => string
}[] = [
  { key: 'unprocessedPunches', to: () => '/attendance/import' },
  { key: 'unresolvedPinPunches', to: () => '/attendance/unresolved' },
  { key: 'openAnomalies', to: (r) => `/attendance/anomalies${periodQuery(r)}` },
  { key: 'pendingCorrections', to: () => '/attendance/corrections' },
  { key: 'rosteredDaysWithNoRecord', to: () => '/attendance/daily' },
  { key: 'undecidedExitVariances', to: () => '/attendance/exit-variances' },
  { key: 'undecidedAnomalies', to: (r) => `/attendance/anomalies${periodQuery(r)}&decision=undecided` },
]

/** The readiness period as the `?from&to` the Anomalies page reads. */
function periodQuery(ready: AttendanceReadiness): string {
  return `?from=${encodeURIComponent(ready.periodStart.slice(0, 10))}&to=${encodeURIComponent(ready.periodEnd.slice(0, 10))}`
}

const columnHelper = createColumnHelper<PayrollRunListItem>()
const PAGE_SIZES = ['12', '24', '48']

/**
 * PAYROLL RUNS — the month list, and the one gate that matters before a run exists:
 * attendance readiness. The Create button is not disabled by policy hidden in the UI;
 * it is disabled by six visible counts, each a link to the page that clears it.
 */
export default function PayrollRunsPage() {
  const navigate = useNavigate()
  /* PAYROLL_VIEW OPENS THIS PAGE; CREATING A RUN IS PAYROLL_RUN. The two used to be one code, so
     anybody who needed to read a month's figures was also trusted to start payroll for it. The list
     below stays fully readable without the write trust — only the acts disappear. */
  const { hasPermission } = useAuth()
  const { t } = useTranslation()
  const canRun = hasPermission(PERMISSION.PAYROLL_RUN)
  /* SCRIPT 128: a primary run created on FULL SALARY needs PAYROLL_BASIS_SET (the server checks it again) and a
     reason the Owner reads; attendance that is not ready does not stop it. */
  const canBasis = hasPermission(PERMISSION.PAYROLL_BASIS_SET)
  /* Posting converted exit-permission time as leave is POST /api/exit-permissions/post-leave, which is
     ATTENDANCE_MANAGE — not a payroll code (QA3 WEB-14). Offered on the code that endpoint checks, so the
     button appears exactly where pressing it works. */
  const canPostExitLeave = hasPermission(PERMISSION.ATTENDANCE_MANAGE)
  /* SCRIPT 133: an approved run that is not posted to SIS says so here. The list itself does not carry it; Settings >
     SIS link's summary does, and reading it needs SIS_LINK_ADMIN (the Owner and the Admin hold every code). */
  const canSis = hasPermission(PERMISSION.SIS_LINK_ADMIN)
  const [runs, setRuns] = useState<PayrollRunListItem[]>(EMPTY_RUNS)
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [period, setPeriod] = useState<string>(currentPeriod())
  const [runType, setRunType] = useState<PayrollRunType>('Primary')
  const [notes, setNotes] = useState('')
  const [payBasis, setPayBasis] = useState<PayBasis>('Attendance')
  const [basisReason, setBasisReason] = useState('')
  const [readiness, setReadiness] = useState<{ key: string; data: AttendanceReadiness } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [sorting, setSorting] = useState<SortingState>([])
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  const [sisNotPosted, setSisNotPosted] = useState<Set<number>>(() => new Set())
  const [sisReads, setSisReads] = useState(0)

  /* ── period close: posting converted exit-permission minutes as leave ── */
  const [closeOpen, setCloseOpen] = useState(false)
  const [closePeriod, setClosePeriod] = useState<string>(currentPeriod())
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([])
  const [closeLeaveTypeId, setCloseLeaveTypeId] = useState<number | null>(null)
  const [posting, setPosting] = useState(false)

  const refresh = useCallback(() => {
    setLoading(true)
    payrollRunsService
      .getList()
      .then(setRuns)
      .catch((e) => setError(getErrorMessage(e)))
      .finally(() => setLoading(false))
  }, [])
  // The FIRST load is its own effect rather than a call to `refresh`, because refresh opens with a
  // synchronous setLoading(true) — a cascading render when it happens in an effect body, and
  // redundant besides: `loading` already starts true. Here every setState is inside a promise
  // callback, which is the shape the rule is asking for.
  useEffect(() => {
    let cancelled = false
    payrollRunsService
      .getList()
      .then((r) => { if (!cancelled) setRuns(r) })
      .catch((e) => { if (!cancelled) setError(getErrorMessage(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  // LIVE: a run created, generated, approved or cancelled by anyone changes this list.
  const liveOn = useLiveEnabled('payroll')
  useLive(['payroll'], refresh, liveOn)

  // SCRIPT 133: which approved runs are not posted to SIS (advisory: a failed read, or a database without 133, marks none)
  const readSis = useCallback(() => setSisReads((n) => n + 1), [])
  useLive(['payroll'], readSis, liveOn && canSis)
  useEffect(() => {
    if (!canSis) return
    let cancelled = false
    sisSendsService
      .summary()
      .then((s) => { if (!cancelled) setSisNotPosted(sisNotPostedRunIds(s)) })
      .catch(() => { if (!cancelled) setSisNotPosted(new Set()) })
    return () => { cancelled = true }
  }, [canSis, sisReads])

  // Leave types, for the period-close picker. Fetched only when the panel opens — it is a rare act,
  // and every other visit to this page should not pay for it.
  useEffect(() => {
    if (!closeOpen || leaveTypes.length > 0) return
    let cancelled = false
    leaveTypesService
      .getAll()
      .then((t) => {
        if (cancelled) return
        setLeaveTypes(t)
        // Annual is where converted exit time comes from in practice, so it opens on it when there
        // is one — but it stays a choice, because the setting that names it is not read here.
        const annual = t.find((x) => x.name.toLowerCase().includes('annual'))
        setCloseLeaveTypeId(annual?.leaveTypeId ?? t[0]?.leaveTypeId ?? null)
      })
      .catch(() => { /* the picker stays empty and the button stays held; nothing else breaks */ })
    return () => { cancelled = true }
  }, [closeOpen, leaveTypes.length])

  /**
   * POSTS THE CONVERTED EXIT MINUTES for a month as leave usage.
   *
   * Nothing schedules this. The nightly job pushes approved permissions into the attendance day, but
   * the LEAVE side is a period-close act — so until somebody runs it, exit time marked "convert to
   * leave" is never actually deducted from anybody's balance. Idempotent, so a second run reports 0
   * rather than double-posting.
   */
  const postExitLeave = useCallback(async () => {
    if (!closePeriod || closeLeaveTypeId == null) return
    setPosting(true)
    try {
      const result = await exitPermissionsService.postLeave(closePeriod, closeLeaveTypeId)
      setCloseOpen(false)
      notifications.show({
        message:
          result.leaveMovementsPosted > 0
            ? t('payroll.runs.posted', { count: result.leaveMovementsPosted, period: closePeriod })
            : t('payroll.runs.nothingToPost', { period: closePeriod }),
        color: result.leaveMovementsPosted > 0 ? 'green' : 'blue',
        autoClose: 5000,
      })
    } catch (e) {
      notifications.show({ message: getErrorMessage(e), color: 'red', autoClose: 7000 })
    } finally {
      setPosting(false)
    }
  }, [closePeriod, closeLeaveTypeId, t])

  /* readiness for the chosen period, tagged so a period change drops stale data.
     NOT FETCHED FOR A SUPPLEMENTAL: attendance completeness is the primary run's gate. An
     off-cycle run pays adjustments that were already signed for, and asking whether last month's
     punches are all processed would be answering a question nobody asked. */
  useEffect(() => {
    if (!creating || !period || runType === 'Supplemental') return
    let cancelled = false
    payrollRunsService
      .readiness(period)
      .then((data) => {
        if (!cancelled) setReadiness({ key: period, data })
      })
      .catch((e) => {
        if (!cancelled) setError(getErrorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [creating, period, runType])

  const ready = readiness?.key === period ? readiness.data : null
  /** Script 130: a primary created on full salary - attendance that is not ready does not stop it. */
  const fullCreate = runType === 'Primary' && canBasis && payBasis === 'Full'

  /** The picker hands back 'YYYY-MM-DD'; the run's period is 'yyyy-MM'. Empty is ignored — the
   *  form always names a month, exactly as the native input's slice always produced one. */
  const onPeriodChanged = useCallback((value: string | null) => {
    const s = monthFromPicker(value)
    if (!s) return
    setPeriod((prev) => (prev === s ? prev : s))
  }, [])

  const create = useCallback(async () => {
    setSaving(true)
    setError(null)
    try {
      const full = runType === 'Primary' && payBasis === 'Full'
      const r = await payrollRunsService.create({
        periodYearMonth: period,
        notes: notes.trim() || null,
        runType,
        ...(full ? { payBasis: 'Full' as const, basisReason: basisReason.trim() } : {}),
      })
      navigate(`/payroll/runs/${r.payrollRunId}`)
    } catch (e) {
      // The procedure's refusal, verbatim — and for a supplemental this is the ONLY gate the user
      // sees: "nothing for a supplemental to pay", "one open supplemental already". (It may be created
      // at any time now — the "primary is not locked yet" refusal is gone, SQL 81.) Each names its
      // own cause better than a pre-check could. (Script 130: in the page's language where it is a payroll sentence.)
      setError(payrollError(e, t))
    } finally {
      setSaving(false)
    }
  }, [period, notes, runType, payBasis, basisReason, navigate, t])

  const statusCell = useCallback((s: string, runId: number) => {
    const cls =
      s === 'Approved' ? 'pr-chip pr-chip-approved'
      : s === 'Review' ? 'pr-chip pr-chip-review'
      : s === 'Cancelled' ? 'pr-chip pr-chip-cancelled'
      : 'pr-chip'
    const chip = <span className={cls}>{s === 'Approved' ? `🔒 ${t('payroll.status.Approved')}` : t(`payroll.status.${s}`, { defaultValue: s })}</span>
    if (s !== 'Approved' || !sisNotPosted.has(runId)) return chip
    // script 133: approved and not posted to SIS - the run page says why and offers "Send again"
    return (
      <span className="pr-status-stack">
        {chip}
        <span className="pr-chip pr-chip-sis" title={t('sis.run.notPostedHint')}>{t('sis.run.notPosted')}</span>
      </span>
    )
  }, [t, sisNotPosted])

  /** The period, with the off-cycle runs saying so — two runs can share a month otherwise — and (script 128) the
   *  months paid on full salary. */
  const periodCell = useCallback((r: PayrollRunListItem) => {
    return (
      <span>
        {r.periodYearMonth}
        {r.runType === 'Supplemental' && (
          <>
            {' '}
            <span className="pr-chip">{t('payroll.runType.Supplemental')}</span>
          </>
        )}
        {r.payBasis === 'Full' && (
          <>
            {' '}
            <span className="pr-chip pr-chip-full">{t('payroll.basis.short.Full')}</span>
          </>
        )}
      </span>
    )
  }, [t])

  const grid = useMemo(() => runs, [runs])

  const columns = useMemo(
    () => [
      // The cell appends a "Supplemental" chip, so a search for "supplemental" has to reach it —
      // the raw 'yyyy-MM' alone would never match the word the reader can see.
      columnHelper.accessor('periodYearMonth', {
        header: t('payroll.runs.col.period'),
        size: 190,
        cell: (info) => periodCell(info.row.original),
        meta: { filterText: (v, r) =>
          [v, r.runType === 'Supplemental' ? t('payroll.runType.Supplemental') : '', r.payBasis === 'Full' ? t('payroll.basis.short.Full') : '']
            .filter(Boolean).join(' ') },
      }),
      // Approved prints with a padlock glyph in front of it, so the dropdown offers the statuses
      // present and matches on the raw code behind them rather than on the decorated label.
      columnHelper.accessor('status', {
        header: t('payroll.runs.col.status'),
        size: 130,
        cell: (info) => statusCell(info.getValue(), info.row.original.payrollRunId),
        meta: { filterOptions: optionsFrom(grid, (r) => r.status), filterText: (v) => t(`payroll.status.${String(v)}`, { defaultValue: String(v) }) },
      }),
      columnHelper.accessor('payslipCount', { header: t('payroll.runs.col.payslips'), size: 90 }),
      columnHelper.accessor('totalNetPrimary', {
        header: t('payroll.runs.col.totalNet'),
        cell: (info) => <span>≈ {fmt(info.getValue())}</span>,
        meta: { filterText: fmt },
      }),
      columnHelper.accessor('createdBy', { header: t('payroll.runs.col.createdBy'), size: 130 }),
      columnHelper.accessor('approvedBy', { header: t('payroll.runs.col.approvedBy'), size: 130 }),
      // An unlocked run prints nothing here, so an empty cell is genuinely empty rather than a
      // formatted null — matching the printed value keeps that true.
      columnHelper.accessor('lockedAt', {
        header: t('payroll.runs.col.locked'),
        size: 150,
        // UTC on the wire with no zone: dateTime() reads it as UTC (QA3 WEB-11).
        cell: (info) => {
          const v = info.getValue()
          return v ? dateTime(v) : ''
        },
        meta: { filterText: (v) =>
          v ? dateTime(v) : '' },
      }),
    ],
    // `grid` only feeds the Status dropdown's option list.
    [periodCell, statusCell, grid, t],
  )

  const table = useReactTable({
    data: grid,
    columns,
    state: { sorting, columnFilters },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    // This page had no search box; the filter row is its only narrowing control.
    defaultColumn: { filterFn: gridFilterFn },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 12 } },
    getRowId: (r) => String(r.payrollRunId),
  })

  const pageCount = table.getPageCount()
  const pageIndex = table.getState().pagination.pageIndex
  const pageSize = table.getState().pagination.pageSize
  // The count under the pager must follow the filter row, not the raw load.
  const total = table.getFilteredRowModel().rows.length

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('payroll.runs.title')}</h1>
          <p className="page-subtitle">{t('payroll.runs.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          <ActionIcon variant="default" size="lg" aria-label={t('common.refresh')} onClick={refresh}>
            <IconRefresh size={16} />
          </ActionIcon>
          {/* A period-close chore rather than a run: nothing schedules it, and skipping it leaves
              converted exit time never deducted from anybody's leave balance. It writes the leave
              ledger for a payroll period; the endpoint asks for ATTENDANCE_MANAGE, so does the button. */}
          {canPostExitLeave && (
            <Button
              variant="default"
              leftSection={<IconClock size={16} />}
              onClick={() => setCloseOpen((v) => !v)}
            >
              {t('payroll.runs.postExit')}
            </Button>
          )}
          {canRun && (
            <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating((v) => !v)}>
              {t('payroll.runs.newRun')}
            </Button>
          )}
        </div>
      </div>

      {closeOpen && canPostExitLeave && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="card-title">{t('payroll.runs.postExit')}</div>
          <p className="hint" style={{ marginTop: 0 }}>{t('payroll.runs.postExitHint')}</p>
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label">{t('common.period')}</label>
              {/* Both period fields name the month being acted on, so neither is clearable —
                  the state stays 'yyyy-MM' and the API payload is unchanged. */}
              <MonthPickerInput
                valueFormat="MMMM YYYY"
                leftSection={<IconCalendar size={14} />}
                value={monthToPicker(closePeriod)}
                disabled={posting}
                onChange={(v) => {
                  const month = monthFromPicker(v)
                  if (month) setClosePeriod(month)
                }}
              />
            </div>
            <div className="form-field">
              <label className="form-label">{t('payroll.runs.deductFrom')}</label>
              <Select
                data={leaveTypes.map((lt) => ({ value: String(lt.leaveTypeId), label: lt.name }))}
                value={closeLeaveTypeId != null ? String(closeLeaveTypeId) : null}
                allowDeselect={false}
                disabled={posting}
                onChange={(v) => setCloseLeaveTypeId(v != null ? Number(v) : null)}
              />
            </div>
          </div>
          <div className="pr-actions">
            <Button
              disabled={posting || !closePeriod || closeLeaveTypeId == null}
              onClick={() => void postExitLeave()}
            >
              {posting ? t('payroll.runs.posting') : t('payroll.runs.postLeave')}
            </Button>
            <Button variant="subtle" disabled={posting} onClick={() => setCloseOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}

      <PageHelp>{t('payroll.runs.help')}</PageHelp>

      {creating && (
        <div className="pr-create-panel">
          <div className="form-field">
            <label className="form-label">{t('payroll.runs.kind')}</label>
            <Radio.Group
              value={runType}
              onChange={(v) => setRunType((v as PayrollRunType) ?? 'Primary')}
            >
              <Group gap="lg">
                {RUN_TYPES.map((rt) => (
                  <Radio key={rt.value} value={rt.value} label={t(rt.textKey)} disabled={saving} />
                ))}
              </Group>
            </Radio.Group>
          </div>
          {/* SCRIPT 128: the pay basis of a primary run - by attendance (as always) or full salary, with a reason */}
          {runType === 'Primary' && canBasis && (
            <div className="form-field">
              <label className="form-label">{t('payroll.basis.title')}</label>
              <Radio.Group value={payBasis} onChange={(v) => setPayBasis(v === 'Full' ? 'Full' : 'Attendance')}>
                <Group gap="lg">
                  <Radio value="Attendance" label={t('payroll.basis.Attendance')} disabled={saving} />
                  <Radio value="Full" label={t('payroll.basis.Full')} disabled={saving} />
                </Group>
              </Radio.Group>
              <div className="pr-muted" style={{ marginTop: 4 }}>
                {t(payBasis === 'Full' ? 'payroll.basis.fullHint' : 'payroll.basis.attendanceHint')}
              </div>
              {/* each person can be set the other way once the payslips exist (their Basis cell on the run page) */}
              <div className="pr-muted" style={{ marginTop: 4 }}>{t('payroll.runs.basisAfterGenerate')}</div>
              {payBasis === 'Full' && (
                <Textarea mt={6} label={t('payroll.basis.reason')} value={basisReason} minRows={2} autosize maxLength={400} disabled={saving}
                  onChange={(e) => { const v = e.currentTarget.value; setBasisReason(v) }} />
              )}
            </div>
          )}
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label">{t('common.period')}</label>
              <MonthPickerInput
                valueFormat="MMMM YYYY"
                leftSection={<IconCalendar size={14} />}
                value={monthToPicker(period)}
                disabled={saving}
                onChange={onPeriodChanged}
              />
            </div>
            <div className="form-field">
              <label className="form-label">{t('common.notes')} <span className="form-optional">{t('common.optional')}</span></label>
              <Textarea value={notes} minRows={1} disabled={saving}
                onChange={(e) => setNotes(e.currentTarget.value)} />
            </div>
          </div>

          {/* A supplemental has no readiness gate — it pays what was already signed for. The panel
              is replaced by the one sentence that says what this run IS, so the absence of the
              six counts reads as deliberate rather than as something that failed to load. */}
          {runType === 'Supplemental' && (
            <div className="pr-ready">
              <div className="pr-ready-verdict">{t('payroll.runs.supplementalHint')}</div>
            </div>
          )}

          {/* the gate, visible. SCRIPT 130: on full salary the counts do not stop the run - the panel is neutral (blue), not
              the red "not ready" of a run by attendance */}
          {runType === 'Primary' && ready && (
            <div className={ready.isReady ? 'pr-ready pr-ready-ok' : fullCreate ? 'pr-ready pr-ready-info' : 'pr-ready pr-ready-bad'}>
              {READINESS_ITEMS.map((it) => {
                const n = ready[it.key] as number
                return (
                  <span key={it.key} className={n > 0 ? (fullCreate ? 'pr-ready-item pr-ready-item-info' : 'pr-ready-item pr-ready-item-bad') : 'pr-ready-item'}>
                    {n > 0 ? <Link to={it.to(ready)}>{t(`payroll.runs.ready.${it.key}`)}: {n}</Link> : <>{t(`payroll.runs.ready.${it.key}`)}: 0</>}
                  </span>
                )
              })}
              {/* Days with punches that the approved roster does not know (script 108). They block
                  from the month the setting names; before it they are shown in amber and the run
                  can still be created. No tile at all from an API without the script. */}
              {ready.undecidedUnrosteredDays != null && (
                <span
                  className={
                    ready.undecidedUnrosteredDays === 0
                      ? 'pr-ready-item'
                      : ready.unrosteredDaysBlock
                        ? 'pr-ready-item pr-ready-item-bad'
                        : 'pr-ready-item pr-ready-item-warn'
                  }
                  title={
                    ready.unrosteredDaysBlock
                      ? t('payroll.runs.ready.unrosteredBlocks')
                      : ready.unrosteredBlocksFrom
                        ? t('payroll.runs.ready.unrosteredFrom', { month: ready.unrosteredBlocksFrom })
                        : t('payroll.runs.ready.unrosteredNever')
                  }
                >
                  {ready.undecidedUnrosteredDays > 0 ? (
                    <Link to={`/attendance/daily${periodQuery(ready)}`}>
                      {t('payroll.runs.ready.unrostered')}{ready.unrosteredDaysBlock ? '' : ` ${t('payroll.runs.ready.notBlocking')}`}:{' '}
                      {ready.undecidedUnrosteredDays}
                    </Link>
                  ) : (
                    <>{t('payroll.runs.ready.unrostered')}: 0</>
                  )}
                </span>
              )}
              <div className="pr-ready-verdict">
                {ready.isReady ? t('payroll.runs.ready.verdictReady') : fullCreate ? t('payroll.basis.fullVerdict') : t('payroll.runs.ready.verdictNotReady')}
                {/* A primary may be run on any day of its period (SQL 81): the counts cover the days
                    up to today, and the days still to come are paid as scheduled. Said only while
                    the period is still running, which is the only time it is true. */}
                {ready.periodEnd.slice(0, 10) > beirutToday() && (
                  <> {t('payroll.runs.ready.upToToday')}</>
                )}
              </div>
              {/* SCRIPT 128: on full salary attendance does not stop the run; by attendance, the way round it (script 130: the
                  cheap path - generate on full salary, then set only the people who are ready to attendance) */}
              {fullCreate && !ready.isReady && <div className="pr-muted">{t('payroll.basis.fullNoBlock')}</div>}
              {canBasis && payBasis === 'Attendance' && !ready.isReady && (
                <div className="pr-muted">
                  {t('payroll.basis.createWorkaround')}{' '}
                  <Button size="compact-xs" variant="light" disabled={saving} onClick={() => setPayBasis('Full')}>{t('payroll.basis.useFull')}</Button>
                </div>
              )}
            </div>
          )}

          {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
          {/* Readiness governs Create for a PRIMARY only. A supplemental is enabled straight away
              and let through to the procedure, which owns its three refusals — a client-side
              pre-check would be a fourth opinion about rules it cannot see. */}
          <Button
            disabled={saving || (runType === 'Primary' && (payBasis === 'Full' && canBasis
              ? basisReason.trim() === ''
              : !ready || !ready.isReady))}
            onClick={() => void create()}
          >
            {saving ? t('payroll.runs.creating') : t(runType === 'Supplemental' ? 'payroll.runs.createSupplemental' : 'payroll.runs.create', { period })}
          </Button>
        </div>
      )}

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <div className="table-scroll">
          <Table highlightOnHover withColumnBorders={false} verticalSpacing="xs" fz="sm">
            <Table.Thead>
              {table.getHeaderGroups().map((hg) => (
                <Table.Tr key={hg.id}>
                  {hg.headers.map((header) => (
                    <Table.Th
                      key={header.id}
                      style={{
                        width: header.column.columnDef.size,
                        cursor: 'pointer',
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
                      {loading ? t('payroll.run.loading') : t('payroll.runs.empty')}
                    </div>
                  </Table.Td>
                </Table.Tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <Table.Tr
                    key={row.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/payroll/runs/${row.original.payrollRunId}`)}
                  >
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
            {t('common.pageInfo', { from: total === 0 ? 0 : pageIndex * pageSize + 1, to: Math.min((pageIndex + 1) * pageSize, total), total })}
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
    </div>
  )
}
