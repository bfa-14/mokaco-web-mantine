import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Loader } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { ApiError } from '../../api/client'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { Modal } from '../../components/dialogs'
import { bookingSisService } from '../../services/sisService'
import type { BookingSisCheckResult, BookingSisPayment, BookingSisView, SisSendRow } from '../../types/sis'
import { sisSendKindKey, sisSendTag } from '../payroll/sisSendRules'
import { sisSay } from '../payroll/sisServerWords'
import {
  bookingSisActions,
  bookingSisCancelTone,
  bookingSisCheckTone,
  bookingSisLostPayments,
  bookingSisPaymentTone,
  bookingSisPollMs,
  bookingSisQuiet,
  bookingSisTone,
  bookingSisWhere,
  paymentLineText,
} from './bookingSisRules'
import { BOOKING_MANAGE, dayLabel, money, stamp } from './bookingShared'
import './payments.css'
import './bookingSis.css'

/** A value set inside a sentence as its own left-to-right run (a reference, a day, an amount). Invisible in English. */
const ltr = (v: string) => `⁦${v}⁩`

/**
 * THE BOOKING'S SIS STATE (API script 133, part E), at the foot of the booking drawer. With "Send bookings to SIS" on
 * (Settings > SIS link > Bookings), a confirmed booking goes to SIS as an invoice with its first payment, its later
 * payments one by one, and its cancellation; the HRMS does it by itself every minute. This block says where that stands:
 * not sent (and why), waiting, posted (SIS's invoice number, each payment's number), refused (SIS's own words), SIS
 * without bookings yet, or an answer lost. A person acts only after a refusal or a lost answer:
 *
 *   - "Send again" (SIS_LINK_ADMIN or BOOKING_MANAGE, where the server allows it) sends what is due now. After a
 *     payment's answer was lost it asks first: the payment may be in SIS already, and SIS would record it twice.
 *   - "Check with SIS" (the same permissions) has SIS check the invoice as it would be sent now: nothing is saved.
 *
 * The block's own words are translated; the server's known sentences are given in the page's words; SIS's own words stay
 * as SIS wrote them (dir="auto"). A database without script 133 answers 503: the block is not shown at all. The drawer
 * mounts it once per booking (keyed by the booking), so a check or a refusal never shows under another booking.
 */
