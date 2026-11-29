import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { useLive } from '../../live/useLive'
import { useLiveEnabled } from '../../live/useLiveSettings'
import { sisPostingService } from '../../services/sisService'
import type { SisRunView } from '../../types/sis'
import { stamp } from '../bookings/bookingShared'
import {
  shouldPollSis,
  showSisCard,
  sisAction,
  sisShownRows,
  sisShownTotal,
  sisStateTone,
  SIS_POLL_MS,
} from './sisPostingRules'
import '../bookings/payments.css'

const money = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * THE SIS CARD OF THE PAYROLL RUN PAGE (API script 127). An approved run is posted to the SIS expenses on its own, right
 * after the approval: one expense per SIS branch, in USD. The card says where that stands - posted (with SIS's numbers),
 * being sent, failed (SIS's own sentence, and Retry), not sent (the link was off: Post to SIS) - and shows the rows: the
 * ones that were posted, or the ones that would be. A run in review shows what its approval will post.
 *
 * Posting needs SIS_LINK_ADMIN or PAYROLL_APPROVE; reading only what opened the page. A run is posted once: the server
 * refuses a second posting, and looks in SIS for the run's expenses before it sends anything.
 */
export function SisPostingCard({ runId, runStatus }: { runId: number; runStatus: string }) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const holdsSisAdmin = hasPermission(PERMISSION.SIS_LINK_ADMIN)
  const holdsApprove = hasPermission(PERMISSION.PAYROLL_APPROVE)

  const [view, setView] = useState<SisRunView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const polls = useRef(0)

  const load = useCallback(() => {
    sisPostingService
      .get(runId)
      .then((answer) => {
        setView(answer)
        setError(null)
      })
      .catch(() => setView(null))   // the card is advisory: a failed read hides it rather than taking the page down
  }, [runId])

  // the run's status changes on this page (approve): read again when it does
  useEffect(() => {
    load()
  }, [load, runStatus])

  const liveOn = useLiveEnabled('payroll')
  useLive(['payroll'], load, liveOn)

  // while the run is being sent, ask again every few seconds, for a while
  useEffect(() => {
    if (!shouldPollSis(view?.state, polls.current)) {
      if (view?.state !== 'sending') polls.current = 0
      return
    }
    const timer = window.setTimeout(() => {
      polls.current += 1
      load()
    }, SIS_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [view, load])

  async function post() {
    setBusy(true)
    setError(null)
    try {
      const answer = await sisPostingService.post(runId)
      notifications.show({ message: answer.message, color: answer.status === 'Posted' ? 'green' : answer.status === 'Failed' ? 'red' : 'gray' })
      if (answer.run) setView(answer.run)
      else load()
    } catch (err) {
      setError(getErrorMessage(err))
      load()
    } finally {
      setBusy(false)
    }
  }

  if (!showSisCard(runStatus, view) || !view) return null

  const action = sisAction(view, holdsSisAdmin, holdsApprove)
  const rows = sisShownRows(view)
  const posted = view.state === 'posted'
  const tone = sisStateTone(view.state)
  const preview = view.preview
  const problems = !posted && preview ? preview.problems : []

  return (
    <div className="pr-card">
      <div className="pr-card-title">{t('sis.run.title')}</div>

      <div className="sis-state">
        <span className={`pay-tag pay-tag--${tone}`}>{t(`sis.run.state.${view.state}`)}</span>
        {view.state === 'notApproved' ? (
          <span>{t('sis.run.whenApproved')}</span>
        ) : view.state === 'sending' ? (
          <span>{t('sis.run.sendingHint')}</span>
        ) : (
          view.message && <span>{view.message}</span>
        )}
      </div>

      {error && (
        <div className="alert alert--error gw-check" role="alert">
          {error}
        </div>
      )}

      {problems.length > 0 && (
        <div className="alert alert--warning gw-check">
          <div>{t('sis.run.problems')}</div>
          <ul className="sis-problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="sis-rows">
            <thead>
              <tr>
                <th>{t('sis.run.sisBranch')}</th>
                <th>{t('sis.run.hrmsBranches')}</th>
                <th className="num">{t('sis.run.employees')}</th>
                <th className="num">{t('sis.run.amount')}</th>
                {posted && <th>{t('sis.run.expenseNumber')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.sent ? undefined : 'sis-row-skipped'} title={r.note ?? undefined}>
                  <td>{r.sisBranchName}</td>
                  <td>{r.hrmsBranches || t('common.dash')}</td>
                  <td className="num">{r.employeeCount ?? t('common.dash')}</td>
                  <td className="num">
                    {money(r.amount)}
                    {!r.sent && <span className="pay-sub"> · {t('sis.run.notSentRow')}</span>}
                  </td>
                  {posted && <td>{r.expenseNumber ?? t('common.dash')}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{t('sis.run.total')}</td>
                <td className="num">
                  <b>{money(sisShownTotal(rows))}</b>
                </td>
                {posted && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {!posted && preview && (
        <div className="pr-muted">
          {preview.expenseDate ? t('sis.run.datedOn', { date: preview.expenseDate }) : t('sis.run.datedSendDay')} ·{' '}
          {t('sis.run.whatCounts')}
        </div>
      )}

      {action && (
        <div className="pr-actions">
          <Button size="compact-sm" onClick={() => void post()} loading={busy} color={action === 'retry' ? 'red' : undefined}>
            {action === 'retry' ? t('sis.run.retry') : t('sis.run.post')}
          </Button>
        </div>
      )}

      {view.attempts.length > 0 && (
        <div className="sis-log">
          <button type="button" className="link-button" onClick={() => setShowLog((v) => !v)}>
            {showLog ? t('sis.run.hideLog') : t('sis.run.showLog', { count: view.attempts.length })}
          </button>
          {showLog && (
            <ul>
              {view.attempts.map((a) => (
                <li key={a.sisPostingId}>
                  <strong>
                    {t('sis.run.attempt', { n: a.attempt })} · {t(`sis.run.status.${a.status}`)}
                  </strong>{' '}
                  · {t(a.trigger === 'Approve' ? 'sis.run.byApproval' : 'sis.run.byHand')}
                  {a.message && <div>{a.message}</div>}
                  <div className="pay-sub">
                    {stamp(a.startedAtUtc)}
                    {a.userName && <> · {a.userName}</>}
                    {a.baseUrl && <> · {a.baseUrl}</>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
