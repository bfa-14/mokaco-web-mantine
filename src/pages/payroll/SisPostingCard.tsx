import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { getErrorMessage } from '../../api/errorMessage'
import { Modal } from '../../components/dialogs'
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
  sisConfirmFacts,
  sisMessage,
  sisRetryDelayMs,
  sisShownRows,
  sisShownTotal,
  sisStateTone,
  SIS_POLL_MS,
  type SisSentence,
} from './sisPostingRules'
import { sisProblemsText } from './payrollServerWords'
import '../bookings/payments.css'

const money = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** A value set inside a sentence (a date, an amount, an expense number, an address) as its own left-to-right run, so an
 *  Arabic sentence does not turn 2026-08-31 into 31-08-2026. Invisible in English. */
const ltr = (v: string) => `\u2066${v}\u2069`
const ltrAll = (values?: Record<string, string>) =>
  values ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k, ltr(v)])) : undefined

/**
 * THE SIS CARD OF THE PAYROLL RUN PAGE (API script 127). An approved run is posted to the SIS expenses on its own, right
 * after the approval: one expense per SIS branch, in USD. The card says where that stands - posted (with SIS's numbers),
 * being sent, failed (SIS's own sentence, and Retry), not sent (the link was off: Post to SIS) - and shows the rows: the
 * ones that were posted, or the ones that would be. A run in review shows what its approval will post.
 *
 * Posting needs SIS_LINK_ADMIN or PAYROLL_APPROVE, and asks first (the total, the date, the SIS address): SIS saves the
 * expenses at once. Reading only what opened the page. A run is posted once: the server refuses a second posting, and
 * looks in SIS for the run's expenses before it sends anything. After a lost answer from SIS there is no Retry until
 * the wait is over; the card reads again then.
 *
 * The card's own sentences are translated; SIS's refusals (and the server's other sentences) are English, laid out with
 * dir="auto" so they read the right way round inside an Arabic page.
 */
export function SisPostingCard({ runId, runStatus }: { runId: number; runStatus: string }) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const holdsSisAdmin = hasPermission(PERMISSION.SIS_LINK_ADMIN)
  const holdsApprove = hasPermission(PERMISSION.PAYROLL_APPROVE)

  const [view, setView] = useState<SisRunView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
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

  // after a lost answer, read again when the wait is over (Retry comes back then)
  useEffect(() => {
    const wait = sisRetryDelayMs(view, Date.now())
    if (wait == null) return
    const timer = window.setTimeout(load, Math.min(wait, 10 * 60 * 1000))
    return () => window.clearTimeout(timer)
  }, [view, load])

  function say(sentence: SisSentence | null): string | null {
    if (!sentence) return null
    // script 130: the planner's "branch has no SIS branch" sentences in the page's language; SIS's own words as they came
    return 'text' in sentence ? (sisProblemsText(sentence.text, t) ?? sentence.text) : t(sentence.key, ltrAll(sentence.values))
  }

  async function post() {
    setConfirming(false)
    setBusy(true)
    setError(null)
    try {
      const answer = await sisPostingService.post(runId)
      // the card's own words for a fixed outcome (posted, found in SIS), SIS's words for a refusal
      const said = (answer.run && say(sisMessage(answer.run, money))) || answer.message
      notifications.show({ message: said, color: answer.status === 'Posted' ? 'green' : answer.status === 'Failed' ? 'red' : 'gray' })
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
  const message = say(sisMessage(view, money))
  const confirm = action ? sisConfirmFacts(view, action) : null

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
          message && <span dir="auto">{message}</span>
        )}
      </div>

      {view.retryAfterUtc && (
        <div className="pr-muted" role="status">
          {t('sis.run.waitUntil', { time: ltr(stamp(view.retryAfterUtc)) })}
        </div>
      )}

      {error && (
        <div className="alert alert--error gw-check" role="alert" dir="auto">
          {error}
        </div>
      )}

      {/* what stops every sign-in (a refused password, no SIS user...): no Post / Retry until it is fixed on the SIS link page
          (not said twice when the last attempt already failed with the same sentence) */}
      {!posted && view.linkProblem && view.linkProblem !== view.message && (
        <div className="alert alert--warning gw-check" dir="auto">
          {view.linkProblem}
        </div>
      )}

      {problems.length > 0 && (
        <div className="alert alert--warning gw-check">
          <div>{t('sis.run.problems')}</div>
          <ul className="sis-problems">
            {problems.map((p) => (
              <li key={p} dir="auto">
                {sisProblemsText(p, t) ?? p}
              </li>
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
                  <td>{r.noSisBranch ? t('sis.run.noSisBranch') : r.sisBranchName}</td>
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
          {preview.expenseDate ? t('sis.run.datedOn', { date: ltr(preview.expenseDate) }) : t('sis.run.datedSendDay')} ·{' '}
          {t('sis.run.whatCounts')}
        </div>
      )}

      {action && (
        <div className="pr-actions">
          <Button size="compact-sm" onClick={() => setConfirming(true)} loading={busy} color={action === 'retry' ? 'red' : undefined}>
            {action === 'retry' ? t('sis.run.retry') : t('sis.run.post')}
          </Button>
        </div>
      )}

      {action && confirm && (
        <Modal opened={confirming} onClose={() => setConfirming(false)} title={t('sis.run.confirmTitle')} centered>
          <p>
            {confirm.date
              ? t('sis.run.confirmBody', ltrAll({ total: money(confirm.total), date: confirm.date, url: confirm.address }))
              : t('sis.run.confirmBodySendDay', ltrAll({ total: money(confirm.total), url: confirm.address }))}
          </p>
          <p>{t('sis.run.confirmOnce')}</p>
          {confirm.approvedOn && <p className="alert alert--warning">{t('sis.run.confirmByHand', { date: ltr(confirm.approvedOn) })}</p>}
          <div className="pay-refund-actions">
            <Button variant="default" onClick={() => setConfirming(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void post()} loading={busy} color={action === 'retry' ? 'red' : undefined}>
              {action === 'retry' ? t('sis.run.retry') : t('sis.run.post')}
            </Button>
          </div>
        </Modal>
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
                  {a.message && <div dir="auto">{sisProblemsText(a.message, t) ?? a.message}</div>}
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
