/* src/pages/payroll/PayslipPage.tsx — the document, on screen and on paper. */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ActionIcon, Button, Select, TextInput } from '@mantine/core'
import { IconPencil, IconPrinter } from '@tabler/icons-react'
import { ApiError } from '../../api/client'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { useLive } from '../../live/useLive'
import { useLiveEnabled } from '../../live/useLiveSettings'
import { adjustmentsService, payrollRunsService, payslipsService } from '../../services/payrollService'
import type {
  LineEditRow, PayrollChangeResult, PayrollComponentType, PayslipChanges, PayslipDetail, PayslipLine, PayslipShortDays,
} from '../../types/payroll'
import { dateTime } from '../workflow/workflowFormat'
import { basisKey, canEditLines, canSetBasis, hasStatutoryEdit, ownChangeBlocked, payslipBasisNote, payslipHref, readEdit } from './payrollEdits'
import type { LineEditTarget } from './payrollChangeUi'
import {
  AddLineModal, BasisModal, effectText, FirstChange, iso, LineEditModal, money, payrollError, PutBackModal, showChangeResult,
} from './payrollChangeUi'
import { payslipLineNote, payslipNotes } from './payrollServerWords'
import { isShortDaysLine, listDiffersFromLine } from './payslipShortDays'
import { formatDayLabel, formatMinutes, formatTime, statusText } from '../attendance/attendanceFormat'
import { fmtLocalDate } from '../hr/hrFormat'
import { canRecordPayment } from './payrollRunRules'
import './payroll.css'

const METHODS = ['Bank', 'Cash'] as const
const fmt = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const CATEGORY_ORDER: PayslipLine['category'][] = ['Earning', 'Deduction', 'EmployerCost']

/** Where a line's source can be inspected. Request-backed types get a badge; advance/adjustment link to
 *  their admin pages — for a PAYROLL_VIEW reader only: an employee reading their own payslip cannot open
 *  them, so they get the same words without a link that would end on No access. */
function sourceBadge(l: PayslipLine, period: string, canLink: boolean, t: TFunction) {
  switch (l.sourceType) {
    // script 128: a line HR added by hand - "Added" for payroll readers only; the employee reads final figures, never
    // an edit mark (O5)
    case 'Manual': return canLink ? <span className="pr-src">{t('payroll.edit.added')}</span> : null
    case 'Advance':
      return canLink
        ? <Link className="pr-src" to="/payroll/advances">{t('payroll.slip.src.advance', { id: l.sourceId })}</Link>
        : <span className="pr-src">{t('payroll.slip.src.advance', { id: l.sourceId })}</span>
    case 'Adjustment':
      return canLink
        ? <Link className="pr-src" to={`/payroll/adjustments?period=${period}`}>{t('payroll.slip.src.adjustment', { id: l.sourceId })}</Link>
        : <span className="pr-src">{t('payroll.slip.src.adjustment', { id: l.sourceId })}</span>
    case 'Salary':
    case 'Statutory':
    case 'Attendance':
      return <span className="pr-src">{t(`payroll.slip.src.${l.sourceType}`)}</span>
    default: {
      // Holiday work, the leave balance paid on termination… come from the month, not from one record: no '#'.
      const source = t(`payroll.slip.src.${l.sourceType}`, { defaultValue: l.sourceType.toLowerCase() })
      return <span className="pr-src">{l.sourceId != null ? t('payroll.slip.src.withId', { source, id: l.sourceId }) : source}</span>
    }
  }
}

/**
 * THE DAYS BEHIND "N DAY(S) SHORT" (script 109): opened under the line on request, by the same rule as the line.
 * If attendance changed after the run was generated the total differs from the line, and the table says so.
 */
