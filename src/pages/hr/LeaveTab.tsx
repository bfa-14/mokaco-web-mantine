import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { t as translate } from '../../i18n/t'
import { createColumnHelper, flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table'
import type { ColumnFiltersState, SortingState, Table as TableInstance } from '@tanstack/react-table'
import { ActionIcon, Button, Loader, NumberInput, Select, Table, Textarea } from '@mantine/core'
import { Modal } from '../../components/dialogs'
import { DatePickerInput } from '@mantine/dates'
import { notifications } from '@mantine/notifications'
import { IconAdjustments, IconCalendar, IconPlus, IconPrinter, IconTrash } from '@tabler/icons-react'
import { gridFilterFn, GridFilterRow, optionsFrom } from '../../components/grid/GridFilterRow'
import { employeesService, leaveLedgerService, leaveTypesService } from '../../services/hrService'
import { GridHeaderContent } from '../../components/grid/GridHeaderFilter'
import { getErrorMessage } from '../../api/errorMessage'
import { fmtDate, fmtNumber, fmtSigned } from './hrFormat'
import { useAuth } from '../../auth/useAuth'
import { canOpen, PERMISSION } from '../../auth/routeAccess'
import { isActiveRow } from '../../types/hr'
import type { LeaveBalance, LeaveLedgerEntry, LeaveType, LeaveYearBalance } from '../../types/hr'
import { parseDecimal } from '../../components/numeric'
import { isDeletableLedgerRow } from './leaveLedgerRows'
import type { NumberInputValue } from '../../components/numeric'

/** The movement an out-of-band balance correction is filed as — see AdjustBalanceModal. */
const ADJUSTMENT = 'Adjustment'

const MOVEMENT_TYPES = ['Accrual', 'Usage', 'CarryOver', ADJUSTMENT]
/** A movement type in the reader's language (the code itself is data). */
const movementText = (code: string) => translate(`hr.leaveLedger.movement.${code}`, { defaultValue: code })

function todayYMD(): string {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

interface FormState {
  leaveTypeId: number | null
  movementType: string
  /** As the box hands it over ("0." on the way to 0.5) — coerced in submit. See numeric.ts. */
  days: NumberInputValue
  effectiveDate: string
  note: string
}

const EMPTY: FormState = {
  leaveTypeId: null,
  movementType: 'Accrual',
  days: 0,
  effectiveDate: '',
  note: '',
}

/**
 * notify(msg, type, ms) → Mantine notifications, adapted once so every call site below
 * stays byte-identical to the original.
 */
function notify(message: string, type: 'success' | 'error', ms: number) {
  notifications.show({ message, color: type === 'success' ? 'green' : 'red', autoClose: ms })
}

/**
 * DevExtreme's `confirm(message, title)` dialog, rebuilt as a promise-backed Mantine Modal so the
 * call site keeps its `const ok = await …; if (!ok) return` shape. Any other close answers "no".
 */
interface ConfirmState {
  title: string
  message: React.ReactNode
  resolve: (proceed: boolean) => void
}

/* The formatters are SHARED and null-safe — see hrFormat.ts. They used to be declared here as
   `(v: number) => v.toLocaleString(…)`, which threw the moment the API had not caught up with a
   new column and sent undefined for it. */

/* PORT NOTE: the two DevExtreme DataGrids are TanStack Table + Mantine Table, per RequestsGrid.tsx.
   The source grids declared no pager, search or export, so none is added; showBorders →
   withTableBorder, rowAlternationEnabled → striped, and the Ledger keeps its multi-column sort.
   Both carry the DX FilterRow, which is why the filter strip lives in this shared shell rather
   than being written twice. */
function GridTable<T>({ table, emptyText }: { table: TableInstance<T>; emptyText: string }) {
  const columnCount = table.getAllColumns().length
  return (
    <div className="table-scroll">
      <Table striped withTableBorder verticalSpacing="xs" fz="sm">
        <Table.Thead>
          {table.getHeaderGroups().map((hg) => (
            <Table.Tr key={hg.id}>
              {hg.headers.map((header) => (
                <Table.Th
                  key={header.id}
                  style={{
                    width: header.column.columnDef.size,
                    cursor: header.column.getCanSort() ? 'pointer' : undefined,
                    whiteSpace: 'nowrap',
                    userSelect: 'none',
                  }}
                  onClick={
                    header.column.getCanSort()
                      ? header.column.getToggleSortingHandler()
                      : undefined
                  }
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
              <Table.Td colSpan={columnCount}>
                <div className="empty-hint" style={{ padding: 16 }}>
                  {emptyText}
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
  )
}

const balanceHelper = createColumnHelper<LeaveBalance>()
const ledgerHelper = createColumnHelper<LeaveLedgerEntry>()

/**
 * THE YEAR'S BALANCE, ONE CARD PER LEAVE TYPE — GET /api/employees/{id}/leave-balance.
 *
 * Five figures that add up: Remaining = Entitlement + Carried over − Used + Adjusted. All five are
 * shown because a Remaining that cannot be reconstructed is one nobody can check.
 *
 * `yearOpened` false is its own state, not an empty list: the year has not been opened for this
 * employee, so there is no entitlement to measure against. The card says so and points at the
 * Leave policy page, where the year is opened — as a link only for somebody who may open that
 * page, so the sentence never leads to a door that is locked.
 */
function YearBalanceCards({
  data,
  error,
}: {
  data: LeaveYearBalance | null
  /** The endpoint could not be read (an older API build, a network failure). */
  error: string | null
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { hasPermission } = useAuth()

  if (error) {
    return (
      <div className="hint" style={{ marginBottom: 12 }}>
        {t('hr.leaveBalance.unavailable')} {error}
      </div>
    )
  }
  if (!data) return null

  if (!data.yearOpened) {
    const mayOpen = canOpen('/hr/leave-policy', hasPermission)
    return (
      <div
        className="card"
        role="status"
        style={{
          marginBottom: 12,
          borderInlineStart: '4px solid #c9922b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <strong>{t('hr.leaveBalance.yearNotOpened', { year: data.year })}</strong>
        {mayOpen && (
          <Button variant="default" onClick={() => navigate('/hr/leave-policy')}>
            {t('hr.leaveBalance.openFromPolicy')}
          </Button>
        )}
      </div>
    )
  }

  if (data.balances.length === 0) {
    return (
      <div className="hint" style={{ marginBottom: 12 }}>
        {t('hr.leaveBalance.noneForYear', { year: data.year })}
      </div>
    )
  }

  const figures = (b: LeaveYearBalance['balances'][number]) => [
    { label: t('hr.leaveBalance.entitlement'), value: fmtNumber(b.entitlement) },
    { label: t('hr.leaveBalance.carriedOver'), value: fmtNumber(b.carriedOver) },
    { label: t('hr.leaveBalance.used'), value: fmtNumber(b.used) },
    { label: t('hr.leaveBalance.adjusted'), value: fmtSigned(b.adjusted) },
    { label: t('hr.leaveBalance.remaining'), value: fmtNumber(b.remaining), strong: true },
  ]

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: 12,
        marginBottom: 16,
      }}
    >
      {data.balances.map((b) => (
        <div key={b.leaveTypeId} className="card" style={{ margin: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <strong style={{ flex: 1 }}>{b.leaveType}</strong>
            {!b.isPaid && <span className="badge badge--muted">{t('hr.leaveBalance.unpaid')}</span>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
            {figures(b).map((f) => (
              <div key={f.label}>
                <div className="hint" style={{ margin: 0, fontSize: 11 }}>
                  {f.label}
                </div>
                <div style={{ fontWeight: f.strong ? 700 : 500, fontVariantNumeric: 'tabular-nums' }}>
                  {f.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * ADJUST BALANCE — a correction to what the ledger says this person is owed.
 *
 * Deliberately NOT a second "Post Movement". That form can file any movement type on any date and
 * is the administrator's tool; this one asks only the three things a correction needs — which
 * leave, how many days, and WHY — and files them as an Adjustment dated today. The sign is the
 * whole interface: positive gives days back, negative takes them away, in halves because half days
 * are how leave is actually taken.
 *
 * THE NOTE IS REQUIRED, unlike on the movement form. The row lives in the ledger permanently and a
 * balance change nobody can explain a year later is worse than no correction at all — the note is
 * the audit trail, so it is a field, not an afterthought.
 *
 * Mounted only while open, so every opening starts from an empty form with no error left over.
 */
function AdjustBalanceModal({
  employeeId,
  leaveTypes,
  onClose,
  onPosted,
}: {
  employeeId: number
  leaveTypes: LeaveType[]
  onClose: () => void
  /** Refetches the balances and the ledger. Runs after the post, and cannot fail the save. */
  onPosted: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [leaveTypeId, setLeaveTypeId] = useState<number | null>(
    leaveTypes[0]?.leaveTypeId ?? null,
  )
  /** '' while the box is empty — an empty box is not the same answer as zero. */
  const [days, setDays] = useState<number | string>('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{
    leaveTypeId?: string
    days?: string
    note?: string
  }>({})
  /** The API's own refusal text, kept in the form rather than a toast so it sits beside the
      fields that caused it and survives long enough to read. */
  const [serverError, setServerError] = useState<string | null>(null)

  const effectiveDate = todayYMD()
  const trimmedNote = note.trim()

  async function submit() {
    const parsedDays = typeof days === 'number' ? days : Number(days)
    const errors: { leaveTypeId?: string; days?: string; note?: string } = {}
    if (leaveTypeId == null) errors.leaveTypeId = t('hr.leaveAdjust.leaveTypeRequired')
    // Zero is refused rather than posted: it would write a permanent row that changes nothing,
    // and it is far more likely to be an unfilled box than a deliberate answer.
    if (days === '' || !Number.isFinite(parsedDays) || parsedDays === 0) {
      errors.days = t('hr.leaveAdjust.daysRequired')
    }
    if (!trimmedNote) errors.note = t('hr.leaveAdjust.noteRequired')
    setFieldErrors(errors)
    if (errors.leaveTypeId || errors.days || errors.note) return

    setServerError(null)
    setSaving(true)
    try {
      await leaveLedgerService.post({
        employeeId,
        leaveTypeId: leaveTypeId!,
        movementType: ADJUSTMENT,
        days: parsedDays,
        effectiveDate,
        // An adjustment answers to nobody's leave request — that is what makes it an adjustment.
        leaveRequestId: null,
        note: trimmedNote,
      })
    } catch (err) {
      // A 400 here is the stored procedure's refusal (a closed period, a type this employee has no
      // policy for). Its text is the whole value, so it is shown verbatim and the form stays open.
      setServerError(getErrorMessage(err))
      return
    } finally {
      setSaving(false)
    }

    // Saved. Nothing past this point can undo it, so the form closes and both lists are refetched —
    // the returned day has to appear in the balance without anybody reloading the page.
    notify(t('hr.leaveAdjust.posted'), 'success', 2000)
    onClose()
    await onPosted()
  }

  return (
    <Modal opened onClose={onClose} title={t('hr.leaveAdjust.title')} size={460} centered>
      <p className="hint" style={{ marginTop: 0 }}>
        {t('hr.leaveAdjust.intro')}
      </p>

      <div className="form-field">
        <label className="form-label" htmlFor="adjust-leave-type">
          {t('hr.leaveAdjust.leaveType')}
        </label>
        <Select
          id="adjust-leave-type"
          data={leaveTypes.map((x) => ({ value: String(x.leaveTypeId), label: x.name }))}
          value={leaveTypeId != null ? String(leaveTypeId) : null}
          placeholder={t('hr.leaveAdjust.leaveTypePlaceholder')}
          allowDeselect={false}
          disabled={saving || leaveTypes.length === 0}
          error={fieldErrors.leaveTypeId}
          onChange={(v) => setLeaveTypeId(v != null ? Number(v) : null)}
        />
        {leaveTypes.length === 0 && (
          <p className="hint" style={{ marginTop: 6 }}>
            {t('hr.leaveAdjust.noTypes')}
          </p>
        )}
      </div>

      <div className="form-field">
        <label className="form-label" htmlFor="adjust-days">
          {t('hr.leaveAdjust.days')}
        </label>
        <NumberInput
          id="adjust-days"
          value={days}
          step={0.5}
          decimalScale={2}
          // Negative IS the interface — it is how days are taken away.
          allowNegative
          disabled={saving}
          error={fieldErrors.days}
          w={160}
          onChange={setDays}
        />
        <p className="hint" style={{ marginTop: 6 }}>
          {t('hr.leaveAdjust.daysHint')}
        </p>
      </div>

      <div className="form-field">
        <label className="form-label" htmlFor="adjust-note">
          {t('hr.leaveAdjust.note')}
        </label>
        <Textarea
          id="adjust-note"
          value={note}
          minRows={3}
          autosize
          disabled={saving}
          error={fieldErrors.note}
          onChange={(e) => {
            const value = e.currentTarget.value
            setNote(value)
          }}
        />
        <p className="hint" style={{ marginTop: 6 }}>
          {t('hr.leaveAdjust.noteHint')}
        </p>
      </div>

      <p className="hint">{t('hr.leaveAdjust.effectiveHint', { date: effectiveDate })}</p>

      {serverError && (
        <div className="alert alert--error" role="alert">
          {serverError}
        </div>
      )}

      <div className="form-actions">
        <Button variant="default" onClick={onClose} disabled={saving}>
          {t('common.cancel')}
        </Button>
        <Button onClick={() => void submit()} disabled={saving || leaveTypes.length === 0}>
          {saving ? t('hr.leaveAdjust.posting') : t('hr.leaveAdjust.post')}
        </Button>
      </div>
    </Modal>
  )
}

export function LeaveTab({ employeeId }: { employeeId: number }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  /* Reading a balance is EMP_VIEW, which opened this profile. CHANGING one is EMP_EDIT — the API
     enforces that either way, so this only keeps an action nobody may take off the screen. */
  const { hasPermission } = useAuth()
  const canEdit = hasPermission(PERMISSION.EMP_EDIT)
  const [balances, setBalances] = useState<LeaveBalance[]>([])
  /** This leave year, per type — the cards. Null until read; see yearBalanceError for a failure. */
  const [yearBalance, setYearBalance] = useState<LeaveYearBalance | null>(null)
  const [yearBalanceError, setYearBalanceError] = useState<string | null>(null)
  const [ledger, setLedger] = useState<LeaveLedgerEntry[]>([])
  /** EVERY type, inactive included — the ledger must still name a type that was retired. The
      pick-lists below use `assignableTypes`, which drops the inactive ones. */
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [popupVisible, setPopupVisible] = useState(false)
  const [adjustVisible, setAdjustVisible] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  /* PORT NOTE: DX ValidationGroup/RequiredRule → the same required checks, message for message,
     run in submit() and shown as field-level errors. */
  const [fieldErrors, setFieldErrors] = useState<{
    leaveTypeId?: string
    effectiveDate?: string
    days?: string
  }>({})

  const [balanceSorting, setBalanceSorting] = useState<SortingState>([])
  const [ledgerSorting, setLedgerSorting] = useState<SortingState>([])
  const [balanceFilters, setBalanceFilters] = useState<ColumnFiltersState>([])
  const [ledgerFilters, setLedgerFilters] = useState<ColumnFiltersState>([])

  /** The confirm dialog currently on screen, if any — see ConfirmState. */
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)

  const askConfirm = (message: React.ReactNode, title: string): Promise<boolean> =>
    new Promise<boolean>((resolve) => setConfirmState({ title, message, resolve }))

  function settleConfirm(proceed: boolean) {
    confirmState?.resolve(proceed)
    setConfirmState(null)
  }

  const typeName = useMemo(() => {
    const map = new Map<number, string>()
    for (const t of leaveTypes) map.set(t.leaveTypeId, t.name)
    return (id: number) => map.get(id) ?? `#${id}`
  }, [leaveTypes])

  /** The types a NEW movement may be filed under — a deactivated type is history, not a choice. */
  const assignableTypes = useMemo(() => leaveTypes.filter(isActiveRow), [leaveTypes])

  /** The year cards' own read. Its failure is shown in place, never allowed to take the tab down. */
  async function loadYearBalance() {
    try {
      setYearBalance(await employeesService.getLeaveYearBalance(employeeId))
      setYearBalanceError(null)
    } catch (err) {
      setYearBalance(null)
      setYearBalanceError(getErrorMessage(err))
    }
  }

  async function reload() {
    const [bal, led] = await Promise.all([
      leaveLedgerService.getBalance(employeeId),
      leaveLedgerService.getByEmployee(employeeId),
      loadYearBalance(),
    ])
    setBalances(bal)
    setLedger(led)
  }

  /** reload(), for callers whose own work already succeeded — a failed refetch is reported, not
      thrown back at them as though the save had failed. */
  async function refresh() {
    try {
      await reload()
    } catch (err) {
      notify(getErrorMessage(err), 'error', 4000)
    }
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [bal, led, types, year] = await Promise.all([
          leaveLedgerService.getBalance(employeeId),
          leaveLedgerService.getByEmployee(employeeId),
          leaveTypesService.getAll().catch(() => [] as LeaveType[]),
          employeesService
            .getLeaveYearBalance(employeeId)
            .then((d) => ({ data: d, error: null as string | null }))
            .catch((err: unknown) => ({ data: null, error: getErrorMessage(err) })),
        ])
        if (!cancelled) {
          setBalances(bal)
          setLedger(led)
          setLeaveTypes(types)
          setYearBalance(year.data)
          setYearBalanceError(year.error)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [employeeId])

  function openPost() {
    setFieldErrors({})
    setForm({ ...EMPTY, leaveTypeId: assignableTypes[0]?.leaveTypeId ?? null })
    setPopupVisible(true)
  }

  async function submit() {
    /* The DX "Days is required" rule is not reproduced: the state coerces an empty box to 0, so
       that rule could never fire in the original either. */
    const errors: { leaveTypeId?: string; effectiveDate?: string; days?: string } = {}
    // Coerced HERE, once — the box holds raw text until now so a half day can actually be typed.
    const days = parseDecimal(form.days)
    if (form.leaveTypeId == null) errors.leaveTypeId = t('hr.leaveLedger.leaveTypeRequired')
    if (days == null) errors.days = t('hr.leaveLedger.daysNumber')
    if (!form.effectiveDate) errors.effectiveDate = t('hr.leaveLedger.dateRequired')
    setFieldErrors(errors)
    if (errors.leaveTypeId || errors.effectiveDate || days == null) return
    setSaving(true)
    try {
      await leaveLedgerService.post({
        employeeId,
        leaveTypeId: form.leaveTypeId!,
        movementType: form.movementType,
        days,
        effectiveDate: form.effectiveDate,
        leaveRequestId: null,
        note: form.note.trim() || null,
      })
      notify(t('hr.leaveLedger.posted'), 'success', 2000)
      setPopupVisible(false)
      await reload()
    } catch (err) {
      notify(getErrorMessage(err), 'error', 4000)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(row: LeaveLedgerEntry) {
    const ok = await askConfirm(
      t('hr.leaveLedger.confirmDelete', { movement: movementText(row.movementType), days: fmtNumber(row.days) }),
      t('hr.leaveLedger.confirmDeleteTitle'),
    )
    if (!ok) return
    try {
      await leaveLedgerService.remove(row.leaveLedgerId)
      notify(t('hr.leaveLedger.deleted'), 'success', 2000)
      await reload()
    } catch (err) {
      notify(getErrorMessage(err), 'error', 4000)
    }
  }

  // Column defs are rebuilt per render on purpose — their cells close over typeName and
  // handleDelete, which follow the current employeeId. These tables are small.
  const balanceColumns = [
    // The accessor is the numeric type ID, so sorting stays stable; the filter offers — and
    // matches — the type NAMES the cell resolves them to.
    balanceHelper.accessor('leaveTypeId', {
      header: t('hr.leaveLedger.col.leaveType'),
      cell: (c) => typeName(c.row.original.leaveTypeId),
      meta: { filterText: typeName, filterOptions: optionsFrom(balances, (b) => typeName(b.leaveTypeId)) },
    }),
    balanceHelper.accessor('periodYearMonth', { header: t('common.period'), size: 120 }),
    // fmtNumber groups thousands, so the printed figure differs from the raw one past 1,000.
    balanceHelper.accessor('accrued', {
      header: t('hr.leaveBalance.report.accrued'),
      cell: (c) => fmtNumber(c.getValue()),
      meta: { filterText: fmtNumber },
    }),
    balanceHelper.accessor('carriedOver', {
      header: t('hr.leaveBalance.carriedOver'),
      cell: (c) => fmtNumber(c.getValue()),
      meta: { filterText: fmtNumber },
    }),
    balanceHelper.accessor('used', {
      header: t('hr.leaveBalance.used'),
      cell: (c) => fmtNumber(c.getValue()),
      meta: { filterText: fmtNumber },
    }),
    /* BETWEEN USED AND REMAINING, so the row reads as the sum it is:
       remaining = accrued + carried − used + adjusted. Without it a corrected balance looks like
       arithmetic that does not work, which is how a real adjustment gets reported as a bug.
       Signed both ways — fmtSigned keeps the + so "gave days back" is visible at a glance.

       `?? 0` AT THE ACCESSOR, not just inside the formatter. This column shipped ahead of the
       server field, so every row arrives without it until the API catches up; reading 0 here means
       the grid renders — and SORTS and FILTERS — as though nothing had been adjusted, which is the
       true answer, rather than throwing on the first cell and taking the whole profile down. */
    balanceHelper.accessor((row) => row.adjusted ?? 0, {
      id: 'adjusted',
      header: t('hr.leaveBalance.adjusted'),
      cell: (c) => fmtSigned(c.getValue()),
      meta: { filterText: fmtSigned },
    }),
    balanceHelper.accessor('remaining', {
      header: t('hr.leaveBalance.remaining'),
      cell: (c) => fmtNumber(c.getValue()),
      meta: { filterText: fmtNumber },
    }),
  ]

  const ledgerColumns = [
    ledgerHelper.accessor('effectiveDate', {
      header: t('common.date'),
      size: 120,
      cell: (c) => fmtDate(c.getValue()),
      meta: { filterText: fmtDate },
    }),
    ledgerHelper.accessor('periodYearMonth', { header: t('common.period'), size: 110 }),
    ledgerHelper.accessor('leaveTypeId', {
      header: t('hr.leaveLedger.col.type'),
      cell: (c) => typeName(c.row.original.leaveTypeId),
      meta: { filterText: typeName, filterOptions: optionsFrom(ledger, (l) => typeName(l.leaveTypeId)) },
    }),
    ledgerHelper.accessor('movementType', {
      header: t('hr.leaveLedger.col.movement'),
      size: 120,
      cell: (c) => movementText(c.getValue()),
      meta: { filterText: movementText, filterOptions: MOVEMENT_TYPES.map(movementText) },
    }),
    ledgerHelper.accessor('days', {
      header: t('hr.leaveLedger.col.days'),
      size: 90,
      cell: (c) => fmtNumber(c.getValue()),
      meta: { filterText: fmtNumber },
    }),
    ledgerHelper.accessor('note', { header: t('hr.leaveLedger.col.note'), meta: { noHeaderFilter: true } }),
    ledgerHelper.display({
      id: 'actions',
      header: t('hr.leaveLedger.col.actions'),
      size: 90,
      /* Only a manual adjustment can be deleted; every other row is kept right by what wrote it (QA3 LEV-9). */
      cell: (c) =>
        isDeletableLedgerRow(c.row.original) ? (
          <ActionIcon
            variant="subtle"
            color="red"
            title={t('common.delete')}
            aria-label={t('common.delete')}
            onClick={() => void handleDelete(c.row.original)}
          >
            <IconTrash size={16} />
          </ActionIcon>
        ) : null,
    }),
  ]

  const balanceTable = useReactTable({
    data: balances,
    columns: balanceColumns,
    state: { sorting: balanceSorting, columnFilters: balanceFilters },
    onSortingChange: setBalanceSorting,
    onColumnFiltersChange: setBalanceFilters,
    // Neither grid had a search box; the filter row is their only narrowing control.
    defaultColumn: { filterFn: gridFilterFn },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    // The source balance grid used DX's default single-column sorting.
    enableMultiSort: false,
    getRowId: (r) => `${r.leaveTypeId}:${r.periodYearMonth}`,
  })

  const ledgerTable = useReactTable({
    data: ledger,
    columns: ledgerColumns,
    state: { sorting: ledgerSorting, columnFilters: ledgerFilters },
    onSortingChange: setLedgerSorting,
    onColumnFiltersChange: setLedgerFilters,
    defaultColumn: { filterFn: gridFilterFn },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    // Sorting mode="multiple" on the source Ledger grid.
    enableMultiSort: true,
    getRowId: (r) => String(r.leaveLedgerId),
  })

  if (loading) {
    return (
      <div className="page-loading">
        <Loader size={36} />
      </div>
    )
  }

  return (
    <div>
      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      <div className="tab-toolbar">
        <h3 className="tab-section-title" style={{ margin: 0, flex: 1 }}>
          {yearBalance ? t('hr.leaveBalance.yearTitle', { year: yearBalance.year }) : t('hr.leaveLedger.balance')}
        </h3>
        {/* Deep-link to the printable Leave Balance REPORT, pre-filled with THIS employee. It only
            navigates — the report page reads employeeId from the URL and runs itself, so the
            balances live in one place, not two. */}
        <Button
          variant="default"
          leftSection={<IconPrinter size={16} />}
          title={t('hr.leaveLedger.printTitle')}
          onClick={() =>
            navigate(`/reports/leave-balance?employeeId=${employeeId}`)
          }
        >
          {t('hr.leaveLedger.print')}
        </Button>
        {canEdit && (
          <Button
            leftSection={<IconAdjustments size={16} />}
            title={t('hr.leaveAdjust.intro')}
            onClick={() => setAdjustVisible(true)}
          >
            {t('hr.leaveAdjust.action')}
          </Button>
        )}
      </div>
      <YearBalanceCards data={yearBalance} error={yearBalanceError} />

      <h4 className="tab-section-title" style={{ margin: '0 0 8px' }}>
        {t('hr.leaveBalance.byMonth')}
      </h4>
      <GridTable table={balanceTable} emptyText={t('hr.leaveLedger.noBalance')} />

      <div className="tab-toolbar" style={{ marginTop: 20 }}>
        <h3 className="tab-section-title" style={{ margin: 0, flex: 1 }}>
          {t('hr.leaveLedger.ledger')}
        </h3>
        <Button leftSection={<IconPlus size={16} />} onClick={openPost}>
          {t('hr.leaveLedger.post')}
        </Button>
      </div>

      <GridTable table={ledgerTable} emptyText={t('hr.leaveLedger.noMovements')} />

      <Modal
        opened={popupVisible}
        onClose={() => setPopupVisible(false)}
        title={t('hr.leaveLedger.postTitle')}
        size={460}
        centered
      >
        <div className="form-grid">
          <div className="form-field">
            <label className="form-label">{t('hr.leaveAdjust.leaveType')}</label>
            <Select
              data={assignableTypes.map((t) => ({ value: String(t.leaveTypeId), label: t.name }))}
              value={form.leaveTypeId != null ? String(form.leaveTypeId) : null}
              placeholder={t('hr.leaveAdjust.leaveTypePlaceholder')}
              allowDeselect={false}
              disabled={saving}
              error={fieldErrors.leaveTypeId}
              onChange={(v) =>
                setForm((f) => ({ ...f, leaveTypeId: v != null ? Number(v) : null }))
              }
            />
          </div>

          <div className="form-field">
            <label className="form-label">{t('hr.leaveLedger.col.movement')}</label>
            <Select
              data={MOVEMENT_TYPES.map((value) => ({ value, label: movementText(value) }))}
              value={form.movementType}
              allowDeselect={false}
              disabled={saving}
              onChange={(v) => setForm((f) => ({ ...f, movementType: v ?? '' }))}
            />
          </div>

          <div className="form-field">
            <label className="form-label">{t('hr.leaveLedger.daysLabel')}</label>
            <NumberInput
              value={form.days}
              step={0.5}
              decimalScale={2}
              allowNegative
              disabled={saving}
              error={fieldErrors.days}
              onChange={(v) => setForm((f) => ({ ...f, days: v }))}
            />
          </div>

          <div className="form-field">
            <label className="form-label">{t('hr.leaveLedger.effectiveDate')}</label>
            {/* Required (the RequiredRule's replacement checks it), so not clearable. */}
            <DatePickerInput
              valueFormat="DD/MM/YYYY"
              leftSection={<IconCalendar size={14} />}
              value={form.effectiveDate || null}
              disabled={saving}
              error={fieldErrors.effectiveDate}
              onChange={(v) => setForm((f) => ({ ...f, effectiveDate: v ?? '' }))}
            />
          </div>
        </div>

        <div className="form-field">
          <label className="form-label">{t('hr.leaveLedger.noteLabel')}</label>
          <Textarea
            value={form.note}
            minRows={2}
            disabled={saving}
            onChange={(e) => {
              const value = e.currentTarget.value
              setForm((f) => ({ ...f, note: value }))
            }}
          />
        </div>

        <div className="form-actions">
          <Button variant="default" onClick={() => setPopupVisible(false)} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? t('hr.leaveAdjust.posting') : t('hr.leaveLedger.postButton')}
          </Button>
        </div>
      </Modal>

      {adjustVisible && (
        <AdjustBalanceModal
          employeeId={employeeId}
          leaveTypes={assignableTypes}
          onClose={() => setAdjustVisible(false)}
          onPosted={refresh}
        />
      )}

      {/* The confirm dialog — devextreme/ui/dialog's confirm(), as a Mantine Modal. */}
      {confirmState && (
        <Modal
          opened
          onClose={() => settleConfirm(false)}
          title={confirmState.title}
          size={480}
          centered
        >
          <div>{confirmState.message}</div>
          <div className="form-actions">
            <Button variant="default" onClick={() => settleConfirm(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => settleConfirm(true)}>{t('common.ok')}</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