export function BookingSisBlock({
  bookingId,
  revision,
  onAttention,
}: {
  bookingId: number
  revision: number
  /** Told whether a person must act, each time the block reads the booking's SIS state (the drawer's header badge). */
  onAttention?: (attention: boolean) => void
}) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const holdsSisAdmin = hasPermission(PERMISSION.SIS_LINK_ADMIN)
  const holdsManage = hasPermission(BOOKING_MANAGE)

  const [view, setView] = useState<BookingSisView | null>(null)
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'send' | 'check' | null>(null)
  const [check, setCheck] = useState<BookingSisCheckResult | null>(null)
  const [asking, setAsking] = useState(false)
  const [checkedInSis, setCheckedInSis] = useState(false)
  const [showSends, setShowSends] = useState(false)
  /** When the view was read: "sent again after" is shown only while that moment is still ahead. */
  const [readAt, setReadAt] = useState(0)
  const polls = useRef(0)

  const load = useCallback(() => {
    bookingSisService
      .get(bookingId)
      .then((answer) => {
        setView(answer)
        setReadAt(Date.now())
        setHidden(false)
      })
      .catch((err) => {
        // advisory: a database without script 133 (503), or a booking gone (404), shows no block
        if (err instanceof ApiError && (err.status === 503 || err.status === 404 || err.status === 403)) setHidden(true)
        setView(null)
      })
  }, [bookingId])

  // a new booking, or something changed in the drawer (a payment, a refund, a status): read again
  useEffect(() => {
    polls.current = 0
    load()
  }, [load, revision])

  // the drawer's header badge follows the state read last (after a Send again or a Check too)
  useEffect(() => {
    if (view && onAttention) onAttention(view.attention)
  }, [view, onAttention])

  // while something is being sent, or the HRMS is about to send it, read again for a while
  useEffect(() => {
    const wait = bookingSisPollMs(view, polls.current, Date.now())
    if (wait == null) return
    const timer = window.setTimeout(() => {
      polls.current += 1
      load()
    }, wait)
    return () => window.clearTimeout(timer)
  }, [view, load])

  async function send(confirmed: boolean) {
    setAsking(false)
    setBusy('send')
    setError(null)
    setCheck(null)   // a check made before the send no longer says where the booking stands
    try {
      const answer = await bookingSisService.send(bookingId, confirmed)
      notifications.show({ message: sisSay(answer.message, t), color: answer.ok ? 'green' : 'orange' })
      if (answer.view) {
        setView(answer.view)
        setReadAt(Date.now())
      } else load()
    } catch (err) {
      setError(sisSay(getErrorMessage(err), t))
      load()
    } finally {
      setBusy(null)
      setCheckedInSis(false)
    }
  }

  async function runCheck() {
    setBusy('check')
    setError(null)
    try {
      setCheck(await bookingSisService.check(bookingId))
    } catch (err) {
      setCheck(null)
      setError(sisSay(getErrorMessage(err), t))
    } finally {
      setBusy(null)
      load()   // the check is one of the booking's sends now
    }
  }

  if (hidden) return null
  if (!view) {
    return (
      <section className="bk-sis" aria-busy="true">
        <h3 className="card-title bk-sis-title">{t('sis.booking.title')}</h3>
        <Loader size={18} />
      </section>
    )
  }

  const actions = bookingSisActions(view, holdsSisAdmin, holdsManage)
  const lost = bookingSisLostPayments(view)
  const where = bookingSisWhere(view)
  const quiet = bookingSisQuiet(view)
  const payments = view.payments
  const sends = view.sends ?? []
  const showWhere = !quiet && view.state !== 'skipped' && view.state !== 'notIncluded'

  return (
    <section className="bk-sis">
      <h3 className="card-title bk-sis-title">{t('sis.booking.title')}</h3>

      <div className="bk-sis-state">
        <span className={`pay-tag pay-tag--${bookingSisTone(view.state)}`}>{t(`sis.booking.state.${view.state}`)}</span>
        {view.invoiceNumber && (
          <span className="bk-sis-number" dir="ltr">
            {view.invoiceNumber}
          </span>
        )}
        {view.attention && <span className="pay-tag pay-tag--bad">{t('sis.booking.attention')}</span>}
      </div>
      <div className="sis-said bk-sis-message" dir="auto">
        {sisSay(view.message, t)}
      </div>

      {!quiet && (
        <dl className="bk-sis-facts">
          {view.postedUtc && (
            <>
              <dt>{t('sis.booking.postedAt')}</dt>
              <dd>{stamp(view.postedUtc)}</dd>
            </>
          )}
          {view.date && view.state !== 'skipped' && (
            <>
              <dt>{view.invoiceNumber ? t('sis.booking.datedOn') : t('sis.booking.wouldBeDated')}</dt>
              <dd>{dayLabel(view.date)}</dd>
            </>
          )}
          {showWhere && (
            <>
              <dt>{t('sis.booking.branch')}</dt>
              <dd>
                {where.kind === 'none' ? (
                  t('sis.booking.noBranch')
                ) : (
                  <>
                    <bdi>{where.hrms}</bdi>
                    <span className="pay-sub"> · {t(where.from === 'room' ? 'sis.booking.fromRoom' : 'sis.booking.fromDefault')}</span>
                    <br />
                    {where.kind === 'unmatched' ? (
                      <span className="bk-sis-warn">{t('sis.booking.notMatched')}</span>
                    ) : (
                      <>
                        {t('sis.booking.inSis')} <bdi>{where.headOffice ? t('sis.run.headOffice') : where.sis}</bdi>
                      </>
                    )}
                  </>
                )}
              </dd>
            </>
          )}
          {view.lastTriedUtc && view.state !== 'posted' && (
            <>
              <dt>{t('sis.booking.lastTried')}</dt>
              <dd>
                {stamp(view.lastTriedUtc)}
                {view.attempts > 0 && <span className="pay-sub"> · {t('sis.booking.attempts', { count: view.attempts })}</span>}
              </dd>
            </>
          )}
          {view.retryAfterUtc && Date.parse(view.retryAfterUtc) > readAt && view.state !== 'posted' && (
            <>
              <dt>{t('sis.booking.nextTry')}</dt>
              <dd>{stamp(view.retryAfterUtc)}</dd>
            </>
          )}
        </dl>
      )}

      {view.problems.length > 1 && (
        <ul className="sis-problems bk-sis-list">
          {view.problems.slice(1).map((p) => (
            <li key={p} dir="auto">
              {sisSay(p, t)}
            </li>
          ))}
        </ul>
      )}

      {view.maybeInSis && view.state !== 'posted' && <div className="pay-sub bk-sis-note">{t('sis.booking.maybeInSis')}</div>}

      {view.cancel.state !== 'none' && (
        <div className="bk-sis-line">
          <span className={`pay-tag pay-tag--${bookingSisCancelTone(view.cancel.state)}`}>{t(`sis.booking.cancel.${view.cancel.state}`)}</span>
          {view.cancel.message && (
            <span className="sis-said" dir="auto">
              {sisSay(view.cancel.message, t)}
            </span>
          )}
        </div>
      )}

      {!quiet && payments.length > 0 && (
        <>
          <div className="bk-sis-sub">{t('sis.booking.payments')}</div>
          <ul className="bk-sis-payments">
            {payments.map((p) => (
              <PaymentState key={p.paymentId} payment={p} />
            ))}
          </ul>
        </>
      )}

      {view.notes.length > 0 && (
        <ul className="bk-sis-notes">
          {view.notes.map((n) => (
            <li key={n} dir="auto">
              {sisSay(n, t)}
            </li>
          ))}
        </ul>
      )}

      {error && (
        <div className="alert alert--error sis-said bk-sis-alert" role="alert" dir="auto">
          {error}
        </div>
      )}

      {(actions.send || actions.check) && (
        <div className="bk-sis-actions">
          {actions.send && (
            <Button
              size="compact-sm"
              color={view.attention ? 'red' : undefined}
              onClick={() => (actions.askChecked ? setAsking(true) : void send(false))}
              loading={busy === 'send'}
              disabled={busy != null}
            >
              {t('sis.booking.sendAgain')}
            </Button>
          )}
          {actions.check && (
            <Button size="compact-sm" variant="default" onClick={() => void runCheck()} loading={busy === 'check'} disabled={busy != null}>
              {t('sis.booking.check')}
            </Button>
          )}
        </div>
      )}

      {check && <CheckResult result={check} onHide={() => setCheck(null)} />}

      {sends.length > 0 && (
        <div className="bk-sis-sends">
          <button type="button" className="link-button" onClick={() => setShowSends((v) => !v)}>
            {showSends ? t('sis.booking.hideSends') : t('sis.booking.showSends', { count: sends.length })}
          </button>
          {showSends && (
            <ul>
              {sends.map((s) => (
                <SendLine key={s.sendId} send={s} />
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal opened={asking} onClose={() => busy == null && setAsking(false)} title={t('sis.booking.askTitle')} centered>
        <div className="bk-sis-ask">
        <p>{t('sis.booking.askBody', { count: lost.length })}</p>
        <ul className="sis-problems">
          {lost.map((p) => (
            <li key={p.paymentId}>
              <span dir="ltr">{money(Math.abs(p.amount), p.currencyCode ?? '')}</span> ·{' '}
              <bdi>{paymentLineText(p.method, p.whishTransactionNo, null)}</bdi> · {stamp(p.paidUtc)}
            </li>
          ))}
        </ul>
        <p className="sis-note">{t('sis.booking.askHow')}</p>
        <Checkbox
          checked={checkedInSis}
          onChange={(e) => setCheckedInSis(e.currentTarget.checked)}
          label={t('sis.booking.askChecked', { count: lost.length })}
        />
        <div className="pay-refund-actions">
          <Button variant="default" onClick={() => setAsking(false)} disabled={busy != null}>
            {t('common.cancel')}
          </Button>
          <Button color="red" onClick={() => void send(true)} loading={busy === 'send'} disabled={!checkedInSis}>
            {t('sis.booking.sendAgain')}
          </Button>
        </div>
        </div>
      </Modal>
    </section>
  )
}

/** One payment line's SIS state: the amount, how it was paid (and as which SIS method), SIS's number, the sentence. */
function PaymentState({ payment: p }: { payment: BookingSisPayment }) {
  const { t } = useTranslation()
  const how = paymentLineText(p.method, p.whishTransactionNo, null)
  return (
    <li>
      <div className="bk-sis-pay-head">
        <span dir="ltr" className="bk-sis-amount">
          {p.isRefund ? '−' : ''}
          {money(Math.abs(p.amount), p.currencyCode ?? '')}
        </span>
        <bdi>{p.isRefund ? `${t('booking.drawer.refundLine')} · ${how}` : how}</bdi>
        <span className={`pay-tag pay-tag--${bookingSisPaymentTone(p.state)}`}>{t(`sis.booking.payState.${p.state}`)}</span>
        {p.sisPaymentNumber && <span className="bk-sis-number" dir="ltr">{p.sisPaymentNumber}</span>}
      </div>
      {p.sisPayment && !p.isRefund && p.sisPayment !== p.method && (
        <div className="pay-sub">{t('sis.booking.sentAs', { name: ltr(p.sisPayment) })}</div>
      )}
      {p.message && (
        <div className="pay-sub sis-said" dir="auto">
          {sisSay(p.message, t)}
        </div>
      )}
    </li>
  )
}

/** One send of the booking (a check, the invoice, a payment, the cancel): when, how it ended, the HRMS's words. */
function SendLine({ send }: { send: SisSendRow }) {
  const { t } = useTranslation()
  const tag = sisSendTag(send)
  const kind = sisSendKindKey(send.kind, send.dryRun)
  return (
    <li>
      <strong>{kind ? t(kind) : send.kind}</strong> <span className={`pay-tag pay-tag--${tag.tone}`}>{t(tag.key)}</span>
      {send.message && (
        <div className="sis-said" dir="auto">
          {sisSay(send.message, t)}
        </div>
      )}
      <div className="pay-sub">
        {stamp(send.startedUtc)} · {send.userName ?? t('sis.sends.automatic')}
        {send.httpStatus != null && <> · HTTP {send.httpStatus}</>}
      </div>
    </li>
  )
}

/** The answer of "Check with SIS": its verdict, the row as it would be sent, and what SIS said of it. */
function CheckResult({ result, onHide }: { result: BookingSisCheckResult; onHide: () => void }) {
  const { t } = useTranslation()
  const tone = bookingSisCheckTone(result.verdict)
  const row = result.row
  return (
    <div className={`sis-check bk-sis-check sis-check--${tone}`} role="status">
      <div className="bk-sis-state">
        <span className={`pay-tag pay-tag--${tone}`}>{t(`sis.booking.verdict.${result.verdict}`)}</span>
      </div>
      <div className="sis-said bk-sis-message" dir="auto">
        {sisSay(result.message, t)}
      </div>
      <div className="pay-sub">{t('sis.booking.checkedAt', { when: ltr(stamp(result.checkedAtUtc)) })}</div>

      {result.problems.length > 1 && (
        <ul className="sis-problems">
          {result.problems.slice(1).map((p) => (
            <li key={p} dir="auto">
              {sisSay(p, t)}
            </li>
          ))}
        </ul>
      )}

      {(result.sisErrors.length > 0 || result.sisMessage) && (
        <ul className="sis-errors">
          {result.sisErrors.map((e, i) => (
            <li key={`${e.field ?? ''}-${i}`} dir="auto">
              {e.field && <span className="sis-field">{e.field}</span>} {e.message}
            </li>
          ))}
          {result.sisMessage && <li dir="auto">{result.sisMessage}</li>}
        </ul>
      )}

      {row && (
        <dl className="bk-sis-facts bk-sis-row">
          <dt>{t('sis.booking.row.date')}</dt>
          <dd dir="ltr">{row.date ?? t('common.dash')}</dd>
          <dt>{t('sis.booking.row.branch')}</dt>
          <dd dir="ltr">{row.branch ?? t('common.dash')}</dd>
          <dt>{t('sis.booking.row.customer')}</dt>
          <dd>
            <bdi>{row.customerName ?? t('common.dash')}</bdi>
            {row.customerPhone && (
              <>
                {' · '}
                <span dir="ltr">{row.customerPhone}</span>
              </>
            )}
          </dd>
          <dt>{t('sis.booking.row.description')}</dt>
          <dd dir="auto">{row.description ?? t('common.dash')}</dd>
          <dt>{t('sis.booking.row.amount')}</dt>
          <dd dir="ltr">
            {row.amount ?? t('common.dash')} {row.currency ?? ''}
          </dd>
          <dt>{t('sis.booking.row.payment')}</dt>
          <dd>
            {row.payment ? (
              <>
                <span dir="ltr">
                  {row.paidAmount} {row.currency ?? ''}
                </span>{' '}
                · <bdi>{row.payment}</bdi>
                {row.paymentReference && (
                  <>
                    {' · '}
                    <span dir="ltr">{row.paymentReference}</span>
                  </>
                )}
              </>
            ) : (
              t('sis.booking.row.noPayment')
            )}
          </dd>
        </dl>
      )}

      <button type="button" className="link-button" onClick={onHide}>
        {t('sis.check.hide')}
      </button>
    </div>
  )
}
