import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Loader } from '@mantine/core'
import { getErrorMessage } from '../../api/errorMessage'
import { Modal } from '../../components/dialogs'
import { sisSendsService } from '../../services/sisService'
import type { SisSendRow, SisSummary } from '../../types/sis'
import { stamp } from '../bookings/bookingShared'
import { prettyJson, sisBookingTone, sisSendKindKey, sisSendPath, sisSendTag, sisSummaryRunWhat, sisSummaryTone, sisWhat, type SisWhat } from '../payroll/sisSendRules'
import { sisSay } from '../payroll/sisServerWords'
import { SettingsCard } from './SettingsCard'
import '../bookings/payments.css'

/** A value set inside a sentence as its own left-to-right run (a date, a reference). Invisible in English. */
const ltr = (v: string) => `⁦${v}⁩`

/** What a send or a not-posted item is about, in the page's words. */
function WhatWords({ what }: { what: SisWhat }) {
  const { t } = useTranslation()
  if (!what) return <>{t('sis.what.none')}</>
  switch (what.kind) {
    case 'payroll':
      return <>{t(what.supplemental ? 'sis.what.payrollSupplemental' : 'sis.what.payroll', { period: ltr(what.period) })}</>
    case 'run':
      return <>{t('sis.what.run', { id: what.runId })}</>
    case 'booking':
      return <span dir="ltr">{what.ref}</span>
    default:
      return <span dir="auto">{what.text}</span>
  }
}

/**
 * "NOT POSTED TO SIS" (script 133, Settings > SIS link): the approved payroll runs (approved after the SIS link existed)
 * with no posting, and the bookings whose send to SIS is not done, each linking to its page. Runs approved before the
 * link existed are not counted: they may have been entered in SIS by hand.
 */
export function SisNotPostedCard({ refreshKey }: { refreshKey: number }) {
  const { t } = useTranslation()
  const [summary, setSummary] = useState<SisSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    sisSendsService
      .summary()
      .then((answer) => {
        if (stale) return
        setSummary(answer)
        setError(null)
      })
      .catch((err) => {
        if (!stale) setError(sisSay(getErrorMessage(err), t))
      })
    return () => {
      stale = true
    }
  }, [refreshKey, t])

  const runs = summary?.payrollRuns.count ?? 0
  const bookings = summary?.bookings.count ?? 0
  const total = runs + bookings

  return (
    <SettingsCard
      title={t('sis.notPosted.title')}
      headExtra={
        summary && <span className={`pay-tag ${total > 0 ? 'pay-tag--bad' : 'pay-tag--good'}`}>{total > 0 ? total : t('sis.notPosted.allPosted')}</span>
      }
    >
      {error && (
        <div className="alert alert--warning" role="alert" dir="auto">
          {error}
        </div>
      )}
      {!summary && !error && <Loader size={24} />}
      {summary && (
        <>
          <p className="sis-summary-line">
            {total > 0
              ? t('sis.notPosted.line', { runs: t('sis.notPosted.runs', { count: runs }), bookings: t('sis.notPosted.bookings', { count: bookings }) })
              : t('sis.notPosted.none')}
          </p>
          {summary.payrollRuns.items.length > 0 && (
            <ul className="gw-history sis-summary-list">
              {summary.payrollRuns.items.map((r) => (
                <li key={`r${r.runId}`}>
                  <div className="sis-summary-head">
                    <Link to={r.path}>
                      <WhatWords what={sisSummaryRunWhat(r)} />
                    </Link>
                    <span className={`pay-tag pay-tag--${sisSummaryTone(r.state)}`}>{t(`sis.notPosted.state.${r.state}`, { defaultValue: r.state })}</span>
                    {r.approvedAtUtc && <span className="pay-sub">{t('sis.notPosted.approved', { when: ltr(stamp(r.approvedAtUtc)) })}</span>}
                  </div>
                  <div className="sis-said" dir="auto">{sisSay(r.message, t)}</div>
                </li>
              ))}
            </ul>
          )}
          {summary.bookings.items.length > 0 && (
            <ul className="gw-history sis-summary-list">
              {summary.bookings.items.map((b) => (
                <li key={`b${b.bookingId}`}>
                  <div className="sis-summary-head">
                    <Link to={b.path} dir="ltr">
                      {b.bookingRef ?? `#${b.bookingId}`}
                    </Link>
                    {b.state && <span className={`pay-tag pay-tag--${sisBookingTone(b.state)}`}>{t(`sis.bookingState.${b.state}`, { defaultValue: b.state })}</span>}
                  </div>
                  {b.message && <div className="sis-said" dir="auto">{sisSay(b.message, t)}</div>}
                </li>
              ))}
            </ul>
          )}
          {(summary.payrollRuns.count > summary.payrollRuns.items.length || summary.bookings.count > summary.bookings.items.length) && (
            <p className="sis-note">{t('sis.notPosted.more')}</p>
          )}
          {summary.since && <p className="sis-note">{t('sis.notPosted.since', { when: ltr(stamp(summary.since)) })}</p>}
        </>
      )}
    </SettingsCard>
  )
}

/**
 * "LAST SENDS" (script 133, Settings > SIS link): the last 20 sends to SIS (sis.SEND_LOG), checks included, newest
 * first: when, what about, the kind, how it ended, the HRMS's words for SIS's answer; "Details" shows the rows sent and
 * SIS's answer as they were (never a header, a token or a password: the server keeps none).
 */
