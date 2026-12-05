import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Loader, PasswordInput, SegmentedControl, Switch, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { getErrorMessage } from '../../api/errorMessage'
import { Modal } from '../../components/dialogs'
import { sisLinkService } from '../../services/sisService'
import type { SisDateRule, SisLinkView, SisPaymentType, SisTestResult } from '../../types/sis'
import { stamp } from '../bookings/bookingShared'
import { sisLinkProblem, sisTestResetKey, sisTestTone } from '../payroll/sisPostingRules'
import { sisSay } from '../payroll/sisServerWords'
import { SettingRow, SettingRows, SettingsCard } from './SettingsCard'
import { SisBookingsCard } from './SisBookingsCard'
import { SisBranchesCard } from './SisBranchesCard'
import { SisLastSendsCard, SisNotPostedCard } from './SisSendsCards'
import '../bookings/payments.css'

/** The form of the link's settings, as typed (strings: kept raw until saved). */
interface LinkForm {
  enabled: boolean
  baseUrl: string
  companyRef: string
  categoryName: string
  paymentType: SisPaymentType
  dateRule: SisDateRule
  databaseKey: string
}

function formOf(view: SisLinkView): LinkForm {
  return {
    enabled: view.enabled,
    baseUrl: view.baseUrl ?? '',
    companyRef: view.companyRef ?? '',
    categoryName: view.categoryName,
    paymentType: view.paymentType,
    dateRule: view.dateRule,
    databaseKey: view.databaseKey ?? '',
  }
}

/**
 * SETTINGS > SIS LINK (permission SIS_LINK_ADMIN; API scripts 127 and 133) - each approved payroll run posted to the SIS
 * expenses.
 *
 * The cards: "Not posted to SIS" (script 133: the approved runs and bookings not posted, each linking to its page), the
 * link itself (on/off, where SIS is, the company, the category, how it is paid, which day it is dated), the SIS user
 * (typed once, stored encrypted, never shown again), the branches (script 133: each HRMS branch beside the SIS branch it
 * is matched with, "Employees with no branch go to", "Bring the branches from SIS"), the bookings (script 133, part E:
 * "Send bookings to SIS", "Bookings belong to", each room's branch, the SIS names of the payment methods), "Test
 * connection" (signs in, reads
 * SIS's lists, has SIS check a 1.00 USD sample; nothing is saved in SIS) and "Last sends" (script 133: every send to SIS,
 * checks included). Nothing here changes anything in SIS but the HRMS branches "Bring" creates in HRMS.
 */
export function SisLinkSection({ refreshKey }: { refreshKey: number }) {
  const [view, setView] = useState<SisLinkView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changes, setChanges] = useState(0)
  const reload = useCallback(() => setChanges((n) => n + 1), [])
  /** A connection test sends a sample check to SIS: the send list reads again after one. */
  const [tests, setTests] = useState(0)
  const tested = useCallback(() => setTests((n) => n + 1), [])

  useEffect(() => {
    let stale = false
    sisLinkService
      .get()
      .then((answer) => {
        if (stale) return
        setView(answer)
        setError(null)
      })
      .catch((err) => {
        if (!stale) setError(getErrorMessage(err))
      })
    return () => {
      stale = true
    }
  }, [changes, refreshKey])

  if (error && !view) {
    return (
      <div className="alert alert--error" role="alert" dir="auto">
        {error}
      </div>
    )
  }
  if (!view) {
    return (
      <div className="page-loading">
        <Loader size={32} />
      </div>
    )
  }

  return (
    <div className="set-stack">
      {error && (
        <div className="alert alert--error" role="alert" dir="auto">
          {error}
        </div>
      )}
      {/* script 133: what is not posted to SIS, first - each item links to its page */}
      <SisNotPostedCard refreshKey={changes + refreshKey} />
      {/* each form re-mounts with what the server holds once its own part changed there (not when another card saves) */}
      <LinkCard key={`link-${view.modifiedAtUtc ?? ''}`} view={view} onSaved={reload} />
      <UserCard view={view} onChanged={reload} />
      {/* script 133: re-mounted when the SIS user changes (SIS's branches as the new user sees them) */}
      <SisBranchesCard key={`branches-${view.credentialsAtUtc ?? ''}-${view.modifiedAtUtc ?? ''}`} onChanged={reload} />
      {/* script 133, part E: bookings to SIS - read again when the branches above are saved (its own changes are kept) */}
      <SisBookingsCard refreshKey={changes + refreshKey} onChanged={reload} />
      {/* a saved change of the link or the SIS user makes the last test's result stale: it starts again empty */}
      <TestCard key={`test-${sisTestResetKey(view)}`} onTested={tested} />
      <SisLastSendsCard refreshKey={changes + refreshKey + tests} />
    </div>
  )
}