function ShortDaysPanel({ payslipId, colSpan }: { payslipId: number; colSpan: number }) {
  const { t } = useTranslation()
  const [data, setData] = useState<PayslipShortDays | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    payslipsService
      .shortDays(payslipId)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(getErrorMessage(e)))
    return () => {
      cancelled = true
    }
  }, [payslipId])
  return (
    <tr className="pr-shortdays-row">
      <td colSpan={colSpan}>
        {error ? (
          <div className="wf-balance-warn">{error}</div>
        ) : !data ? (
          <div className="pr-muted">{t('payroll.shortDays.loading')}</div>
        ) : !data.available ? (
          <div className="pr-muted">{t('payroll.shortDays.unavailable')}</div>
        ) : data.days.length === 0 ? (
          <div className="pr-muted">{t('payroll.shortDays.none')}</div>
        ) : (
          <>
            <div className="pr-muted">
              {t('payroll.shortDays.counted', {
                from: formatDayLabel(data.countedFrom),
                to: formatDayLabel(data.countedUpTo),
              })}
            </div>
            <table className="pr-lines pr-shortdays">
              <thead>
                <tr>
                  <th>{t('payroll.shortDays.date')}</th>
                  <th>{t('payroll.shortDays.status')}</th>
                  <th>{t('payroll.shortDays.times')}</th>
                  <th className="num">{t('payroll.shortDays.worked')}</th>
                  <th className="num">{t('payroll.shortDays.counts')}</th>
                </tr>
              </thead>
              <tbody>
                {data.days.map((d) => (
                  <tr key={d.workDate}>
                    <td>{formatDayLabel(d.workDate)}</td>
                    <td>{statusText(d.status)}</td>
                    <td>{d.firstInUtc || d.lastOutUtc ? `${formatTime(d.firstInUtc)}–${formatTime(d.lastOutUtc)}` : '—'}</td>
                    <td className="num">
                      {t('payroll.shortDays.workedOf', { worked: formatMinutes(d.workedMinutes), standard: formatMinutes(d.standardMinutes) })}
                    </td>
                    <td className="num">{d.missingDays.toFixed(2)}</td>
                  </tr>
                ))}
                <tr className="pr-shortdays-total">
                  <td colSpan={4}>{t('payroll.shortDays.total', { count: data.days.length })}</td>
                  <td className="num">{data.totalMissingDays.toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
            {listDiffersFromLine(data.totalMissingDays, data.lineQuantity) && (
              <div className="wf-balance-warn">
                {t('payroll.shortDays.differs', { line: (data.lineQuantity ?? 0).toFixed(2), now: data.totalMissingDays.toFixed(2) })}
              </div>
            )}
          </>
        )}
      </td>
    </tr>
  )
}

