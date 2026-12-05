import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Loader, Select, Switch, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { ApiError } from '../../api/client'
import { getErrorMessage } from '../../api/errorMessage'
import { Modal } from '../../components/dialogs'
import { bookingSisService } from '../../services/sisService'
import type { BookingSisSettings } from '../../types/sis'
import { stamp } from '../bookings/bookingShared'
import {
  bookingSisBranchOf,
  bookingSisCardProblems,
  bookingSisDefaultBranch,
  bookingSisMatchLabel,
  bookingSisMethodText,
  bookingSisOn,
  bookingSisRoomBranch,
  bookingSisSettingsChanged,
  bookingSisSettingsPayload,
  defaultSisPaymentName,
  NO_EDITS,
  type BookingSisEdits,
} from '../bookings/bookingSisRules'
import { sisSay } from '../payroll/sisServerWords'
import { SettingRow, SettingRows, SettingsCard } from './SettingsCard'
import '../bookings/payments.css'

/** A day from the server (yyyy-MM-dd) as its own left-to-right run inside a sentence. */
const ltr = (v: string) => `⁦${v}⁩`

/**
 * SETTINGS > SIS LINK > BOOKINGS (script 133, part E; SIS_LINK_ADMIN). With "Send bookings to SIS" on, every booking
 * created from the day it was first switched on goes to SIS as income, by itself, once it is confirmed: an invoice with
 * its first payment, the later payments one by one, and its cancellation. Off by default.
 *
 *   - "Bookings belong to": the HRMS branch of a booking whose room has none; each room may have its own. That HRMS branch
 *     goes to SIS through the branch matches above ("Branches"): a branch not matched sends nothing.
 *   - Each HRMS payment method goes to SIS as a SIS payment method NAME: the same name by default ('Card (MPGS)' as
 *     'Card'). SIS has no "Whish" method of its own: its administrator adds one (type Other).
 *   - Until SIS has bookings (its version 33), the bookings wait: "SIS does not have bookings yet", asked again hourly.
 *
 * The card keeps its own changes over what the server holds, so reading it again (after the branches above are saved)
 * loses nothing typed; "Save" sends the whole card. Nothing here changes anything in SIS.
 */
