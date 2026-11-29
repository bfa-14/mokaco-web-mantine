/* src/pages/payroll/PayrollRunDetailPage.tsx */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { createColumnHelper, flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table'
import type { ColumnFiltersState, SortingState } from '@tanstack/react-table'
import { ActionIcon, Button, Checkbox, Group, Pagination, Select, Table, Textarea, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Modal } from '../../components/dialogs'
import { IconRefresh, IconSearch } from '@tabler/icons-react'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { gridFilterFn, GridFilterRow, optionsFrom } from '../../components/grid/GridFilterRow'
import { GridHeaderContent } from '../../components/grid/GridHeaderFilter'
import { useLive } from '../../live/useLive'
import { useLiveEnabled } from '../../live/useLiveSettings'
import { payrollRunsService } from '../../services/payrollService'
import type { PayBasis, PayrollRunChanges, PayrollRunDetail, PayrollRunPerson, PayrollRunStaleness, PayslipRow } from '../../types/payroll'
import { dateTime } from '../workflow/workflowFormat'
import { SisPostingCard } from './SisPostingCard'
import {
  approveBody, canOfferApprove, dayAfter, earlyLockCutoff, isEarlyLock, summarizeStaleness,
} from './payrollRunRules'
import { approveState, basisKey, canSetBasis, ownChangeBlocked, payslipHref, peopleSetOtherwise, summarizeChanges } from './payrollEdits'
import { BasisModal, iso, payrollError, readinessCountsText, RunChangesList, showChangeResult, useIsPhone } from './payrollChangeUi'
import { payslipNotes, payslipWarning } from './payrollServerWords'
import './payroll.css'

const EMPTY_SLIPS: PayslipRow[] = []
const fmt = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const columnHelper = createColumnHelper<PayslipRow>()
const PAGE_SIZES = ['25', '50', '100']

/**
 * ONE RUN — the working surface. What it can DO is decided entirely by status:
 * a Draft generates and cancels; a Review regenerates and approves; an Approved
 * run shows NO mutation controls at all. Not disabled ones — none. A locked
 * month offering greyed-out "Regenerate" would whisper that regenerating is a
 * thing that happens to locked months. It is not.
 */
export default function PayrollRunDetailPage() {
  const { id } = useParams()
  const runId = Number(id)
  const navigate = useNavigate()
  /* THREE TRUSTS ON ONE PAGE. PAYROLL_VIEW got the reader in; generating and cancelling are
     PAYROLL_RUN; approving — which locks the month for ever — is PAYROLL_APPROVE. They are separate
     codes because they are separate acts: the person who prepares the figures is not always the
     person who signs them off, and this page is where that separation either holds or does not. */
  // `t` is the run's totals below; the translation function is `tr` on this page.
  const { t: tr } = useTranslation()
  const { hasPermission, user } = useAuth()
  const canRun = hasPermission(PERMISSION.PAYROLL_RUN)
  /* APPROVING IS THE OWNER'S (QA3 PAY-12 / WEB-15). PAYROLL_APPROVE reaches the endpoint — a General
     Manager holds it to record payments — but usp_PayrollRun_Approve admits the Owner alone, so the
     button is offered to the Owner and everybody else holding the code is told whose act it is. */
  const holdsApprove = hasPermission(PERMISSION.PAYROLL_APPROVE)
  const canApprove = canOfferApprove(user?.roles, holdsApprove)

  const [detail, setDetail] = useState<PayrollRunDetail | null>(null)
  const [slips, setSlips] = useState<PayslipRow[]>(EMPTY_SLIPS)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmApprove, setConfirmApprove] = useState(false)
  /** The Owner ticked "I am locking early" — reset every time the dialog opens. */
  const [earlyConfirmed, setEarlyConfirmed] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [warningsOnly, setWarningsOnly] = useState(false)
  /** What changed since the run was generated — the server's own comparison (see below). */
  const [staleness, setStaleness] = useState<PayrollRunStaleness | null>(null)
  const [sorting, setSorting] = useState<SortingState>([])
  const [globalFilter, setGlobalFilter] = useState('')
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  /* SCRIPT 128: everything changed by hand (the card), the pay basis dialog, and the Approve dialog's OWN copy of
     the list it showed - with the generation it describes, which is what the approval sends back. The page's
     `detail` is re-read on every live update; the dialog's copy is not, so the Owner approves what was shown. */
  const [changes, setChanges] = useState<PayrollRunChanges | null>(null)
  const [basisFor, setBasisFor] = useState<{ person: { employeeId: number; name: string; own: PayBasis | null } | null; ownPay?: boolean } | null>(null)
  const [snap, setSnap] = useState<{ generatedAt: string | null; changes: PayrollRunChanges | null } | undefined>(undefined)
  const [snapError, setSnapError] = useState<string | null>(null)
  const [ticked, setTicked] = useState(false)
  /** Script 130: the run's people before its first Generate, each with their pay basis and what holds their month back. */
  const [people, setPeople] = useState<PayrollRunPerson[] | null>(null)
  const phone = useIsPhone()
  const canBasis = hasPermission(PERMISSION.PAYROLL_BASIS_SET)

  // A failed read must not take the page down: the banner is an ADVISORY — Approve asks the same
  // question itself and refuses a stale run with the same names.
  const refreshStaleness = useCallback(() => {
    if (!runId) return
    payrollRunsService
      .staleness(runId)
      .then(setStaleness)
      .catch(() => setStaleness(null))
  }, [runId])

  const refresh = useCallback(() => {
    if (!runId) return
    Promise.all([payrollRunsService.get(runId), payrollRunsService.getPayslips(runId)])
      .then(([d, s]) => {
        setDetail(d)
        setSlips(s)
      })
      .catch((e) => setError(getErrorMessage(e)))
    refreshStaleness()
    // the card of changes made by hand: advisory too - an API without script 128 answers available: false
    payrollRunsService
      .changes(runId)
      .then(setChanges)
      .catch(() => setChanges(null))
    // script 130: the run's people (an API without the script answers available: false); none for a supplemental
    payrollRunsService
      .people(runId)
      .then((answer) => setPeople(answer.available ? answer.people : null))
      .catch(() => setPeople(null))
  }, [runId, refreshStaleness])
  useEffect(refresh, [refresh])

  // LIVE: another user regenerating or approving this run changes every total on the page; the
  // out-of-date banner re-reads with the same refetch, so it clears itself after a regenerate.
  const liveOn = useLiveEnabled('payroll')
  useLive(['payroll'], refresh, liveOn)
  // ...and it follows what the payslips are computed FROM: a day recorded or decided, a request
  // approved or taken back, a salary changed. Only the comparison is re-read, not the run.
  useLive(['attendance', 'workflow', 'hr'], refreshStaleness, liveOn)

  const h = detail?.header ?? null
  const t = detail?.totals ?? null

  const act = useCallback(
    async (fn: () => Promise<unknown>, closeDialogs = true) => {
      setBusy(true)
      setError(null)
      try {
        await fn()
        if (closeDialogs) {
          setConfirmApprove(false)
          setCancelOpen(false)
        }
        refresh()
      } catch (e) {
        setError(payrollError(e, tr)) // procedure refusals, in the page's language where they are payroll's own sentences
      } finally {
        setBusy(false)
      }
    },
    [refresh, tr],
  )

  /** The payslips that carry a warning (a negative net, no basic salary...), named in the Approve dialog. Not the live
   *  supplemental generator's "Off-cycle payment" note: it is on every payslip of such a run and warns of nothing (the
   *  run says it once, payroll.run.noStatutory). */
  const warned = useMemo(() => slips.filter((s) => payslipWarning(s.notes) != null), [slips])
  const gridData = useMemo(() => (warningsOnly ? warned : slips), [slips, warned, warningsOnly])

  /* ── WHAT CHANGED SINCE THE RUN WAS GENERATED (QA3 PAY-5 / REL-3) ───────────────────────────
   *
   * A payslip is computed from many things that keep moving after Generate: a day recorded or decided,
   * a leave approved or taken back, an advance, an expense, an adjustment signed, a salary changed, a
   * setting or a tax table edited. The server keeps a fingerprint of everything each payslip was
   * computed from and compares it with the data now — Approve refuses a run that no longer matches
   * ("Regenerate the run"), and this banner says so, and names what moved, BEFORE anybody presses it.
   * (It replaces the page's own guess from adjustment timestamps, which saw adjustments only.)
   *
   * Only while the run is open and generated: an approved run is history, a cancelled one is gone.
   */
  const isOpen = h?.status === 'Draft' || h?.status === 'Review'
  const stale = useMemo(
    () => summarizeStaleness(isOpen && h?.generatedAt ? staleness?.items : null),
    [staleness, isOpen, h?.generatedAt],
  )

  /* ── THE EARLY LOCK (QA3 PAY-3) ─────────────────────────────────────────────────────────────────
   * A primary is locked once its last day is over in Beirut. Before that the procedure refuses unless
   * the Owner asks for an early lock — so the dialog says what an early lock leaves out (the days after
   * the run's attendance cut-off are paid as scheduled; anything dated after it, or entered later, is not
   * paid by this run) and sends the flag only once the Owner ticked that they mean it. */
  const early = h != null && isEarlyLock(h, new Date())
  const cutoff = earlyLockCutoff(staleness?.generatedUpTo, new Date())

  /* ── SCRIPT 128: the pay basis and the changes made by hand ─────────────────────────────────────── */
  const changeSummary = useMemo(() => summarizeChanges(changes?.available ? changes : null), [changes])
  const viewerFull = Boolean(changes?.run?.viewerHasFullAccess)
  const mayBasis = canSetBasis(canBasis, h)
  const runBasis: PayBasis = changes?.run?.payBasis ?? 'Attendance'
  const setOtherwise = peopleSetOtherwise(changes?.employees, runBasis)
  const snapSummary = useMemo(() => summarizeChanges(snap?.changes ?? null), [snap])
  /* script 130: the run reads out of date (the banner's comparison, or a change saved after the last generation): Send to
     review and Approve are refused by the server, so the page says so before anybody presses them */
  const outOfDate = stale.isStale || Boolean(changes?.run?.changedSinceGenerated)
  const approval = approveState({
    loading: snap === undefined,
    snapshotGeneratedAt: snap === undefined ? undefined : snap.generatedAt,
    headerGeneratedAt: h?.generatedAt ?? null,
    changeCount: snapSummary.count,
    blocked: snapSummary.blocked,
    ticked,
    early,
    earlyConfirmed,
    stale: outOfDate,
  })

  /** Opens the Approve dialog with its own copy of the list (and of the generation it describes). */
  const openApprove = useCallback(() => {
    setEarlyConfirmed(false)
    setTicked(false)
    setSnap(undefined)
    setSnapError(null)
    setConfirmApprove(true)
    payrollRunsService
      .changes(runId)
      .then((c) => setSnap({ generatedAt: c.available ? (c.run?.generatedAt ?? null) : (detail?.header.generatedAt ?? null), changes: c.available ? c : null }))
      .catch((e) => setSnapError(payrollError(e, tr)))
  }, [runId, detail, tr])

  const columns = useMemo(
    () => [
      columnHelper.accessor('employeeName', { header: tr('payroll.run.col.employee') }),
      columnHelper.accessor('branchName', {
        header: tr('payroll.run.col.branch'),
        size: 120,
        meta: { filterOptions: optionsFrom(gridData, (r) => r.branchName) },
      }),
      /* SCRIPT 128: the person's pay basis (a dot when it is their own, the reason on hover; a click changes it and
         must not open the payslip) and their edits (amber while one waits or is not applied, red to confirm) */
      columnHelper.accessor((r) => r.payBasis ?? 'Attendance', {
        id: 'basis',
        header: tr('payroll.basis.column'),
        size: 110,
        cell: (c) => {
          const r = c.row.original
          const basis = basisKey(r.payBasis)
          const badge = (
            <span className={basis === 'Full' ? 'pr-chip pr-chip-full' : 'pr-chip'} title={r.basisReason ?? undefined}>
              {tr(`payroll.basis.short.${basis}`)}{r.basisIsOwn ? ' •' : ''}
            </span>
          )
          return mayBasis && !ownChangeBlocked(r.isViewerOwn, viewerFull) ? (
            <button type="button" className="pr-link-button pr-cell-button" aria-label={tr('payroll.basis.change')}
              onClick={(e) => { e.stopPropagation(); setBasisFor({ person: { employeeId: r.employeeId, name: r.employeeName, own: r.basisIsOwn ? basisKey(r.payBasis) : null }, ownPay: Boolean(r.isViewerOwn) }) }}>
              {badge}
            </button>
          ) : badge
        },
        meta: { filterText: (v) => tr(`payroll.basis.short.${basisKey(v as string)}`) },
      }),
      columnHelper.accessor((r) => r.editCount ?? 0, {
        id: 'edits',
        header: tr('payroll.edit.column'),
        size: 80,
        cell: (c) => {
          const r = c.row.original
          if (!r.editCount) return ''
          const cls = r.changedCount ? 'pr-count pr-count-red' : r.waitingCount || r.notAppliedCount ? 'pr-count pr-count-amber' : 'pr-count'
          return <span className={cls}>{r.editCount}</span>
        },
      }),
      /* script 130: on full salary the days are not deducted - said in the cell, so the grid and the payslip agree */
      columnHelper.accessor('paidDayFraction', {
        header: tr('payroll.run.col.days'),
        size: 70,
        cell: (c) => {
          const v = c.getValue()
          if (basisKey(c.row.original.payBasis) !== 'Full') return v
          return <span className="pr-muted pr-nowrap" title={tr('payroll.slip.attNotDeducted')}>{v ?? '—'} · {tr('payroll.run.daysNotDeducted')}</span>
        },
        meta: { filterText: (v, row) => (basisKey(row.payBasis) === 'Full' ? `${v ?? '—'} · ${tr('payroll.run.daysNotDeducted')}` : String(v ?? '')) },
      }),
      columnHelper.accessor('overtimeMinutes', { header: tr('payroll.run.col.otMin'), size: 80 }),
      // Money columns group thousands and print an em-dash for null, so all four match on what
      // they print — a payroll figure is always four digits or more, where raw and printed differ.
      columnHelper.accessor('grossUsd', {
        header: tr('payroll.run.col.grossUsd'),
        cell: (c) => fmt(c.getValue()),
        meta: { filterText: fmt },
      }),
      columnHelper.accessor('grossLbp', {
        header: tr('payroll.run.col.grossLbp'),
        cell: (c) => fmt(c.getValue()),
        meta: { filterText: fmt },
      }),
      columnHelper.accessor('netUsd', {
        header: tr('payroll.run.col.netUsd'),
        cell: (c) => <b>{fmt(c.getValue())}</b>,
        meta: { filterText: fmt },
      }),
      columnHelper.accessor('netLbp', {
        header: tr('payroll.run.col.netLbp'),
        cell: (c) => <b>{fmt(c.getValue())}</b>,
        meta: { filterText: fmt },
      }),
      columnHelper.display({
        id: 'warn',
        header: '⚠',
        size: 44,
        cell: (c) => {
          const n = payslipNotes(c.row.original.notes, tr).warning
          return n ? <span title={n}>⚠</span> : null
        },
      }),
      // An UNPAID payslip prints a dash whatever paymentMethod holds, so the match has to be on
      // the printed value — filtering the raw column would claim people were paid who were not.
      columnHelper.accessor('paymentMethod', {
        header: tr('payroll.run.col.paid'),
        size: 80,
        cell: (c) => {
          const d = c.row.original
          return d.paidAt ? tr(`payroll.mine.method.${d.paymentMethod}`, { defaultValue: d.paymentMethod ?? '' }) : '—'
        },
        meta: { filterText: (v, row) =>
          row.paidAt ? tr(`payroll.mine.method.${String(v ?? '')}`, { defaultValue: String(v ?? '') }) : '—' },
      }),
    ],
    // `gridData` only feeds the Branch dropdown's option list.
    [gridData, tr, mayBasis, viewerFull],
  )

  const table = useReactTable({
    data: gridData,
    columns,
    // script 130: a supplemental run has no pay basis, so no Basis column
    state: { sorting, globalFilter, columnFilters, columnVisibility: { basis: h?.runType !== 'Supplemental' } },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    // The one shared filter function: the funnel's ticked values AND the filter row's text,
    // both tested against the same displayed string. Per-column formatting lives in meta.filterText.
    defaultColumn: { filterFn: gridFilterFn },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 25 } },
    getRowId: (r) => String(r.payslipId),
  })

  const pageCount = table.getPageCount()
  const pageIndex = table.getState().pagination.pageIndex
  const pageSize = table.getState().pagination.pageSize
  const totalRows = table.getFilteredRowModel().rows.length

  if (!h) {
    return (
      <div>
        <div className="page-head"><h1 className="page-title">{tr('payroll.run.pageTitle')}</h1></div>
        {error ? <div className="wf-balance-warn">{error}</div> : <p>{tr('payroll.run.loading')}</p>}
      </div>
    )
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{tr('payroll.run.heading', { period: h.periodYearMonth })}</h1>
          <p className="page-subtitle">
            <span className={
              h.status === 'Approved' ? 'pr-chip pr-chip-approved'
              : h.status === 'Review' ? 'pr-chip pr-chip-review'
              : h.status === 'Cancelled' ? 'pr-chip pr-chip-cancelled' : 'pr-chip'
            }>
              {h.status === 'Approved' ? `🔒 ${tr('payroll.status.Approved')}` : tr(`payroll.status.${h.status}`, { defaultValue: h.status })}
            </span>
            {'  '}· {tr('payroll.run.primaryCurrency', { currency: h.primaryCurrency })}
            {h.runType === 'Supplemental' && <> · {tr('payroll.runType.SupplementalLong')}</>}
            {h.generatedAt && <> · {tr('payroll.run.generated')} <bdi>{dateTime(h.generatedAt)}</bdi></>}
          </p>
          {/* SCRIPT 128: the run's pay basis, how many people are set the other way, and "Change…" */}
          {h.runType === 'Primary' && changes?.available && (
            <p className="page-subtitle pr-basis-line">
              <span className={runBasis === 'Full' ? 'pr-chip pr-chip-full' : 'pr-chip'}>
                {tr('payroll.basis.title')}: {tr(`payroll.basis.${runBasis}`)}
              </span>
              {/* script 130: only the people whose own basis differs from the run's */}
              {setOtherwise > 0 && <> · {tr('payroll.basis.others', { count: setOtherwise })}</>}
              {mayBasis && (
                <>
                  {' '}
                  <Button size="compact-sm" variant="subtle" onClick={() => setBasisFor({ person: null })}>{tr('payroll.basis.change')}</Button>
                </>
              )}
            </p>
          )}
        </div>
        <div className="page-head-actions">
          <ActionIcon variant="default" size="lg" aria-label={tr('common.refresh')} onClick={refresh}>
            <IconRefresh size={16} />
          </ActionIcon>
        </div>
      </div>

      {h.status === 'Approved' && (
        <div className="pr-lock-banner">
          {tr('payroll.run.lockedBanner', { at: iso(h.lockedAt ? dateTime(h.lockedAt) : ''), by: iso(h.approvedBy) })}{' '}
          {/* An adjustment is a request now, so this goes to the chain, not to a form. The period
              and the run being corrected are no longer prefilled — the request form defaults to the
              current month and lists the locked runs itself. */}
          <Link to="/requests/new?type=PAYROLL_ADJUSTMENT">
            {tr('payroll.run.newAdjustment')}
          </Link>
        </div>
      )}
      {h.status === 'Cancelled' && (
        <div className="wf-balance-warn">{tr('payroll.run.cancelled', { reason: iso(h.cancelReason) })}</div>
      )}

      {/* frozen rates */}
      {detail!.rates.length > 0 && (
        <div className="pr-card">
          <div className="pr-card-title">{tr('payroll.run.ratesTitle')}</div>
          {/* QA3 REL-11: a Draft re-reads its rates as of the period end at every Generate; from Review on
              the snapshot is frozen. Say which, so the figures below are read for what they are. */}
          {(h.status === 'Draft' || h.status === 'Review') && (
            <div className="pr-muted">
              {h.status === 'Draft' ? tr('payroll.run.ratesDraft') : tr('payroll.run.ratesFrozen')}
            </div>
          )}
          {detail!.rates.map((r) => (
            <div key={`${r.fromCurrency}${r.toCurrency}`}>
              {/* the equation is one left-to-right unit: in an Arabic line its parts would otherwise swap sides */}
              {tr('payroll.run.rateLine', { equation: iso(`1 ${r.toCurrency} = ${fmt(1 / r.rate)} ${r.fromCurrency}`), type: iso(r.rateType), date: iso(r.sourceEffectiveDate.slice(0, 10)) })}
            </div>
          ))}
        </div>
      )}

      {/* totals per currency, never merged */}
      {t && t.payslipCount > 0 && (
        <div className="pr-card">
          <div className="pr-card-title">{tr('payroll.run.totalsTitle', { count: t.payslipCount })}</div>
          <table className="pr-totals">
            <thead><tr><th /><th>USD</th><th>LBP</th></tr></thead>
            <tbody>
              <tr><td>{tr('payroll.run.gross')}</td><td>{fmt(t.grossUsd)}</td><td>{fmt(t.grossLbp)}</td></tr>
              <tr><td>{tr('payroll.run.deductions')}</td><td>{fmt(t.deductionsUsd)}</td><td>{fmt(t.deductionsLbp)}</td></tr>
              <tr className="pr-totals-net"><td>{tr('payroll.run.net')}</td><td>{fmt(t.netUsd)}</td><td>{fmt(t.netLbp)}</td></tr>
              {/* An off-cycle run computes no statutory contributions, so this row is always zero.
                  Printing a row of zeroes invites the reading that the employer owed nothing this
                  month, when the truth is that this run never asked the question. */}
              {h.runType !== 'Supplemental' && (
                <tr><td>{tr('payroll.run.employerCost')}</td><td>{fmt(t.employerCostUsd)}</td><td>{fmt(t.employerCostLbp)}</td></tr>
              )}
            </tbody>
          </table>
          <div className="pr-muted">{tr('payroll.run.totalNet', { amount: iso(fmt(t.netPrimary)), currency: h.primaryCurrency })}</div>
          {h.runType === 'Supplemental' && (
            <div className="pr-muted">{tr('payroll.run.noStatutory')}</div>
          )}
          {warned.length > 0 && (
            <button className="pr-warn-link" onClick={() => setWarningsOnly((v) => !v)}>
              {tr('payroll.run.warnings', { count: warned.length })} — {warningsOnly ? tr('payroll.run.showAll') : tr('payroll.run.showOnly')}
            </button>
          )}
        </div>
      )}

      {/* SCRIPT 127: the run's posting to the SIS expenses - automatic after the approval; the card shows where it
          stands, the rows, and Retry / Post to SIS for whoever may. It renders nothing for a draft. */}
      <SisPostingCard runId={runId} runStatus={h.status} />

      {/* actions by status — an approved run renders none of these */}
      {error && <div className="wf-balance-warn" dir="auto">{error}</div>}

      {/* THE FACT IS SHOWN TO EVERYONE; THE FIX ONLY TO WHOEVER CAN APPLY IT. A reader without
          PAYROLL_RUN still needs to know these payslips no longer match their data — that is exactly
          the kind of thing they are reading the run to find — so the sentence stays and only the
          Regenerate button goes. */}
      {stale.isStale && (
        <div className="wf-balance-warn">
          <b>{tr('payroll.run.staleTitle')}</b>
          <div>
            {stale.peopleCount > 0
              ? tr('payroll.run.staleBody', { count: stale.peopleCount })
              : tr('payroll.run.staleRunWideOnly')}
          </div>
          {stale.people.length > 0 && (
            <ul style={{ margin: '6px 0' }}>
              {stale.people.map((p) => (
                <li key={p.employeeId}>
                  {p.name}: {p.sources.map((src) => tr(`payroll.run.source.${src}`)).join(', ')}
                </li>
              ))}
              {stale.morePeople > 0 && <li>{tr('payroll.run.staleMore', { count: stale.morePeople })}</li>}
            </ul>
          )}
          {stale.runWide && stale.peopleCount > 0 && <div>{tr('payroll.run.staleRunWide')}</div>}
          {canRun ? (
            <Button
              size="compact-sm"
              mt={6}
              disabled={busy}
              onClick={() => act(() => payrollRunsService.generate(runId), false)}
            >
              {tr('payroll.run.staleRegenerate')}
            </Button>
          ) : (
            <div className="pr-muted">{tr('payroll.run.staleReaderHint')}</div>
          )}
        </div>
      )}

      {h.status === 'Draft' && canRun && h.generatedAt && outOfDate && (
        <div className="pr-muted">{tr('payroll.run.sendStale')}</div>
      )}
      <div className="pr-actions">
        {h.status === 'Draft' && (
          <>
            {/* Same endpoint either way — the server routes on the run's own type. Only the LABEL
                changes, because "Generate payslips" undersells what an off-cycle run does: it pays
                signed adjustments and nothing else. */}
            {canRun && (
              <>
                <Button
                  disabled={busy}
                  onClick={() => act(() => payrollRunsService.generate(runId), false)}
                >
                  {h.runType === 'Supplemental'
                    ? tr('payroll.run.generateSupplemental')
                    : h.generatedAt ? tr('payroll.run.regenerateFull') : tr('payroll.run.generate')}
                </Button>
                {/* script 130: a run that reads out of date is refused by the server; regenerate it first */}
                <Button variant="default" disabled={busy || !h.generatedAt || outOfDate}
                  title={outOfDate ? tr('payroll.run.sendStale') : undefined}
                  onClick={() => act(() => payrollRunsService.sendToReview(runId), false)}>
                  {tr('payroll.run.sendToReview')}
                </Button>
                <Button variant="subtle" disabled={busy} onClick={() => setCancelOpen(true)}>
                  {tr('payroll.run.cancelRun')}
                </Button>
              </>
            )}
            {/* Raised as a request: HR states it, the Owner signs it, and the approval is what
                creates the row. Regenerate afterwards and it appears as a line. Left open to every
                reader — raising a request needs no payroll trust at all, and the chain decides. */}
            <Link to="/requests/new?type=PAYROLL_ADJUSTMENT">
              {tr('payroll.run.addOneOff')}
            </Link>
          </>
        )}
        {h.status === 'Review' && (
          <>
            {canRun && (
              <Button variant="default" disabled={busy}
                onClick={() => act(() => payrollRunsService.generate(runId), false)}>
                {tr('payroll.run.regenerate')}
              </Button>
            )}
            {/* THE LOCK. Its own code, and hidden rather than disabled — a greyed-out "Approve &
                lock" on a month somebody may never approve is an invitation to go looking for the
                permission to press it. */}
            {canApprove && (
              <Button disabled={busy} onClick={openApprove}>
                {tr('payroll.approve.open')}
              </Button>
            )}
            {!canApprove && holdsApprove && (
              <span className="pr-muted">{tr('payroll.run.awaitingOwner')}</span>
            )}
            {canRun && (
              <Button variant="subtle" disabled={busy} onClick={() => setCancelOpen(true)}>
                {tr('payroll.run.cancelRun')}
              </Button>
            )}
            {/* Still open, so an adjustment can still reach this period — but it has to be signed
                first, and approving this run closes the door. */}
            <Link to="/requests/new?type=PAYROLL_ADJUSTMENT">
              {tr('payroll.run.addOneOff')}
            </Link>
          </>
        )}
      </div>

      {/* SCRIPT 130: BEFORE THE FIRST GENERATE, the people the run will pay - each with their pay basis ("Change…" sets one
          person's before any payslip exists) and what holds their month back. The cheap path for a month whose attendance
          is not ready: the run on full salary, and only the people who are ready set to attendance. */}
      {h.runType === 'Primary' && h.status === 'Draft' && !h.generatedAt && people && people.length > 0 && (
        <div className="pr-card">
          <div className="pr-card-title">{tr('payroll.people.title', { count: people.length })}</div>
          <div className="pr-muted">{tr(mayBasis ? 'payroll.people.hintSet' : 'payroll.people.hint')}</div>
          <ul className="pr-people">
            {people.map((p) => {
              const own = p.isOwn ? basisKey(p.basis) : null
              /* one's own row, as in the Basis column: only the Owner and the Admin change it, with the red note (O1) */
              const ownBlocked = ownChangeBlocked(p.isViewerOwn, viewerFull || Boolean(user?.fullAccess))
              const chip = (
                <span className={basisKey(p.basis) === 'Full' ? 'pr-chip pr-chip-full' : 'pr-chip'} title={p.ownReason ?? undefined}>
                  {tr(`payroll.basis.short.${basisKey(p.basis)}`)}{p.isOwn ? ' •' : ''}
                </span>
              )
              return (
                <li key={p.employeeId} className="pr-person">
                  <div className="pr-person-name">
                    <bdi>{p.employeeName}</bdi>{p.branchName && <span className="pr-muted"> · <bdi>{p.branchName}</bdi></span>}
                    {mayBasis && ownBlocked && <div className="pr-muted">{tr('payroll.people.ownBlocked')}</div>}
                  </div>
                  <div className="pr-person-basis">
                    {mayBasis && !ownBlocked ? (
                      <button type="button" className="pr-link-button pr-cell-button" aria-label={tr('payroll.basis.change')}
                        onClick={() => setBasisFor({ person: { employeeId: p.employeeId, name: p.employeeName, own }, ownPay: Boolean(p.isViewerOwn) })}>
                        {chip}
                      </button>
                    ) : chip}
                  </div>
                  <div className={p.isReady ? 'pr-person-ready' : basisKey(p.basis) === 'Attendance' ? 'pr-person-ready pr-red-text' : 'pr-person-ready pr-muted'}>
                    {p.isReady ? tr('payroll.people.ready') : tr('payroll.people.notReady', { counts: readinessCountsText(p, tr) })}
                  </div>
                </li>
              )
            })}
          </ul>
          {people.some((p) => p.isOwn) && <div className="pr-muted">{tr('payroll.basis.dotLegend')}</div>}
        </div>
      )}

      {/* SCRIPT 128: EVERYTHING CHANGED BY HAND - the run's pay basis, the people paid the other way, every line
          edited or added (computed -> new, the effect, the reason, who and when, its state), and the record. Never
          cut: the Owner reads it here and again, as the same list, in the Approve dialog. */}
      {changes?.available && changes.run && (
        <div className="pr-card">
          <div className="pr-card-title">{tr('payroll.changes.title', { count: changeSummary.count })}</div>
          <RunChangesList changes={changes} history />
        </div>
      )}

      {/* payslips */}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <Group justify="flex-end" p="xs">
          <TextInput
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.currentTarget.value)}
            placeholder={tr('payroll.run.search')}
            leftSection={<IconSearch size={14} />}
            w={220}
            size="xs"
          />
        </Group>
        {/* SCRIPT 128: what the dot after a pay basis means - said on the page, a phone has no hover */}
        {slips.some((s) => s.basisIsOwn) && <div className="pr-muted pr-grid-legend">{tr('payroll.basis.dotLegend')}</div>}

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
                  <Table.Td colSpan={columns.length}>
                    <div className="empty-hint" style={{ padding: 16 }}>
                      {h.generatedAt ? tr('payroll.run.noPayslips') : tr('payroll.run.notGenerated')}
                    </div>
                  </Table.Td>
                </Table.Tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <Table.Tr
                    key={row.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(payslipHref(row.original.payslipId, runId, row.original.employeeId))}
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
            {tr('common.pageInfo', { from: totalRows === 0 ? 0 : pageIndex * pageSize + 1, to: Math.min((pageIndex + 1) * pageSize, totalRows), total: totalRows })}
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

      {/* approve confirmation — states the consequence */}
      <Modal
        opened={confirmApprove}
        onClose={() => setConfirmApprove(false)}
        title={tr('payroll.approve.title')}
        size={640}
        fullScreen={phone}
        centered
      >
        <p>{tr('payroll.approve.body', { period: h.periodYearMonth })}</p>
        {/* SCRIPT 128: the list of changes made by hand, the dialog's own copy - with the tick that says it was read */}
        {snapError && <div className="wf-balance-warn">{snapError}</div>}
        {snap === undefined && !snapError && <p className="pr-muted">{tr('payroll.approve.loading')}</p>}
        {snap?.changes && snapSummary.count > 0 && (
          <div className="pr-approve-changes">
            <div className="pr-card-title">{tr('payroll.approve.changesTitle', { count: snapSummary.count })}</div>
            <div className="pr-approve-scroll">
              <RunChangesList changes={snap.changes} link={false} />
            </div>
            <Checkbox mt={8} checked={ticked} disabled={busy}
              label={tr('payroll.approve.changesConfirm', { count: snapSummary.count })}
              onChange={(e) => { const v = e.currentTarget.checked; setTicked(v) }} />
          </div>
        )}
        {approval === 'Reload' && (
          <div className="pr-red-note">
            {tr('payroll.approve.reload')}{' '}
            <Button size="compact-sm" variant="light" onClick={openApprove}>{tr('payroll.approve.reloadButton')}</Button>
          </div>
        )}
        {/* script 130: the run reads out of date - the server refuses Approve; say why, and what changed */}
        {approval === 'Stale' && (
          <div className="pr-red-note">
            <b>{tr('payroll.approve.stale')}</b>
            {stale.people.length > 0 && (
              <ul className="pr-approve-warnings">
                {stale.people.map((p) => (
                  <li key={p.employeeId}><bdi>{p.name}</bdi>: {p.sources.map((src) => tr(`payroll.run.source.${src}`)).join(tr('payroll.server.listJoin'))}</li>
                ))}
                {stale.morePeople > 0 && <li>{tr('payroll.run.staleMore', { count: stale.morePeople })}</li>}
              </ul>
            )}
            {stale.runWide && <div>{tr('payroll.run.staleRunWide')}</div>}
          </div>
        )}
        {approval === 'Blocked' && <div className="pr-red-note">{tr('payroll.approve.notReady')}</div>}
        {/* SCRIPT 128: a hand edit can leave a payslip with a negative net or another warning - named before the lock */}
        {warned.length > 0 && (
          <div className="pr-red-note">
            <b>{tr('payroll.approve.warnings', { count: warned.length })}</b>
            <ul className="pr-approve-warnings">
              {warned.map((s) => <li key={s.payslipId}><bdi>{s.employeeName}</bdi>: <bdi>{payslipNotes(s.notes, tr).warning}</bdi></li>)}
            </ul>
          </div>
        )}
        {early && (
          <div className="wf-balance-warn">
            <b>{tr('payroll.run.earlyTitle')}</b>
            <div>
              {tr('payroll.run.earlyBody', {
                period: h.periodYearMonth,
                end: h.periodEnd.slice(0, 10),
                next: dayAfter(h.periodEnd),
                cutoff,
              })}
            </div>
            <Checkbox
              mt={8}
              checked={earlyConfirmed}
              disabled={busy}
              label={tr('payroll.run.earlyConfirm', { period: h.periodYearMonth })}
              onChange={(e) => setEarlyConfirmed(e.currentTarget.checked)}
            />
          </div>
        )}
        {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
        <div className="pr-actions">
          <Button
            disabled={busy || approval !== 'Ready'}
            onClick={() => act(() => payrollRunsService.approve(runId, approveBody(early, earlyConfirmed, snap?.generatedAt)))}
          >
            {busy ? tr('payroll.approve.approving') : early ? tr('payroll.run.approveEarly') : tr('payroll.approve.approve')}
          </Button>
          <Button variant="subtle" onClick={() => setConfirmApprove(false)}>{tr('payroll.approve.back')}</Button>
        </div>
      </Modal>

      {/* cancel with required reason */}
      <Modal
        opened={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={tr('payroll.cancel.title')}
        size={480}
        fullScreen={phone}
        centered
      >
        <p>{tr('payroll.cancel.body', { period: h.periodYearMonth })}</p>
        {/* SCRIPT 128: nothing made by hand travels to a new run */}
        {changeSummary.count > 0 && <p className="pr-red-text">{tr('payroll.changes.cancelNote', { count: changeSummary.count })}</p>}
        <Textarea value={cancelReason} minRows={2}
          placeholder={tr('payroll.cancel.reasonPlaceholder')} disabled={busy}
          onChange={(e) => setCancelReason(e.currentTarget.value)} />
        {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
        <div className="pr-actions">
          <Button color="red" disabled={busy || cancelReason.trim() === ''}
            onClick={() => act(() => payrollRunsService.cancel(runId, cancelReason.trim()))}>
            {tr('payroll.cancel.confirm')}
          </Button>
          <Button variant="subtle" onClick={() => setCancelOpen(false)}>{tr('payroll.approve.back')}</Button>
        </div>
      </Modal>

      {/* SCRIPT 128: the run's pay basis, or one person's - mounted only while open, so it starts afresh */}
      {basisFor && (
        <BasisModal
          opened
          onClose={() => setBasisFor(null)}
          runId={runId}
          person={basisFor.person}
          runBasis={runBasis}
          ownPay={basisFor.ownPay}
          onDone={(result) => { showChangeResult(result, tr); refresh() }}
        />
      )}
    </div>
  )
}
