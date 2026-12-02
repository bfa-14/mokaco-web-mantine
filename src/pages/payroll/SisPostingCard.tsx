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
import type { SisCheckResult, SisFieldError, SisRunView, SisSendRow } from '../../types/sis'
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
  SIS_POLL_MS,
  type SisSentence,
} from './sisPostingRules'
import {
  parseSisErrors,
  sisCanCheck,
  sisCardTag,
  sisCheckAnswer,
  sisCheckAnswerTone,
  sisCheckShowsTotals,
  sisCheckTone,
  sisLastAnswers,
  sisRowRefused,
  sisSendKindKey,
  sisSendTag,
} from './sisSendRules'
import { sisSay } from './sisServerWords'
import '../bookings/payments.css'

const money = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** A value set inside a sentence (a date, an amount, an expense number, an address) as its own left-to-right run, so an
 *  Arabic sentence does not turn 2026-08-31 into 31-08-2026. Invisible in English. */
const ltr = (v: string) => `⁦${v}⁩`
const ltrAll = (values?: Record<string, string>) =>
  values ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k, ltr(v)])) : undefined

/** SIS's own words for a row: each "field: message" on its line, the field small; SIS's English, in its own direction. */
function SisErrors({ errors, message }: { errors: SisFieldError[]; message?: string | null }) {
  if (errors.length === 0 && !message) return null
  return (
    <ul className="sis-errors">
      {errors.map((e, i) => (
        <li key={`${e.field ?? ''}-${i}`} dir="auto">
          {e.field && <span className="sis-field">{e.field}</span>} {e.message}
        </li>
      ))}
      {message && <li dir="auto">{message}</li>}
    </ul>
  )
}