/** The link itself: everything but the SIS user. */
function LinkCard({ view, onSaved }: { view: SisLinkView; onSaved: () => void }) {
  const { t } = useTranslation()
  const [form, setForm] = useState<LinkForm>(() => formOf(view))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmOn, setConfirmOn] = useState(false)

  /* The value is read NOW: by the time React runs an updater, the event no longer points at its input (trap 23). */
  const text = (field: 'baseUrl' | 'companyRef' | 'categoryName' | 'databaseKey') => (event: { currentTarget: { value: string } }) => {
    const value = event.currentTarget.value
    setForm((current) => ({ ...current, [field]: value }))
  }

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const answer = await sisLinkService.save({
        enabled: form.enabled,
        baseUrl: form.baseUrl.trim() || null,
        companyRef: form.companyRef.trim() || null,
        categoryName: form.categoryName.trim(),
        paymentType: form.paymentType,
        dateRule: form.dateRule,
        // script 133: ignored by the server ("Employees with no branch go to" is saved on the Branches card); sent as held
        defaultSisBranchId: view.defaultSisBranchId,
        defaultSisBranchName: view.defaultSisBranchName,
        databaseKey: form.databaseKey.trim() || null,
      })
      notifications.show({ message: answer.message, color: 'green' })
      onSaved()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
      setConfirmOn(false)
    }
  }

  // Turning the link on is asked for twice: from then on every approved run reaches SIS.
  const turningOn = form.enabled && !view.enabled
  const problemSentence = sisLinkProblem(view)
  const problem = problemSentence == null ? null : 'text' in problemSentence ? problemSentence.text : t(problemSentence.key)

  return (
    <SettingsCard
      title={t('sis.link.title')}
      description={t('sis.link.description')}
      headExtra={
        <span className={`pay-tag ${view.enabled ? 'pay-tag--good' : 'pay-tag--plain'}`}>
          {view.enabled ? t('sis.link.on') : t('sis.link.off')}
        </span>
      }
    >
      {/* A password SIS refused is said in the page's own words (5 wrong passwords in a row lock the SIS account);
          anything else that stops the link comes as the server wrote it. */}
      {view.signInRefusedAtUtc ? (
        <div className="alert alert--warning gw-check" role="alert">
          {t('sis.link.signInRefused', { when: stamp(view.signInRefusedAtUtc) })}
        </div>
      ) : (
        problem && (
          <div className="alert alert--warning gw-check" dir="auto">
            {problem}
          </div>
        )
      )}
      <SettingRows>
        <SettingRow
          label={t('sis.link.enabled')}
          hint={t('sis.link.enabledHint')}
          control={
            <Switch
              checked={form.enabled}
              onChange={(event) => {
                const checked = event.currentTarget.checked
                setForm((current) => ({ ...current, enabled: checked }))
              }}
              aria-label={t('sis.link.enabled')}
            />
          }
        />
        <SettingRow
          label={t('sis.link.address')}
          hint={
            view.sameServer
              ? `${t('sis.link.addressHint', { url: view.defaultUrl })} ${t('sis.link.sameServerHint')}`
              : t('sis.link.addressHint', { url: view.defaultUrl })
          }
          htmlFor="sis-address"
          control={
            <TextInput id="sis-address" value={form.baseUrl} onChange={text('baseUrl')} placeholder={view.defaultUrl} autoComplete="off" w={300} />
          }
        />
        <SettingRow
          label={t('sis.link.database')}
          hint={t('sis.link.databaseHint')}
          htmlFor="sis-database"
          control={
            <TextInput id="sis-database" value={form.databaseKey} onChange={text('databaseKey')} autoComplete="off" w={300} dir="ltr" />
          }
        />
        <SettingRow
          label={t('sis.link.company')}
          hint={t('sis.link.companyHint')}
          htmlFor="sis-company"
          control={<TextInput id="sis-company" value={form.companyRef} onChange={text('companyRef')} placeholder="MOKA" autoComplete="off" w={300} />}
        />
        <SettingRow
          label={t('sis.link.category')}
          hint={t('sis.link.categoryHint')}
          htmlFor="sis-category"
          control={<TextInput id="sis-category" value={form.categoryName} onChange={text('categoryName')} placeholder="Salaries" w={300} />}
        />
        <SettingRow
          label={t('sis.link.payment')}
          hint={t('sis.link.paymentHint')}
          control={
            <SegmentedControl
              value={form.paymentType}
              onChange={(value) => setForm((current) => ({ ...current, paymentType: value as SisPaymentType }))}
              data={[
                { value: 'Bank', label: t('sis.link.bank') },
                { value: 'Cash', label: t('sis.link.cash') },
              ]}
            />
          }
        />
        <SettingRow
          label={t('sis.link.date')}
          hint={form.dateRule === 'PeriodEnd' ? t('sis.link.datePeriodEndHint') : t('sis.link.dateSendDayHint')}
          control={
            <SegmentedControl
              value={form.dateRule}
              onChange={(value) => setForm((current) => ({ ...current, dateRule: value as SisDateRule }))}
              data={[
                { value: 'PeriodEnd', label: t('sis.link.datePeriodEnd') },
                { value: 'SendDay', label: t('sis.link.dateSendDay') },
              ]}
            />
          }
        />
      </SettingRows>

      {error && (
        <div className="alert alert--error gw-check" role="alert" dir="auto">
          {error}
        </div>
      )}
      <div className="gw-buttons">
        <Button onClick={() => (turningOn ? setConfirmOn(true) : void save())} loading={busy}>
          {t('common.save')}
        </Button>
        {view.modifiedBy && (
          <span className="hint">{t('sis.link.savedBy', { by: view.modifiedBy, when: stamp(view.modifiedAtUtc) })}</span>
        )}
      </div>

      <Modal opened={confirmOn} onClose={() => setConfirmOn(false)} title={t('sis.link.confirmTitle')} centered>
        <p>{t('sis.link.confirmBody', { url: form.baseUrl.trim() || view.defaultUrl })}</p>
        <div className="pay-refund-actions">
          <Button variant="default" onClick={() => setConfirmOn(false)} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            {t('sis.link.confirm')}
          </Button>
        </div>
      </Modal>
    </SettingsCard>
  )
}