export function SisLastSendsCard({ refreshKey }: { refreshKey: number }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<SisSendRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [again, setAgain] = useState(0)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    let stale = false
    sisSendsService
      .recent(20)
      .then((answer) => {
        if (stale) return
        setItems(answer.items)
        setError(null)
      })
      .catch((err) => {
        if (!stale) setError(sisSay(getErrorMessage(err), t))
      })
      .finally(() => {
        if (!stale) setLoading(false)
      })
    return () => {
      stale = true
    }
  }, [refreshKey, again, t])

  const readAgain = useCallback(() => {
    setLoading(true)
    setAgain((n) => n + 1)
  }, [])

  return (
    <SettingsCard
      title={t('sis.sends.title')}
      description={t('sis.sends.description')}
      headExtra={
        <Button variant="light" size="xs" onClick={readAgain} loading={loading}>
          {t('sis.sends.readAgain')}
        </Button>
      }
    >
      {error && (
        <div className="alert alert--warning" role="alert" dir="auto">
          {error}
        </div>
      )}
      {!items && !error && <Loader size={24} />}
      {items && items.length === 0 && <p className="sis-note">{t('sis.sends.none')}</p>}
      {items && items.length > 0 && (
        <ul className="gw-history sis-send-list">
          {items.map((s) => {
            const tag = sisSendTag(s)
            const kind = sisSendKindKey(s.kind, s.dryRun)
            const path = sisSendPath(s)
            return (
              <li key={s.sendId}>
                <div className="sis-summary-head">
                  <span className={`pay-tag pay-tag--${tag.tone}`}>{t(tag.key)}</span>
                  <strong>{kind ? t(kind) : s.kind}</strong>
                  {path ? (
                    <Link to={path}>
                      <WhatWords what={sisWhat(s)} />
                    </Link>
                  ) : (
                    <span>
                      <WhatWords what={sisWhat(s)} />
                    </span>
                  )}
                </div>
                {s.message && <div className="sis-said" dir="auto">{sisSay(s.message, t)}</div>}
                <div className="pay-sub">
                  {stamp(s.startedUtc)} · {s.userName ?? t('sis.sends.automatic')}
                  {s.httpStatus != null && <> · HTTP {s.httpStatus}</>}
                  {s.host && <> · <span dir="ltr">{s.host}</span></>} ·{' '}
                  <button type="button" className="link-button" onClick={() => setOpen(s.sendId)}>
                    {t('sis.sends.details')}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {open != null && <SendDetails sendId={open} onClose={() => setOpen(null)} />}
    </SettingsCard>
  )
}

/** One send as it was: where, when, SIS's status, the body sent and SIS's answer. */
function SendDetails({ sendId, onClose }: { sendId: number; onClose: () => void }) {
  const { t } = useTranslation()
  const [send, setSend] = useState<SisSendRow | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    sisSendsService
      .one(sendId)
      .then((answer) => {
        if (!stale) setSend(answer)
      })
      .catch((err) => {
        if (!stale) setError(sisSay(getErrorMessage(err), t))
      })
    return () => {
      stale = true
    }
  }, [sendId, t])

  const kind = send ? sisSendKindKey(send.kind, send.dryRun) : null
  return (
    <Modal opened onClose={onClose} title={t('sis.sends.detailsTitle', { id: sendId })} centered size="lg">
      {error && (
        <div className="alert alert--error" role="alert" dir="auto">
          {error}
        </div>
      )}
      {!send && !error && <Loader size={24} />}
      {send && (
        <div className="sis-send-details">
          <dl className="sis-facts">
            <dt>{t('sis.sends.kindLabel')}</dt>
            <dd>
              {kind ? t(kind) : send.kind}
              {send.dryRun && <> · {t('sis.sends.dryRun')}</>}
            </dd>
            <dt>{t('sis.sends.whatLabel')}</dt>
            <dd>
              <WhatWords what={sisWhat(send)} />
            </dd>
            <dt>{t('sis.sends.where')}</dt>
            <dd dir="ltr">{[send.host, send.path].filter(Boolean).join('') || t('common.dash')}</dd>
            <dt>{t('sis.sends.when')}</dt>
            <dd>
              {stamp(send.startedUtc)}
              {send.finishedUtc ? <> → {stamp(send.finishedUtc)}</> : <> · {t(sisSendTag(send).key)}</>}
            </dd>
            <dt>{t('sis.sends.answer')}</dt>
            <dd>
              {send.httpStatus != null ? `HTTP ${send.httpStatus}` : t('sis.sends.noAnswer')}
              {send.saved != null && <> · {send.saved ? t('sis.sends.savedTrue') : t('sis.sends.savedFalse')}</>}
            </dd>
            <dt>{t('sis.sends.by')}</dt>
            <dd>{send.userName ?? t('sis.sends.automatic')}</dd>
          </dl>
          {send.message && <p className="sis-said" dir="auto">{sisSay(send.message, t)}</p>}
          <div className="sis-json-title">{t('sis.sends.request')}</div>
          <pre className="sis-json" dir="ltr">
            {prettyJson(send.requestJson) || t('common.dash')}
          </pre>
          <div className="sis-json-title">{t('sis.sends.response')}</div>
          <pre className="sis-json" dir="ltr">
            {prettyJson(send.responseJson) || t('common.dash')}
          </pre>
        </div>
      )}
    </Modal>
  )
}