/**
 * THE SIS CARD OF THE PAYROLL RUN PAGE (API scripts 127 and 133). An approved run is posted to the SIS expenses on its
 * own, right after the approval: one expense per SIS branch, in USD. The card says where that stands: posted (with SIS's
 * numbers), being sent, or "Not posted to SIS" (the link was off, it was not sent, SIS refused or never answered) with
 * SIS's own words for each row of the last attempt and "Send again". It shows the rows: the ones that were posted, or
 * the ones that would be. A run in review shows what its approval will post.
 *
 * "Send again" (it was "Post to SIS" / "Retry") needs SIS_LINK_ADMIN or PAYROLL_APPROVE, and asks first (the total, the
 * date, the SIS address): SIS saves the expenses at once. A run is posted once: the server refuses a second posting, and
 * looks in SIS for the run's expenses before it sends anything, under a reference that never changes between tries.
 * After a lost answer from SIS there is no "Send again" until the wait is over; the card reads again then.
 *
 * "Check with SIS" (script 133, same permissions) asks SIS to check what a send would make: nothing is saved, no attempt
 * changes. Its verdict and each row's answer are shown until hidden. Every check and send is in the run's send list.
 *
 * The card's own sentences are translated; the server's known sentences are given in the page's words; SIS's own words
 * stay as SIS wrote them, laid out with dir="auto" so they read the right way round inside an Arabic page.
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
  const [showSends, setShowSends] = useState(false)
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState<SisCheckResult | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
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

  // after a lost answer, read again when the wait is over ("Send again" comes back then)
  useEffect(() => {
    const wait = sisRetryDelayMs(view, Date.now())
    if (wait == null) return
    const timer = window.setTimeout(load, Math.min(wait, 10 * 60 * 1000))
    return () => window.clearTimeout(timer)
  }, [view, load])

  function say(sentence: SisSentence | null): string | null {
    if (!sentence) return null
    // the server's known sentences in the page's language; SIS's own words as they came
    return 'text' in sentence ? sisSay(sentence.text, t) : t(sentence.key, ltrAll(sentence.values))
  }

  async function post() {
    setConfirming(false)
    setBusy(true)
    setError(null)
    setCheck(null)   // a check made before the send no longer says where the run stands
    try {
      const answer = await sisPostingService.post(runId)
      // the card's own words for a fixed outcome (posted, found in SIS), the server's words in the page's language otherwise
      const said = (answer.run && say(sisMessage(answer.run, money))) || sisSay(answer.message, t)
      notifications.show({ message: said, color: answer.status === 'Posted' ? 'green' : answer.status === 'Failed' ? 'red' : 'gray' })
      if (answer.run) setView(answer.run)
      else load()
    } catch (err) {
      setError(sisSay(getErrorMessage(err), t))
      load()
    } finally {
      setBusy(false)
    }
  }

  async function runCheck() {
    setChecking(true)
    setCheckError(null)
    try {
      setCheck(await sisPostingService.check(runId))
    } catch (err) {
      setCheck(null)
      setCheckError(sisSay(getErrorMessage(err), t))
    } finally {
      setChecking(false)
      load()   // the check is a row of the run's sends now
    }
  }

  if (!showSisCard(runStatus, view) || !view) return null

  const action = sisAction(view, holdsSisAdmin, holdsApprove)
  const canCheck = sisCanCheck(view, holdsSisAdmin, holdsApprove)
  const rows = sisShownRows(view)
  const posted = view.state === 'posted'
  const tag = sisCardTag(view)
  const preview = view.preview
  // a run with nothing to post is settled: its tag and sentence say so, no "cannot be posted" list under them
  const problems = !posted && preview && tag.key !== 'sis.run.state.nothingToPost' ? preview.problems : []
  const message = say(sisMessage(view, money))
  const confirm = action ? sisConfirmFacts(view, action) : null
  const answers = sisLastAnswers(view)
  const sends = view.sends ?? []

  return (
    <div className="pr-card">
      <div className="pr-card-title">{t('sis.run.title')}</div>

      <div className="sis-state">
        <span className={`pay-tag pay-tag--${tag.tone}`}>{t(tag.key)}</span>
        {view.state === 'notApproved' ? (
          <span>{t('sis.run.whenApproved')}</span>
        ) : view.state === 'sending' ? (
          <span>{t('sis.run.sendingHint')}</span>
        ) : (
          message && <span className="sis-said" dir="auto">{message}</span>
        )}
      </div>

      {view.retryAfterUtc && (
        <div className="pr-muted" role="status">
          {t('sis.run.waitUntil', { time: ltr(stamp(view.retryAfterUtc)) })}
        </div>
      )}

      {error && (
        <div className="alert alert--error gw-check sis-said" role="alert" dir="auto">
          {error}
        </div>
      )}

      {/* what stops every sign-in (a refused password, no SIS user...): no "Send again" until it is fixed on the SIS link
          page (not said twice when the last attempt already failed with the same sentence) */}
      {!posted && view.linkProblem && view.linkProblem !== view.message && (
        <div className="alert alert--warning gw-check sis-said" dir="auto">
          {sisSay(view.linkProblem, t)}
        </div>
      )}

      {problems.length > 0 && (
        <div className="alert alert--warning gw-check">
          <div>{t('sis.run.problems')}</div>
          <ul className="sis-problems">
            {problems.map((p) => (
              <li key={p} dir="auto">
                {sisSay(p, t)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* script 133: SIS's own words for each row of the last attempt, while the run is not posted */}
      {answers && (
        <div className="sis-answers">
          <div className="sis-answers-title">{t('sis.run.lastAnswers', { n: answers.attempt, when: ltr(stamp(answers.at)) })}</div>
          <ul className="sis-answer-list">
            {answers.rows.map((r) => {
              const refused = sisRowRefused(r)
              return (
                <li key={r.key}>
                  <div className="sis-answer-head">
                    <strong dir="auto">{r.isHeadOffice ? t('sis.run.headOffice') : r.sisBranchName || t('sis.run.rowNo', { n: r.rowNo })}</strong>
                    <span className="pay-sub" dir="ltr">{money(r.amount)} USD</span>
                    <span className={`pay-tag pay-tag--${refused ? 'bad' : r.action === 'add' ? 'good' : 'plain'}`}>
                      {refused ? t('sis.run.rowRefused') : r.action === 'add' ? t('sis.run.rowTaken') : r.action === 'skip' ? t('sis.run.rowSkipped') : t('sis.run.rowNoWord')}
                    </span>
                  </div>
                  <SisErrors errors={r.errors} message={r.message} />
                </li>
              )
            })}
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
                <tr key={r.key} className={r.sent ? undefined : 'sis-row-skipped'} title={r.note ? sisSay(r.note, t) : undefined}>
                  <td>
                    {r.noSisBranch ? (
                      t('sis.run.noSisBranch')
                    ) : r.isHeadOffice ? (
                      <>
                        {t('sis.run.headOffice')}
                        {r.sisBranchName && r.sisBranchName.toLowerCase() !== 'head office' && <span className="pay-sub"> · {r.sisBranchName}</span>}
                      </>
                    ) : (
                      r.sisBranchName
                    )}
                  </td>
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

      {(action || canCheck) && (
        <div className="pr-actions">
          {action && (
            <Button size="compact-sm" onClick={() => setConfirming(true)} loading={busy} disabled={checking} color={action === 'retry' ? 'red' : undefined}>
              {t('sis.run.sendAgain')}
            </Button>
          )}
          {canCheck && (
            <Button size="compact-sm" variant="default" onClick={() => void runCheck()} loading={checking} disabled={busy}>
              {t('sis.run.check')}
            </Button>
          )}
        </div>
      )}

      {checkError && (
        <div className="alert alert--error gw-check sis-said" role="alert" dir="auto">
          {checkError}
        </div>
      )}
      {check && <CheckResult result={check} onHide={() => setCheck(null)} />}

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
              {t('sis.run.sendAgain')}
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
              {view.attempts.map((a) => {
                const said = a.rows.filter((r) => r.sisAction === 'error' || r.sisErrors || r.sisMessage)
                return (
                  <li key={a.sisPostingId}>
                    <strong>
                      {t('sis.run.attempt', { n: a.attempt })} · {t(`sis.run.status.${a.status}`)}
                    </strong>{' '}
                    · {t(a.trigger === 'Approve' ? 'sis.run.byApproval' : 'sis.run.byHand')}
                    {a.message && <div className="sis-said" dir="auto">{sisSay(a.message, t)}</div>}
                    {said.length > 0 && (
                      <ul className="sis-errors">
                        {said.map((r) => (
                          <li key={`${a.sisPostingId}-${r.rowNo}`} dir="auto">
                            <span className="sis-field">
                              {r.sisIsHeadOffice ? t('sis.run.headOffice') : r.sisBranchName || t('sis.run.rowNo', { n: r.rowNo })}
                            </span>{' '}
                            {[...parseSisErrors(r.sisErrors).map((e) => (e.field ? `${e.field}: ${e.message}` : e.message)), r.sisMessage]
                              .filter(Boolean)
                              .join(' · ') || t('sis.run.rowRefused')}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="pay-sub">
                      {stamp(a.startedAtUtc)}
                      {a.userName && <> · {a.userName}</>}
                      {a.baseUrl && <> · {a.baseUrl}</>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {sends.length > 0 && (
        <div className="sis-log">
          <button type="button" className="link-button" onClick={() => setShowSends((v) => !v)}>
            {showSends ? t('sis.run.hideSends') : t('sis.run.showSends', { count: sends.length })}
          </button>
          {showSends && (
            <ul>
              {sends.map((s) => (
                <RunSend key={s.sendId} send={s} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** One send of the run (a check or a send): when, what, how it ended, the HRMS's words for SIS's answer. */
function RunSend({ send }: { send: SisSendRow }) {
  const { t } = useTranslation()
  const tag = sisSendTag(send)
  const kind = sisSendKindKey(send.kind, send.dryRun)
  return (
    <li>
      <strong>{kind ? t(kind) : send.kind}</strong> <span className={`pay-tag pay-tag--${tag.tone}`}>{t(tag.key)}</span>
      {send.message && <div className="sis-said" dir="auto">{sisSay(send.message, t)}</div>}
      <div className="pay-sub">
        {stamp(send.startedUtc)} · {send.userName ?? t('sis.sends.automatic')}
        {send.httpStatus != null && <> · HTTP {send.httpStatus}</>}
        {send.host && <> · {send.host}</>}
      </div>
    </li>
  )
}

/** The answer of "Check with SIS": its verdict, what SIS already holds, the HRMS's own reasons, each row's answer. */
function CheckResult({ result, onHide }: { result: SisCheckResult; onHide: () => void }) {
  const { t } = useTranslation()
  const tone = sisCheckTone(result.verdict)
  return (
    <div className={`sis-check sis-check--${tone}`} role="status">
      <div className="sis-state">
        <span className={`pay-tag pay-tag--${tone}`}>{t(`sis.check.verdict.${result.verdict}`)}</span>
        <span className="sis-said" dir="auto">{sisSay(result.message, t)}</span>
      </div>
      <div className="pay-sub">
        {t('sis.check.checkedAt', { when: ltr(stamp(result.checkedAtUtc)) })}
        {sisCheckShowsTotals(result) && (
          <>
            {' · '}
            {result.expenseDate ? t('sis.run.datedOn', { date: ltr(result.expenseDate) }) : t('sis.run.datedSendDay')}
            {' · '}
            {t('sis.check.total', { total: ltr(money(result.totalUsd)) })}
          </>
        )}
      </div>

      {result.problems.length > 0 && (
        <ul className="sis-problems">
          {result.problems.map((p) => (
            <li key={p} dir="auto">
              {sisSay(p, t)}
            </li>
          ))}
        </ul>
      )}

      {result.foundInSis.length > 0 && (
        <div className="sis-found">
          <div>{t('sis.check.foundInSis')}</div>
          <ul className="sis-problems">
            {result.foundInSis.map((f, i) => (
              <li key={`${f.number ?? ''}-${i}`}>
                <b dir="ltr">{f.number ?? t('common.dash')}</b> · <span dir="ltr">{money(f.amount)} {f.currencyCode ?? ''}</span>
                {f.branchName && <> · <span dir="auto">{f.branchName}</span></>}
                {f.expenseDate && <> · <span dir="ltr">{f.expenseDate.slice(0, 10)}</span></>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.rows.length > 0 && (
        <ul className="sis-answer-list">
          {result.rows.map((r) => {
            const answer = sisCheckAnswer(r)
            return (
              <li key={r.rowNo}>
                <div className="sis-answer-head">
                  <strong dir="auto">{r.sisIsHeadOffice ? t('sis.run.headOffice') : r.sisBranchName || t('sis.run.noSisBranch')}</strong>
                  {r.hrmsBranches.length > 0 && <span className="pay-sub" dir="auto">{r.hrmsBranches.join(', ')}</span>}
                  <span className="pay-sub">
                    <span dir="ltr">{money(r.amount)} USD</span> · {t('sis.check.people', { count: r.employeeCount })}
                  </span>
                  <span className={`pay-tag pay-tag--${sisCheckAnswerTone(answer)}`}>{t(`sis.check.answer.${answer}`)}</span>
                </div>
                <SisErrors errors={r.sisErrors ?? []} message={r.sisMessage} />
                {!r.sent && r.note && <div className="pay-sub" dir="auto">{sisSay(r.note, t)}</div>}
              </li>
            )
          })}
        </ul>
      )}

      <button type="button" className="link-button" onClick={onHide}>
        {t('sis.check.hide')}
      </button>
    </div>
  )
}