/** The SIS user: typed once, stored encrypted, never shown again. */
function UserCard({ view, onChanged }: { view: SisLinkView; onChanged: () => void }) {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  async function save() {
    setBusy('save')
    setError(null)
    try {
      const answer = await sisLinkService.saveCredentials(email.trim(), password)
      notifications.show({ message: answer.message, color: 'green' })
      setEmail('')
      setPassword('')
      onChanged()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    setBusy('remove')
    setError(null)
    try {
      const answer = await sisLinkService.deleteCredentials()
      notifications.show({ message: answer.message, color: 'green' })
      onChanged()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(null)
      setRemoving(false)
    }
  }

  return (
    <SettingsCard title={t('sis.user.title')} description={t('sis.user.description')}>
      <div className="hint">
        {view.credentialsUnreadable
          ? t('sis.user.unreadable')
          : view.credentialsSaved
            ? t('sis.user.savedBy', { by: view.credentialsBy ?? t('payments.someone'), when: stamp(view.credentialsAtUtc) })
            : t('sis.user.none')}
      </div>
      <div className="gw-fields">
        <TextInput
          id="sis-email"
          label={t('sis.user.email')}
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
          placeholder={view.credentialsSaved ? t('sis.user.keep') : 'hrms@mokanco.com.lb'}
          autoComplete="off"
        />
        <PasswordInput
          id="sis-password"
          label={t('sis.user.password')}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
          placeholder={view.credentialsSaved ? t('sis.user.keep') : undefined}
          autoComplete="new-password"
        />
      </div>
      {error && (
        <div className="alert alert--error" role="alert" dir="auto">
          {error}
        </div>
      )}
      <div className="gw-buttons">
        <Button onClick={() => void save()} loading={busy === 'save'} disabled={!email.trim() || !password || busy != null}>
          {view.credentialsSaved ? t('sis.user.replace') : t('sis.user.save')}
        </Button>
        {view.credentialsSaved && (
          <Button variant="subtle" color="red" onClick={() => setRemoving(true)} disabled={busy != null}>
            {t('sis.user.remove')}
          </Button>
        )}
      </div>

      <Modal opened={removing} onClose={() => setRemoving(false)} title={t('sis.user.removeTitle')} centered>
        <p>{t('sis.user.removeBody')}</p>
        <div className="pay-refund-actions">
          <Button variant="default" onClick={() => setRemoving(false)} disabled={busy != null}>
            {t('common.cancel')}
          </Button>
          <Button color="red" onClick={() => void remove()} loading={busy === 'remove'}>
            {t('sis.user.remove')}
          </Button>
        </div>
      </Modal>
    </SettingsCard>
  )
}

/** Sign in, read SIS's lists, have SIS check a sample: what works and what does not, step by step. */
function TestCard({ onTested }: { onTested: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SisTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    setBusy(true)
    setError(null)
    try {
      const answer = await sisLinkService.test()
      setResult(answer)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
      onTested()
    }
  }

  return (
    <SettingsCard title={t('sis.test.title')} description={t('sis.test.description')}>
      <div className="gw-buttons">
        <Button variant="default" onClick={() => void run()} loading={busy}>
          {t('sis.test.run')}
        </Button>
      </div>
      {error && (
        <div className="alert alert--error gw-check" role="alert" dir="auto">
          {error}
        </div>
      )}
      {result && (
        <>
          <div className={`alert gw-check ${result.ok ? 'alert--success' : 'alert--error'}`} role="status">
            {result.ok ? t('sis.test.ok') : t('sis.test.failed')}
            <span className="pay-sub"> · {t('gateways.keys.took', { ms: result.milliseconds })}</span>
          </div>
          <ul className="sis-steps">
            {result.steps.map((step, index) => (
              <li key={`${step.step}-${index}`}>
                <span className={`pay-tag pay-tag--${sisTestTone(step.outcome)}`}>{t(`sis.test.outcome.${step.outcome}`)}</span>{' '}
                {/* the server's sentence (in the page's words when known): its own direction, so its punctuation stays in
                    place on an Arabic page */}
                <span dir="auto">{sisSay(step.message, t)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </SettingsCard>
  )
}