export default function PayslipPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [openShortDays, setOpenShortDays] = useState(false)
  const { id } = useParams()
  const payslipId = Number(id)
  /* the link's run and person (payslipHref): a link kept from before a regenerate still finds the person's payslip, or at
     least the run; `mine` = opened from My payslips (below) */
  const [search] = useSearchParams()
  const linkRunId = Number(search.get('run')) || null
  const linkEmployeeId = Number(search.get('emp')) || null
  const mineView = search.get('mine') === '1'
  /* TWO READERS (QA3 WEB-15). A PAYROLL_VIEW holder reads any payslip and may follow it into the run,
     the advances and the adjustments; the employee it is about reads their own once the month is
     approved, and gets no link into pages that would refuse them. Recording the payment is
     PAYROLL_APPROVE (QA3 WEB-14) — the endpoint's own code, so the form appears only where it works.
     SCRIPT 128: the changes made by hand (reasons, who, when) are read by PAYROLL_VIEW holders only; the
     employee sees the final figures and one neutral sentence about the pay basis. */
  const { hasPermission } = useAuth()
  /* SCRIPT 130 (O5): opened from My payslips, the payslip shows the final figures only - for everybody, HR, a manager or
     the Admin who also reads payroll included: no edit marks, no reasons, no links into the payroll pages, no payment
     form. The run page's links keep everything. */
  const canViewPayroll = hasPermission(PERMISSION.PAYROLL_VIEW) && !mineView
  const canApprove = hasPermission(PERMISSION.PAYROLL_APPROVE) && !mineView
  const holdsLineEdit = hasPermission(PERMISSION.PAYROLL_LINE_EDIT) && !mineView
  const holdsBasis = hasPermission(PERMISSION.PAYROLL_BASIS_SET) && !mineView
  const [detail, setDetail] = useState<PayslipDetail | null>(null)
  const [changes, setChanges] = useState<PayslipChanges | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [method, setMethod] = useState<'Bank' | 'Cash'>('Bank')
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [editTarget, setEditTarget] = useState<LineEditTarget | null>(null)
  const [putBack, setPutBack] = useState<LineEditRow | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [basisOpen, setBasisOpen] = useState(false)
  const [componentTypes, setComponentTypes] = useState<PayrollComponentType[]>([])
  /* EVERY SAVE RENUMBERS THE PAYSLIPS (script 128): somebody else's change regenerates the run, and this id is gone.
     The page remembers whose payslip it showed and follows the person to the new id instead of showing an error. */
  const [gone, setGone] = useState(false)

  const refresh = useCallback(() => {
    payslipsService.get(payslipId)
      .then((d) => {
        setDetail(d)
        setError(null)
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setGone(true)
        else setError(payrollError(e, t))
      })
  }, [payslipId, t])
  /* script 128: the changes made by hand, with their reasons - payroll readers only, never the employee. Re-read with
     every reading of the document (each one is a new object), so a live refresh brings both. */
  useEffect(() => {
    if (!canViewPayroll || !detail) return
    let cancelled = false
    payslipsService.changes(detail.payslip.payslipId)
      .then((c) => { if (!cancelled) setChanges(c) })
      .catch(() => { if (!cancelled) setChanges(null) })
    return () => { cancelled = true }
  }, [canViewPayroll, detail])
  useEffect(refresh, [refresh])
  /* the id is gone: follow the person whose payslip this page showed (still in `detail`), or the run and person the link
     carries (script 130: a link kept from before a regenerate), to their payslip now. Nothing to follow, or no payslip
     for them now: the page says so, with a link to the run when it is known (below). */
  const [goneNotFound, setGoneNotFound] = useState(false)
  const followRunId = detail?.payslip.payrollRunId ?? linkRunId
  const followEmployeeId = detail?.payslip.employeeId ?? linkEmployeeId
  useEffect(() => {
    if (!gone || followRunId == null || followEmployeeId == null || !canViewPayroll) return
    let cancelled = false
    payrollRunsService.findPayslip(followRunId, followEmployeeId)
      .then((f) => {
        if (cancelled) return
        setGone(false)
        navigate(payslipHref(f.payslipId, followRunId, followEmployeeId), { replace: true })
      })
      .catch(() => { if (!cancelled) setGoneNotFound(true) })
    return () => { cancelled = true }
  }, [gone, followRunId, followEmployeeId, canViewPayroll, navigate])
  // LIVE (QA3 WEB-16): a regenerate, an approval or a payment recorded by somebody else changes this
  // document — a payslip left open must not keep printing yesterday's figures.
  useLive(['payroll'], refresh, useLiveEnabled('payroll'))

  const p = detail?.payslip ?? null
  const lines = detail?.lines ?? []

  /** currency columns present on THIS payslip, in a stable order */
  const currencies = useMemo(() => {
    const set = new Set(lines.map((l) => l.currencyCode))
    return ['USD', 'LBP', ...[...set].filter((c) => c !== 'USD' && c !== 'LBP')].filter((c) => set.has(c))
  }, [lines])

  /* ── script 128: who may change this payslip, and how each line was changed ── */
  const info = changes?.available ? changes.basis : null
  const ownBlocked = ownChangeBlocked(info?.isViewerOwn, info?.viewerHasFullAccess)
  const runLike = info ? { status: info.status, runType: info.runType } : null
  const mayEdit = canEditLines(holdsLineEdit, runLike, ownBlocked)
  const mayBasis = canSetBasis(holdsBasis, runLike, ownBlocked)
  const runOpen = info != null && (info.status === 'Draft' || info.status === 'Review')
  const edits = useMemo(() => (changes?.available ? changes.edits : []), [changes])
  const editByLine = useMemo(() => new Map(edits.filter((e) => e.payslipLineId != null).map((e) => [e.payslipLineId as number, e])), [edits])
  const keyByLine = useMemo(() => new Map((changes?.lineKeys ?? []).map((k) => [k.payslipLineId, k])), [changes])
  /** Lines removed by an edit to 0 - shown struck through in their category, with "Put back". */
  const removed = edits.filter((e) => e.payslipLineId == null && e.state === 'Applied' && !e.isAdded && e.newAmount === 0)
  /** Edits with no line now: saved and waiting for the regenerate, or no longer matching a line (not applied). */
  const lineless = edits.filter((e) => e.payslipLineId == null && !removed.includes(e))
  const codesOnPayslip = useMemo(() => (changes?.lineKeys ?? []).map((k) => k.componentCode), [changes])
  /** NSSF or income tax set by hand on this payslip: a change to a line in their base must say it moves them. */
  const statutoryEdited = hasStatutoryEdit(edits)
  const cols = mayEdit ? 8 : 7

  const onDone = (result: PayrollChangeResult) => {
    showChangeResult(result, t)
    if (result.payslipId && result.payslipId !== payslipId)
      navigate(payslipHref(result.payslipId, result.payrollRunId, result.employeeId), { replace: true })
    else refresh()
  }

  const openAdd = () => {
    setAddOpen(true)
    if (componentTypes.length === 0)
      adjustmentsService.componentTypes().then(setComponentTypes).catch((e) => setError(getErrorMessage(e)))
  }

  const recordPayment = async () => {
    setBusy(true); setError(null)
    try {
      await payslipsService.setPayment(payslipId, { paymentMethod: method, paymentReference: reference.trim() || null })
      refresh()
    } catch (e) { setError(payrollError(e, t)) } finally { setBusy(false) }
  }

  /** The sub-row under an edited line (no-print): computed -> new, who, when, why, and its state. Names, dates and reasons
   *  are isolated: a Latin name next to an Arabic date, or an English reason, keeps its order in Arabic. */
  const editSubRow = (e: LineEditRow, l: PayslipLine | null) => {
    const { effect, red, done, limit } = readEdit(e, info?.status)
    return (
      <tr className={red ? 'pr-edit-row pr-edit-row-red no-print' : 'pr-edit-row no-print'}>
        <td colSpan={cols}>
          {e.isAdded
            ? <>{t('payroll.edit.addedBy', { by: iso(e.editedByName), at: iso(dateTime(e.editedAtUtc)), reason: iso(`“${e.reason}”`) })}</>
            : <>{t('payroll.edit.subRow', { from: money(e.computedAtEdit ?? e.computedAmount), to: money(e.newAmount), by: iso(e.editedByName), at: iso(dateTime(e.editedAtUtc)), reason: iso(`“${e.reason}”`) })}</>}
          {e.byPersonPaid && <> · <span className="pr-red-text">{t('payroll.changes.byPersonPaid')}</span></>}
          <div className="pr-muted">{effectText(t, effect, e.newAmount, limit, e.currencyCode, done)}</div>
          <FirstChange e={e} log={changes?.log} />
          {e.state === 'Waiting' && <div className="pr-red-text">{t('payroll.edit.waiting')}</div>}
          {e.state === 'Changed' && (
            <div className="pr-red-text">
              {t('payroll.edit.changed', { from: money(e.computedAtEdit), to: money(e.computedAmount) })}
              {mayEdit && (
                <>{' '}<Button size="compact-xs" color="red" variant="light" onClick={() => setEditTarget({ line: l, key: l ? keyByLine.get(l.payslipLineId) ?? null : null, edit: e })}>
                  {t('payroll.edit.keepOrBack')}
                </Button></>
              )}
            </div>
          )}
        </td>
      </tr>
    )
  }


  if (!p) {
    /* script 130: a payslip that no longer exists says where to go - the run (and the person's payslip there, followed by
       itself when it can be found), else the list of runs; an employee goes back to My payslips */
    const runLink = followRunId != null && canViewPayroll
    return <div><div className="page-head"><h1 className="page-title">{t('payroll.slip.title')}</h1></div>
      {error ? <div className="wf-balance-warn" dir="auto">{error}</div>
        : gone && (goneNotFound || followRunId == null || followEmployeeId == null || !canViewPayroll) ? (
          <div className="wf-balance-warn">
            {t('payroll.edit.payslipGone')}{' '}
            {runLink ? <Link to={`/payroll/runs/${followRunId}`}>{t('payroll.edit.openRun')}</Link>
              : canViewPayroll ? <Link to="/payroll/runs">{t('payroll.edit.openRuns')}</Link>
                : <Link to="/my-payslips">{t('payroll.edit.openMine')}</Link>}
          </div>
        ) : <p>{t('payroll.run.loading')}</p>}</div>
  }

  const basisNote = payslipBasisNote(p.payBasis, p.runBasis)
  const fullPay = p.payBasis === 'Full'
  const slipNotes = payslipNotes(p.notes, t)
  return (
    <div className="pr-payslip">
      <div className="page-head no-print">
        <div>
          <h1 className="page-title">{p.employeeName} · {p.periodYearMonth}</h1>
          <p className="page-subtitle">
            {canViewPayroll
              ? <Link to={`/payroll/runs/${p.payrollRunId}`}>{t('payroll.slip.runLink', { period: p.periodYearMonth })}</Link>
              : <>{t('payroll.slip.runLink', { period: p.periodYearMonth })}</>} · {t(`payroll.status.${p.runStatus}`, { defaultValue: p.runStatus })}
          </p>
        </div>
        <div className="page-head-actions">
          <Button variant="default" leftSection={<IconPrinter size={16} />} onClick={() => window.print()}>
            {t('common.report.print')}
          </Button>
        </div>
      </div>

      {gone && error && <div className="wf-balance-warn no-print" dir="auto">{error}</div>}
      {/* SCRIPT 128, for payroll readers only (no-print): the pay basis with its reason, and "Change…" */}
      {info && info.runType === 'Primary' && (info.effectiveBasis === 'Full' || info.ownBasis != null) && (
        <div className={info.ownBasisByPersonPaid ? 'pr-basis-chip pr-basis-chip-red no-print' : 'pr-basis-chip no-print'}>
          <b>{info.effectiveBasis === 'Full' ? t('payroll.basis.chipFull') : t('payroll.basis.chipOwnAttendance')}</b>
          {/* "(set for this person)" is already in the attendance chip's words */}
          {info.ownBasis != null && info.effectiveBasis === 'Full' && <> · {t('payroll.basis.own')}</>}
          {info.reason && <> · <bdi>“{info.reason}”</bdi></>}
          <span className="pr-muted"> · <bdi>{info.setByName ?? '—'}</bdi> · <bdi>{dateTime(info.setAtUtc)}</bdi></span>
          {info.ownBasisByPersonPaid && <> · <span className="pr-red-text">{t('payroll.changes.byPersonPaid')}</span></>}
          {mayBasis && <>{' '}<Button size="compact-sm" variant="subtle" onClick={() => setBasisOpen(true)}>{t('payroll.basis.change')}</Button></>}
          {info.effectiveBasis === 'Full' && <div className="pr-muted">{t('payroll.basis.frozenNote')}</div>}
        </div>
      )}
      {info && info.runType === 'Primary' && info.effectiveBasis === 'Attendance' && info.ownBasis == null && mayBasis && (
        <div className="pr-basis-chip no-print">
          {t('payroll.basis.title')}: {t(`payroll.basis.${basisKey(info.runBasis)}`)}{' '}
          <Button size="compact-sm" variant="subtle" onClick={() => setBasisOpen(true)}>{t('payroll.basis.change')}</Button>
        </div>
      )}
      {info?.isViewerOwn && ownBlocked && holdsLineEdit && runOpen && (
        <div className="pr-muted no-print">{t('payroll.edit.ownPayslip')}</div>
      )}

      {/* the document */}
      <div className="pr-doc">
        <div className="pr-doc-head">
          <div>
            <div className="pr-doc-name">{p.employeeName}</div>
            <div>{p.positionTitle} · {p.branchName}</div>
            <div className="pr-muted">
              {t('payroll.slip.headLine', { nssf: iso(p.nssfNumber ?? '—'), date: iso(p.hireDate.slice(0, 10)) })}
            </div>
          </div>
          <div className="pr-doc-period">
            <div>{t('payroll.slip.docTitle', { period: p.periodYearMonth })}</div>
            {/* the app's day-first date in every language (29/11/2026), never the browser's US order */}
            {p.lockedAt && <div className="pr-muted">{t('payroll.slip.approvedLocked', { date: iso(fmtLocalDate(p.lockedAt, 'en-GB')) })}</div>}
          </div>
        </div>

        <div className="pr-doc-att">
          {t('payroll.slip.daysWorked', { days: iso(fmt(p.paidDayFraction)) })}
          {p.paidLeaveDays ? <> · {t('payroll.slip.paidLeave', { days: iso(fmt(p.paidLeaveDays)) })}</> : null}
          {p.unpaidLeaveDays ? <> · {t('payroll.slip.unpaidLeave', { days: iso(fmt(p.unpaidLeaveDays)) })}</> : null}
          {p.overtimeMinutes ? <> · {t('payroll.slip.overtime', { minutes: p.overtimeMinutes })}</> : null}
          {/* SCRIPT 130: on full salary neither the days worked nor unpaid leave were deducted - the header says so, so it
              agrees with the lines (it prints, like the neutral sentence below) */}
          {fullPay && <> · <b>{t('payroll.slip.attNotDeducted')}</b></>}
        </div>
        {/* SCRIPT 128: the one neutral sentence about the pay basis - everyone reads it, it prints, never a reason */}
        {basisNote && <div className="pr-basis-note">{t(`payroll.basis.${basisNote}`)}</div>}
        {/* script 130: the payslip's notes in the page's language - the off-cycle note of a supplemental plainly (it is on
            every payslip of such a run), a warning with ⚠ */}
        {slipNotes.info && <div className="pr-basis-note">{slipNotes.info}</div>}
        {slipNotes.warning && <div className="wf-balance-warn">⚠ <bdi>{slipNotes.warning}</bdi></div>}

        {CATEGORY_ORDER.map((cat) => {
          const rows = lines.filter((l) => l.category === cat)
          const removedHere = removed.filter((e) => (e.category ?? '') === cat)
          if (rows.length === 0 && removedHere.length === 0) return null
          return (
            <div key={cat} className="pr-lines-block">
              <div className="pr-card-title">{t(`payroll.slip.category.${cat}`)}</div>
              <div className="pr-lines-scroll">
              <table className="pr-lines">
                <thead>
                  <tr><th>{t('payroll.slip.col.component')}</th><th>{t('payroll.slip.col.detail')}</th><th className="num">{t('payroll.slip.col.qty')}</th>
                      <th className="num">{t('payroll.slip.col.rate')}</th><th className="num">{t('payroll.slip.col.amount')}</th><th>{t('payroll.slip.col.ccy')}</th>
                      <th className="no-print">{t('payroll.slip.col.source')}</th>
                      {mayEdit && <th className="no-print" aria-label={t('payroll.edit.title')} />}</tr>
                </thead>
                <tbody>
                  {rows.map((l) => {
                    const e = editByLine.get(l.payslipLineId) ?? null
                    const key = keyByLine.get(l.payslipLineId) ?? null
                    return (
                    <Fragment key={l.payslipLineId}>
                    <tr className={e ? 'pr-line-edited' : undefined}>
                      <td>
                        {l.componentName}
                        {e && <> <span className="pr-edited-badge no-print">{e.isAdded ? t('payroll.edit.added') : t('payroll.edit.edited')}</span></>}
                      </td>
                      <td className="pr-muted">
                        {/* script 130: the statutory and advance notes in the page's language; any other as written */}
                        {payslipLineNote(l.note, t) ?? (l.note ? <bdi>{l.note}</bdi> : '')}
                        {isShortDaysLine(l) && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="pr-link-button no-print"
                              aria-expanded={openShortDays}
                              onClick={() => setOpenShortDays((v) => !v)}
                            >
                              {t(openShortDays ? 'payroll.shortDays.hide' : 'payroll.shortDays.show')}
                            </button>
                          </>
                        )}
                      </td>
                      <td className="num">{l.quantity ?? ''}</td>
                      <td className="num">{l.unitAmount != null ? fmt(l.unitAmount) : ''}</td>
                      <td className="num">{fmt(l.amount)}</td>
                      <td>{l.currencyCode}</td>
                      <td className="no-print">{sourceBadge(l, p.periodYearMonth, canViewPayroll, t)}</td>
                      {mayEdit && (
                        <td className="no-print">
                          {key && (
                            <ActionIcon variant="subtle" size="lg" aria-label={t('payroll.edit.title')}
                              onClick={() => setEditTarget({ line: l, key, edit: e })}>
                              <IconPencil size={16} />
                            </ActionIcon>
                          )}
                        </td>
                      )}
                    </tr>
                    {e && editSubRow(e, l)}
                    {isShortDaysLine(l) && openShortDays && <ShortDaysPanel payslipId={payslipId} colSpan={cols} />}
                    </Fragment>
                    )
                  })}
                  {/* script 128: lines removed by an edit to 0 (no-print; the employee never sees them) */}
                  {removedHere.map((e) => (
                    <Fragment key={`gone${e.lineEditId}`}>
                      <tr className="pr-line-removed no-print">
                        <td>{e.componentName} <span className="pr-edited-badge">{t('payroll.edit.removedBadge')}</span></td>
                        <td className="pr-muted">{t('payroll.edit.removed', { amount: money(e.computedAmount ?? e.computedAtEdit) })}</td>
                        <td /><td />
                        <td className="num"><s>{money(e.computedAmount ?? e.computedAtEdit)}</s></td>
                        <td>{e.currencyCode}</td>
                        <td />
                        {mayEdit && (
                          <td>
                            <Button size="compact-xs" variant="light" onClick={() => setPutBack(e)}>{t('payroll.edit.putBack')}</Button>
                          </td>
                        )}
                      </tr>
                      {editSubRow(e, null)}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )
        })}

        {/* script 128: edits with no line now - saved and waiting for the regenerate, or no longer matching a line */}
        {canViewPayroll && lineless.length > 0 && (
          <div className="pr-lineless no-print">
            {lineless.map((e) => (
              <div key={e.lineEditId} className={e.state === 'Exempt' ? 'pr-change pr-change-grey' : 'pr-change pr-change-red'}>
                <b>{e.componentName}</b>{e.label ? ` ("${e.label}")` : ''} · {money(e.newAmount)} {e.currencyCode} ·{' '}
                {t(e.state === 'Waiting' ? 'payroll.edit.waiting' : e.state === 'Exempt' ? 'payroll.changes.state.Exempt' : 'payroll.edit.notApplied')}
                <div className="pr-change-reason"><bdi>“{e.reason}”</bdi></div>
                {mayEdit && (
                  <Button size="compact-xs" variant="light" mt={4} onClick={() => setPutBack(e)}>
                    {e.isAdded ? t('payroll.edit.remove') : t('payroll.edit.revert')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {mayEdit && (
          <div className="pr-actions no-print">
            <Button className="pr-touch" variant="default" onClick={openAdd}>{t('payroll.edit.addLine')}</Button>
          </div>
        )}

        {/* totals per currency, never merged */}
        <table className="pr-totals pr-doc-totals">
          <thead><tr><th />{currencies.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            <tr><td>{t('payroll.run.gross')}</td>
              {currencies.map((c) => <td key={c}>{fmt(c === 'USD' ? p.grossUsd : c === 'LBP' ? p.grossLbp : 0)}</td>)}</tr>
            <tr><td>{t('payroll.run.deductions')}</td>
              {currencies.map((c) => <td key={c}>{fmt(c === 'USD' ? p.deductionsUsd : c === 'LBP' ? p.deductionsLbp : 0)}</td>)}</tr>
            <tr className="pr-totals-net"><td>{t('payroll.mine.net')}</td>
              {currencies.map((c) => <td key={c}><b>{fmt(c === 'USD' ? p.netUsd : c === 'LBP' ? p.netLbp : 0)}</b></td>)}</tr>
          </tbody>
        </table>
        <div className="pr-muted">{t('payroll.slip.comparable', { amount: iso(fmt(p.netPrimary)) })}</div>

        {p.paidAt ? (
          <div className="pr-paid">
            {t(p.paymentReference ? 'payroll.slip.paidRef' : 'payroll.slip.paid', {
              method: t(`payroll.mine.method.${p.paymentMethod}`, { defaultValue: p.paymentMethod ?? '' }),
              ref: iso(p.paymentReference), date: iso(fmtLocalDate(p.paidAt)),
            })}
          </div>
        ) : canRecordPayment(canApprove, p.runStatus, p.paidAt) ? (
          <div className="pr-payment no-print">
            <div className="pr-card-title">{t('payroll.slip.recordPayment')}</div>
            <div className="pr-actions">
              <Select data={METHODS.map((m) => ({ value: m, label: t(`payroll.slip.methodOption.${m}`) }))} value={method} w={140} allowDeselect={false}
                onChange={(v) => setMethod((v as 'Bank' | 'Cash') ?? 'Bank')} />
              <TextInput value={reference} w={200} placeholder={t('payroll.slip.reference')}
                onChange={(e) => setReference(e.currentTarget.value)} />
              <Button disabled={busy} onClick={() => void recordPayment()}>
                {busy ? t('common.saving') : t('payroll.slip.recordPayment')}
              </Button>
            </div>
            {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
          </div>
        ) : null}

        {/* THE RECEIPT. Cash payroll needs a signature on paper, so this is part of the document
            rather than a print-only afterthought — what is on screen is what comes out.

            The two currencies are named separately and only when non-zero: a payslip in USD alone
            must read "— 500.00 USD.", never "— 500.00 USD and 0.00 LBP" - so there are four whole
            sentences (none, USD, LBP, both), each translated as one, rather than joined pieces. */}
        <div className="pr-sign">
          <div>
            {t(`payroll.slip.receipt.${p.netUsd > 0 && p.netLbp > 0 ? 'both' : p.netUsd > 0 ? 'usd' : p.netLbp > 0 ? 'lbp' : 'none'}`, {
              period: p.periodYearMonth, usd: iso(fmt(p.netUsd)), lbp: iso(fmt(p.netLbp)),
            })}
          </div>
          <div className="pr-sign-row">
            <div className="pr-sign-cell">
              <div className="pr-sign-line" />
              <div className="pr-sign-label">{t('payroll.slip.signEmployee', { name: iso(p.employeeName) })}</div>
            </div>
            <div className="pr-sign-cell">
              <div className="pr-sign-line" />
              <div className="pr-sign-label">{t('payroll.slip.signDate')}</div>
            </div>
            <div className="pr-sign-cell">
              <div className="pr-sign-line" />
              <div className="pr-sign-label">{t('payroll.slip.signPaidBy')}</div>
            </div>
          </div>
        </div>
      </div>

      {/* script 128: the dialogs, each mounted only while open so it starts afresh */}
      {editTarget && (
        <LineEditModal opened onClose={() => setEditTarget(null)} runId={p.payrollRunId} employeeId={p.employeeId}
          target={editTarget} onDone={onDone} ownPay={Boolean(info?.isViewerOwn)} statutoryEdited={statutoryEdited} />
      )}
      {putBack && <PutBackModal opened onClose={() => setPutBack(null)} edit={putBack} onDone={onDone} />}
      {addOpen && info && (
        <AddLineModal opened onClose={() => setAddOpen(false)} runId={p.payrollRunId} employeeId={p.employeeId} runType={info.runType}
          componentTypes={componentTypes} codesOnPayslip={codesOnPayslip} onDone={onDone} ownPay={info.isViewerOwn}
          statutoryEdited={statutoryEdited} />
      )}
      {basisOpen && info && (
        <BasisModal opened onClose={() => setBasisOpen(false)} runId={p.payrollRunId}
          person={{ employeeId: p.employeeId, name: p.employeeName, own: info.ownBasis }} runBasis={info.runBasis} onDone={onDone}
          ownPay={info.isViewerOwn} />
      )}
    </div>
  )
}