export function SisBookingsCard({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { t } = useTranslation()
  const [view, setView] = useState<BookingSisSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [edits, setEdits] = useState<BookingSisEdits>(NO_EDITS)
  const [busy, setBusy] = useState(false)
  const [confirmOn, setConfirmOn] = useState(false)
  const [again, setAgain] = useState(0)

  useEffect(() => {
    let stale = false
    bookingSisService
      .settings()
      .then((answer) => {
        if (stale) return
        setView(answer)
        setError(null)
        setMissing(false)
      })
      .catch((err) => {
        if (stale) return
        // a database without script 133: one sentence, no card body
        setMissing(err instanceof ApiError && err.status === 503)
        setError(sisSay(getErrorMessage(err), t))
      })
    return () => {
      stale = true
    }
  }, [refreshKey, again, t])

  const readAgain = useCallback(() => setAgain((n) => n + 1), [])

  const branchChoices = useMemo(() => {
    if (!view) return []
    return view.branches.map((b) => {
      const sis = bookingSisMatchLabel(b, t('sis.run.headOffice'))
      const name = b.isActive ? b.name : t('sis.branches.inactiveHrms', { name: b.name })
      return { value: String(b.branchId), label: sis ? t('sis.bookings.branchOption', { name, sis }) : t('sis.bookings.branchOptionUnmatched', { name }) }
    })
  }, [view, t])

  async function save() {
    if (!view) return
    setConfirmOn(false)
    setBusy(true)
    setError(null)
    try {
      const answer = await bookingSisService.saveSettings(bookingSisSettingsPayload(view, edits))
      notifications.show({ message: sisSay(answer.message, t), color: 'green' })
      setEdits(NO_EDITS)
      readAgain()
      onChanged()
    } catch (err) {
      setError(sisSay(getErrorMessage(err), t))
    } finally {
      setBusy(false)
    }
  }

  if (!view) {
    return (
      <SettingsCard title={t('sis.bookings.title')} description={t('sis.bookings.description')}>
        {error ? (
          <div className={`alert ${missing ? 'alert--warning' : 'alert--error'}`} role="alert" dir="auto">
            {error}
          </div>
        ) : (
          <Loader size={24} />
        )}
      </SettingsCard>
    )
  }

  const on = bookingSisOn(view, edits)
  const turningOn = on && !view.on
  const changed = bookingSisSettingsChanged(view, edits)
  const fallback = bookingSisDefaultBranch(view, edits)
  const problems = bookingSisCardProblems(view, edits)
  const c = view.counts
  const roomBranchValue = (roomId: number) => {
    const id = bookingSisRoomBranch(view, edits, roomId)
    return id == null ? null : String(id)
  }
  const roomHint = (roomId: number) => {
    const own = bookingSisRoomBranch(view, edits, roomId)
    const branch = bookingSisBranchOf(view, own ?? fallback)
    if (!branch) return t('sis.bookings.roomNoBranch')
    const sis = bookingSisMatchLabel(branch, t('sis.run.headOffice'))
    const base = own == null ? t('sis.bookings.roomUsesDefault', { name: branch.name }) : t('sis.bookings.roomOwn', { name: branch.name })
    return sis ? `${base} ${t('sis.bookings.goesTo', { sis })}` : `${base} ${t('sis.bookings.notMatched', { name: branch.name })}`
  }

  return (
    <SettingsCard
      title={t('sis.bookings.title')}
      description={t('sis.bookings.description')}
      headExtra={<span className={`pay-tag ${view.on ? 'pay-tag--good' : 'pay-tag--plain'}`}>{view.on ? t('sis.bookings.onTag') : t('sis.bookings.offTag')}</span>}
    >
      {view.on && !view.linkOn && <div className="alert alert--warning gw-check">{t('sis.bookings.linkOff')}</div>}

      <SettingRows>
        <SettingRow
          label={t('sis.bookings.switch')}
          hint={t('sis.bookings.switchHint')}
          note={
            view.fromDate
              ? t(view.on ? 'sis.bookings.fromDate' : 'sis.bookings.fromDateOff', { day: ltr(view.fromDate) })
              : on
                ? t('sis.bookings.fromToday')
                : undefined
          }
          meta={view.changedUtc ? t('sis.bookings.changed', { when: stamp(view.changedUtc), by: view.changedBy ?? t('common.dash') }) : undefined}
          control={
            <Switch
              checked={on}
              onChange={(event) => {
                const checked = event.currentTarget.checked
                setEdits((current) => ({ ...current, on: checked }))
              }}
              aria-label={t('sis.bookings.switch')}
            />
          }
        />
        <SettingRow
          label={t('sis.bookings.belongTo')}
          hint={t('sis.bookings.belongToHint')}
          control={
            <Select
              data={branchChoices}
              value={fallback == null ? null : String(fallback)}
              onChange={(next) => setEdits((current) => ({ ...current, defaultBranchId: next ? Number(next) : null }))}
              placeholder={t('sis.bookings.notChosen')}
              clearable
              searchable
              w={{ base: '100%', xs: 300 }}
              aria-label={t('sis.bookings.belongTo')}
            />
          }
        />
      </SettingRows>

      <div className="sis-side-title sis-bookings-sub">{t('sis.bookings.rooms')}</div>
      <p className="sis-note">{t('sis.bookings.roomsHint')}</p>
      {view.rooms.length === 0 ? (
        <p className="sis-note">{t('sis.bookings.noRooms')}</p>
      ) : (
        <SettingRows>
          {view.rooms.map((room) => {
            const name = room.name ?? room.code ?? `#${room.roomId}`
            return (
              <SettingRow
                key={room.roomId}
                label={room.isActive ? name : t('sis.bookings.inactiveRoom', { name })}
                hint={roomHint(room.roomId)}
                control={
                  <Select
                    data={branchChoices}
                    value={roomBranchValue(room.roomId)}
                    onChange={(next) => setEdits((current) => ({ ...current, rooms: { ...current.rooms, [room.roomId]: next ? Number(next) : null } }))}
                    placeholder={t('sis.bookings.roomDefault')}
                    clearable
                    searchable
                    w={{ base: '100%', xs: 300 }}
                    aria-label={t('sis.bookings.roomBranchOf', { name })}
                  />
                }
              />
            )
          })}
        </SettingRows>
      )}

      <div className="sis-side-title sis-bookings-sub">{t('sis.bookings.methods')}</div>
      <p className="sis-note">{t('sis.bookings.methodsHint')}</p>
      <SettingRows>
        {view.paymentMethods.map((m) => {
          const typed = bookingSisMethodText(view, edits, m.paymentMethodId)
          const goesAs = typed.trim() || defaultSisPaymentName(m.name)
          return (
            <SettingRow
              key={m.paymentMethodId}
              label={m.isActive ? m.name : t('sis.bookings.inactiveMethod', { name: m.name })}
              hint={t('sis.bookings.methodGoesAs', { name: ltr(goesAs) })}
              control={
                <TextInput
                  value={typed}
                  onChange={(event) => {
                    const value = event.currentTarget.value
                    setEdits((current) => ({ ...current, methods: { ...current.methods, [m.paymentMethodId]: value } }))
                  }}
                  placeholder={defaultSisPaymentName(m.name)}
                  maxLength={100}
                  w={{ base: '100%', xs: 300 }}
                  aria-label={t('sis.bookings.sisNameOf', { name: m.name })}
                  autoComplete="off"
                />
              }
            />
          )
        })}
      </SettingRows>

      {problems.unmatched.length > 0 && (
        <div className="alert alert--warning gw-check">
          {t('sis.bookings.unmatchedWarn', { count: problems.unmatched.length })}
          <ul className="sis-problems">
            {problems.unmatched.map((b) => (
              <li key={b.branchId}>
                <bdi>{b.name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      )}
      {problems.roomsWithoutBranch.length > 0 && (
        <div className="alert alert--warning gw-check">
          {t('sis.bookings.roomsWithoutBranch', { count: problems.roomsWithoutBranch.length })}
          <ul className="sis-problems">
            {problems.roomsWithoutBranch.map((name) => (
              <li key={name}>
                <bdi>{name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="sis-problems sis-bookings-notes">
        <li>{t('sis.bookings.noteWhish')}</li>
        <li>{t('sis.bookings.noteNotYet')}</li>
        <li>{t('sis.bookings.noteRefunds')}</li>
        {view.notes
          .filter((n) => !n.startsWith('SIS has no "Whish" payment method'))
          .map((n) => (
            <li key={n} dir="auto">
              {sisSay(n, t)}
            </li>
          ))}
      </ul>

      {view.fromDate && (
        <p className="sis-note">
          {t('sis.bookings.counts', {
            posted: c.posted,
            waiting: c.waiting,
            notReady: c.notReady,
            refused: c.refused,
            notAvailable: c.notAvailable,
          })}
          {c.attention > 0 && <> {t('sis.bookings.countsAttention', { count: c.attention })}</>}
        </p>
      )}

      {error && (
        <div className="alert alert--error gw-check" role="alert" dir="auto">
          {error}
        </div>
      )}
      <div className="gw-buttons">
        <Button onClick={() => (turningOn ? setConfirmOn(true) : void save())} loading={busy} disabled={!changed || busy}>
          {t('sis.bookings.save')}
        </Button>
        {changed && (
          <Button variant="default" onClick={() => setEdits(NO_EDITS)} disabled={busy}>
            {t('sis.bookings.undo')}
          </Button>
        )}
      </div>

      <Modal opened={confirmOn} onClose={() => setConfirmOn(false)} title={t('sis.bookings.confirmTitle')} centered>
        <p>{view.fromDate ? t('sis.bookings.confirmBodyAgain', { day: ltr(view.fromDate) }) : t('sis.bookings.confirmBody')}</p>
        {!view.linkOn && <p className="alert alert--warning">{t('sis.bookings.confirmLinkOff')}</p>}
        <div className="pay-refund-actions">
          <Button variant="default" onClick={() => setConfirmOn(false)} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            {t('sis.bookings.confirm')}
          </Button>
        </div>
      </Modal>
    </SettingsCard>
  )
}
