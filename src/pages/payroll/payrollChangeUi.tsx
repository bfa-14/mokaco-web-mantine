/* src/pages/payroll/payrollChangeUi.tsx — script 128: the dialogs and the list of the changes made by hand. */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Radio, Select, Stack, Textarea, TextInput } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import type { TFunction } from 'i18next'
import { getErrorMessage } from '../../api/errorMessage'
import { Modal } from '../../components/dialogs'
import { parseDecimal } from '../../components/numeric'
import { payrollRunsService, payslipsService } from '../../services/payrollService'
import type {
  EditLogRow, LineEditRow, LineKeyRow, PayBasis, PayrollChangeResult, PayrollComponentType, PayrollRunChanges, PayrollRunPerson,
  PayrollRunType, PayslipLine,
} from '../../types/payroll'
import { dateTime } from '../workflow/workflowFormat'
import {
  addLineTypeGroups, amountAbove, basisKey, defaultInStatutoryBase, editEffect, effectKey, effectLimit, firstChange, keepsZeroLine,
  laterThan, movesStatutoryBase, notReadyAfterChange, notReadyCounts, payslipHref, readEdit, runBasisMark, seenAmount, STATUTORY_CODES,
} from './payrollEdits'
import { payrollServerText } from './payrollServerWords'

export const money = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const REASON_MAX = 400

/** Phone width: the dialogs fill the screen, the lists are stacked cards (no horizontal scroll). */
export function useIsPhone(): boolean {
  return useMediaQuery('(max-width: 600px)', false, { getInitialValueInEffect: false })
}

/**
 * A refusal of the payroll server in the page's language (script 130): the sentences of the pay basis and line edit flows
 * are recognised (payrollServerWords); anything else is the server's text as it came (show it with dir="auto").
 */
export function payrollError(e: unknown, t: TFunction): string {
  const message = getErrorMessage(e)
  return payrollServerText(message, t) ?? message
}

/** A server sentence (a refusal, the generator's reason) in the page's language, or as it came. */
export function payrollText(text: string | null | undefined, t: TFunction): string {
  return payrollServerText(text, t) ?? text ?? ''
}

/**
 * What every change answers: saved and regenerated (green), or saved and NOT regenerated - with the generator's own
 * sentence (in the page's language when it is one of the payroll sentences), or because the reader may not prepare
 * payroll (yellow, it stays).
 */
export function showChangeResult(result: PayrollChangeResult, t: TFunction) {
  if (result.regenerated) notifications.show({ message: t('payroll.edit.saved'), color: 'green', autoClose: 3500 })
  // script 130: a basis set before the first Generate - nothing to regenerate, nothing out of date
  else if (result.notGeneratedYet) notifications.show({ message: t('payroll.edit.savedNotGenerated'), color: 'blue', autoClose: 5000 })
  else
    notifications.show({
      message: t('payroll.edit.savedNotRegenerated', { error: payrollText(result.regenerateError, t) }),
      color: 'yellow',
      autoClose: false,
    })
}

/** The words of an edit's effect, with the amount above its record for the owner's no-limit cases; in the past tense
 *  once the run is approved (done). */
export function effectText(t: TFunction, effect: string, newAmount: number, sourceLimit: number | null | undefined, currency: string, done = false) {
  return t(effectKey(effect, done), {
    amount: money(amountAbove(newAmount, sourceLimit)),
    limit: money(sourceLimit ?? 0),
    currency,
  })
}

/**
 * A name, a date or a reason put into a translated sentence, kept in its own direction (Unicode first-strong isolate):
 * a Latin name next to an Arabic date, or an English reason in an Arabic sentence, no longer garbles the line.
 */
export function iso(text: string | null | undefined): string {
  return `\u2068${text ?? '—'}\u2069`
}

/** The red note of the edit dialogs on the reader's own pay (the Owner and the Admin may change it: O1). */
function OwnPayNote({ show }: { show?: boolean }) {
  const { t } = useTranslation()
  return show ? <div className="pr-red-note">{t('payroll.edit.ownPayNote')}</div> : null
}

/* ── the pay basis of a run, or of one person in it ──────────────────────────────────────────────── */

export function BasisModal(props: {
  opened: boolean
  onClose: () => void
  runId: number
  /** null = the run's own basis */
  person: { employeeId: number; name: string; own: PayBasis | null } | null
  runBasis: PayBasis
  onDone: (result: PayrollChangeResult) => void
  /** The person is the reader (the Owner or the Admin on their own pay): the change is marked red for the Owner. */
  ownPay?: boolean
}) {
  const { t } = useTranslation()
  const phone = useIsPhone()
  const { person, runBasis } = props
  const start = person ? (person.own ?? 'run') : runBasis
  const [choice, setChoice] = useState<string>(start)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const effective = choice === 'run' ? runBasis : (choice as PayBasis)
  const unchanged = choice === start
  /* script 130: who would hold the run back once this is saved - somebody set to attendance whose month is not ready
     makes every later Generate of the run refuse, so the dialog names them and their counts BEFORE saving */
  const [people, setPeople] = useState<PayrollRunPerson[] | null>(null)
  useEffect(() => {
    let cancelled = false
    payrollRunsService.people(props.runId)
      .then((answer) => { if (!cancelled) setPeople(answer.available ? answer.people : null) })
      .catch(() => { if (!cancelled) setPeople(null) })
    return () => { cancelled = true }
  }, [props.runId])
  const holdBack = unchanged ? [] : notReadyAfterChange(people, { employeeId: person?.employeeId ?? null, basisAfter: effective })

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = person
        ? await payrollRunsService.setEmployeeBasis(props.runId, person.employeeId, choice === 'run' ? null : (choice as PayBasis), reason.trim())
        : await payrollRunsService.setBasis(props.runId, choice as PayBasis, reason.trim())
      props.onDone(result)
      props.onClose()
    } catch (e) {
      setError(payrollError(e, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal opened={props.opened} onClose={props.onClose} fullScreen={phone} centered size={520}
      title={person ? `${t('payroll.basis.title')} · ${person.name}` : t('payroll.basis.runTitle')}>
      <Stack gap="sm">
        <Radio.Group value={choice} onChange={setChoice}>
          <Stack gap={6}>
            {person && <Radio value="run" disabled={busy} label={t('payroll.basis.useRun', { basis: t(`payroll.basis.${runBasis}`) })} />}
            <Radio value="Attendance" disabled={busy} label={t('payroll.basis.Attendance')} />
            <Radio value="Full" disabled={busy} label={t('payroll.basis.Full')} />
          </Stack>
        </Radio.Group>
        <div className="pr-muted">{t(effective === 'Full' ? 'payroll.basis.fullHint' : 'payroll.basis.attendanceHint')}</div>
        {holdBack.length > 0 && <NotReadyNote people={holdBack} person={person != null} />}
        <OwnPayNote show={props.ownPay && person != null} />
        <Textarea label={t('payroll.basis.reason')} value={reason} minRows={2} autosize maxLength={REASON_MAX} disabled={busy}
          onChange={(e) => { const v = e.currentTarget.value; setReason(v) }} />
        {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
        <div className="pr-actions pr-actions-wrap">
          <Button className="pr-touch" disabled={busy || unchanged || reason.trim() === ''} onClick={() => void save()}>
            {busy ? t('payroll.edit.saving') : t('payroll.edit.save')}
          </Button>
          <Button className="pr-touch" variant="subtle" disabled={busy} onClick={props.onClose}>{t('payroll.approve.back')}</Button>
        </div>
      </Stack>
    </Modal>
  )
}

/** What holds one person's month back, as the create panel words its counts ("Undecided anomalies: 2, ..."). */
export function readinessCountsText(p: PayrollRunPerson, t: TFunction): string {
  return notReadyCounts(p).map((c) => `${t(c.key === 'unrostered' ? 'payroll.runs.ready.unrostered' : `payroll.runs.ready.${c.key}`)}: ${c.count}`)
    .join(t('payroll.server.listJoin'))
}

/**
 * Script 130, before a change to attendance is saved: the people whose month is not ready and who would then be paid by
 * attendance - every Generate of the run is refused until their counts are cleared (Attendance pages), or they stay on
 * full salary. One person: their counts; the run: up to six names with theirs, then how many more.
 */
function NotReadyNote({ people, person }: { people: PayrollRunPerson[]; person: boolean }) {
  const { t } = useTranslation()
  const shown = people.slice(0, 6)
  return (
    <div className="pr-red-note">
      <b>{person ? t('payroll.basis.notReadyPerson', { name: iso(people[0].employeeName) }) : t('payroll.basis.notReadyRun', { count: people.length })}</b>
      {person ? (
        <div>{readinessCountsText(people[0], t)}</div>
      ) : (
        <ul className="pr-approve-warnings">
          {shown.map((p) => <li key={p.employeeId}><bdi>{p.employeeName}</bdi>: {readinessCountsText(p, t)}</li>)}
          {people.length > shown.length && <li>{t('payroll.run.staleMore', { count: people.length - shown.length })}</li>}
        </ul>
      )}
      <div>{t('payroll.basis.notReadyWhy')}</div>
    </div>
  )
}

/* ── one line: edit, set to 0, keep, back to the computed value ──────────────────────────────────── */

export interface LineEditTarget {
  /** The line as the page shows it now (null for a line removed by an edit, or an added line not generated yet). */
  line: PayslipLine | null
  key: LineKeyRow | null
  edit: LineEditRow | null
}

export function LineEditModal(props: {
  opened: boolean
  onClose: () => void
  runId: number
  employeeId: number
  target: LineEditTarget
  onDone: (result: PayrollChangeResult) => void
  /** The payslip pays the reader (the Owner or the Admin): the change is marked red for the Owner. */
  ownPay?: boolean
  /** NSSF or income tax on this payslip was set by hand (still in force). */
  statutoryEdited?: boolean
}) {
  const { t } = useTranslation()
  const phone = useIsPhone()
  const { line, key, edit } = props.target
  const isAdded = edit?.isAdded ?? line?.sourceType === 'Manual'
  const sourceType = line?.sourceType ?? edit?.sourceType ?? 'Manual'
  const currency = line?.currencyCode ?? edit?.currencyCode ?? 'USD'
  const code = key?.componentCode ?? edit?.componentCode ?? null
  const computed = edit ? (edit.computedAmount ?? edit.computedAtEdit) : line?.amount ?? null
  const sourceLimit = effectLimit(sourceType, key?.sourceLimit ?? edit?.sourceLimit ?? null, edit ? (edit.computedAtEdit ?? edit.computedAmount) : line?.amount)
  /* the figure the editor sees: a save names it, so a line regenerated meanwhile - or edited by somebody else and
     waiting for the regenerate - is refused, never overwritten */
  const seen = seenAmount(line, edit)
  const [raw, setRaw] = useState(String(seen))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const parsed = parseDecimal(raw.trim())
  const amountOk = parsed != null && parsed >= 0
  const effect = amountOk
    ? editEffect({ sourceType, componentCode: code, computed: edit ? (edit.computedAtEdit ?? edit.computedAmount) : line?.amount, newAmount: parsed, isAdded, sourceLimit })
    : null
  const above = amountOk && (effect === 'TipAbove' || effect === 'ExpenseAbove' || effect === 'AdvanceAbove')
  const reasonOk = reason.trim() !== ''

  const save = async (amount: number) => {
    setBusy(true)
    setError(null)
    try {
      const result = await payslipsService.editLine(props.runId, props.employeeId, isAdded
        ? { lineEditId: edit?.lineEditId ?? line?.sourceId ?? null, componentTypeId: key?.componentTypeId ?? edit?.componentTypeId ?? 0, seenAmount: seen, amount, reason: reason.trim() }
        : {
          sourceType, sourceId: line?.sourceId ?? edit?.sourceId ?? null, componentTypeId: key?.componentTypeId ?? edit?.componentTypeId ?? 0,
          currencyCode: currency, seenAmount: seen, amount, reason: reason.trim(),
        })
      props.onDone(result)
      props.onClose()
    } catch (e) {
      setError(payrollError(e, t))
    } finally {
      setBusy(false)
    }
  }

  const revert = async () => {
    if (!edit) return
    setBusy(true)
    setError(null)
    try {
      props.onDone(await payslipsService.revertEdit(edit.lineEditId, reason.trim()))
      props.onClose()
    } catch (e) {
      setError(payrollError(e, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal opened={props.opened} onClose={props.onClose} fullScreen={phone} centered size={540}
      title={`${t('payroll.edit.title')} · ${line?.componentName ?? edit?.componentName ?? ''}`}>
      <Stack gap="sm">
        {!isAdded && (
          <div>{t('payroll.edit.computed')}: <b>{money(computed)} {currency}</b>
            {edit && <> · {t('payroll.edit.edited')}: <b>{money(edit.newAmount)} {currency}</b></>}
          </div>
        )}
        {edit?.state === 'Changed' && (
          <div className="pr-red-note">{t('payroll.edit.changed', { from: money(edit.computedAtEdit), to: money(edit.computedAmount) })}</div>
        )}
        {edit?.state === 'Waiting' && <div className="pr-muted">{t('payroll.edit.waiting')}</div>}
        <OwnPayNote show={props.ownPay} />
        <TextInput label={`${t('payroll.edit.newAmount')} (${currency})`} value={raw} inputMode="decimal" disabled={busy}
          error={raw.trim() !== '' && !amountOk ? t('payroll.edit.amountInvalid') : undefined}
          onChange={(e) => { const v = e.currentTarget.value; setRaw(v) }} />
        {/* a line in the NSSF and tax base moves their computed figure: a statutory figure set by hand must then be kept again */}
        {props.statutoryEdited && movesStatutoryBase(sourceType, code, edit?.inStatutoryBase) && (
          <div className="pr-muted">{t('payroll.edit.statutoryMoves')}</div>
        )}
        {effect && (
          <div className={above ? 'pr-red-note' : 'pr-muted'}>
            {effectText(t, effect, parsed ?? 0, sourceLimit, currency)}
            {parsed === 0 && !isAdded && !keepsZeroLine(sourceType) && <> {t('payroll.edit.zeroRemoves')}</>}
            {parsed === 0 && !isAdded && keepsZeroLine(sourceType) && <> {t('payroll.edit.zeroKeeps')}</>}
          </div>
        )}
        <Textarea label={t('payroll.edit.reason')} value={reason} minRows={2} autosize maxLength={REASON_MAX} disabled={busy}
          onChange={(e) => { const v = e.currentTarget.value; setReason(v) }} />
        {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
        <div className="pr-actions pr-actions-wrap">
          <Button className="pr-touch" disabled={busy || !amountOk || !reasonOk} onClick={() => parsed != null && void save(parsed)}>
            {busy ? t('payroll.edit.saving') : t('payroll.edit.save')}
          </Button>
          {edit?.state === 'Changed' && (
            <Button className="pr-touch" color="red" variant="light" disabled={busy || !reasonOk} onClick={() => void save(edit.newAmount)}>
              {t('payroll.edit.keep', { amount: money(edit.newAmount) })}
            </Button>
          )}
          {seen > 0 && (
            <Button className="pr-touch" variant="default" disabled={busy || !reasonOk} onClick={() => void save(0)}>
              {t(isAdded || !keepsZeroLine(sourceType) ? 'payroll.edit.remove' : 'payroll.edit.setZero')}
            </Button>
          )}
          {edit && !isAdded && (
            <Button className="pr-touch" variant="default" disabled={busy || !reasonOk} onClick={() => void revert()}>
              {t('payroll.edit.revert')}
            </Button>
          )}
          <Button className="pr-touch" variant="subtle" disabled={busy} onClick={props.onClose}>{t('payroll.approve.back')}</Button>
        </div>
      </Stack>
    </Modal>
  )
}

/* ── a line added by hand ────────────────────────────────────────────────────────────────────────── */

export function AddLineModal(props: {
  opened: boolean
  onClose: () => void
  runId: number
  employeeId: number
  runType: PayrollRunType
  componentTypes: PayrollComponentType[]
  /** The system codes already on the payslip (NSSF and tax are added only where none is). */
  codesOnPayslip: (string | null)[]
  onDone: (result: PayrollChangeResult) => void
  /** The payslip pays the reader (the Owner or the Admin): the line is marked red for the Owner. */
  ownPay?: boolean
  /** NSSF or income tax on this payslip was set by hand (still in force). */
  statutoryEdited?: boolean
}) {
  const { t } = useTranslation()
  const phone = useIsPhone()
  /* script 130: the statutory and system types first, the company's own next, and last - marked - the company's own types
     that look like a system line ("Basic" beside "Basic Salary"): a line of one would sit beside the computed line */
  const groups = addLineTypeGroups(props.componentTypes, props.codesOnPayslip, props.runType)
  const types = [...groups.statutory, ...groups.system, ...groups.other, ...groups.legacy.map((x) => x.type)]
  const label = (x: PayrollComponentType) => `${x.name} (${t(`payroll.edit.category.${x.category}`, { defaultValue: x.category })})`
  const option = (x: PayrollComponentType) => ({ value: String(x.componentTypeId), label: label(x) })
  const typeData = [
    { group: t('payroll.edit.typeGroup.statutory'), items: groups.statutory.map(option) },
    { group: t('payroll.edit.typeGroup.system'), items: groups.system.map(option) },
    { group: t('payroll.edit.typeGroup.other'), items: groups.other.map(option) },
    {
      group: t('payroll.edit.typeGroup.legacy'),
      items: groups.legacy.map((x) => ({ value: String(x.type.componentTypeId), label: t('payroll.edit.legacyLike', { type: label(x.type), like: x.like.name }) })),
    },
  ].filter((g) => g.items.length > 0)
  const [typeId, setTypeId] = useState<string | null>(null)
  const [raw, setRaw] = useState('')
  const [currency, setCurrency] = useState<'USD' | 'LBP'>('USD')
  const [inBase, setInBase] = useState<boolean | null>(null)
  const [lineLabel, setLabel] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ct = types.find((x) => String(x.componentTypeId) === typeId) ?? null
  const statutory = ct?.systemCode != null && STATUTORY_CODES.includes(ct.systemCode)
  const counts = inBase ?? (ct ? defaultInStatutoryBase(ct) : false)
  const parsed = parseDecimal(raw.trim())
  const ok = ct != null && parsed != null && parsed > 0 && reason.trim() !== ''

  const save = async () => {
    if (!ct || parsed == null) return
    setBusy(true)
    setError(null)
    try {
      const result = await payslipsService.addLine(props.runId, props.employeeId, {
        componentTypeId: ct.componentTypeId,
        amount: parsed,
        currencyCode: currency,
        inStatutoryBase: props.runType === 'Supplemental' || statutory ? null : counts,
        label: lineLabel.trim() || null,
        reason: reason.trim(),
      })
      props.onDone(result)
      props.onClose()
    } catch (e) {
      setError(payrollError(e, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal opened={props.opened} onClose={props.onClose} fullScreen={phone} centered size={540} title={t('payroll.edit.addTitle')}>
      <Stack gap="sm">
        <OwnPayNote show={props.ownPay} />
        <Select label={t('payroll.edit.type')} searchable value={typeId} disabled={busy}
          data={typeData}
          onChange={(v) => { setTypeId(v); setInBase(null) }} />
        <div className="pr-form-row">
          <TextInput label={t('payroll.edit.amount')} value={raw} inputMode="decimal" disabled={busy}
            error={raw.trim() !== '' && (parsed == null || parsed <= 0) ? t('payroll.edit.amountPositive') : undefined}
            onChange={(e) => { const v = e.currentTarget.value; setRaw(v) }} />
          {!statutory && (
            <Select label={t('payroll.edit.currency')} data={['USD', 'LBP']} value={currency} allowDeselect={false} disabled={busy} w={110}
              onChange={(v) => setCurrency(v === 'LBP' ? 'LBP' : 'USD')} />
          )}
        </div>
        {statutory && <div className="pr-muted">{t('payroll.edit.statutoryAdd')}</div>}
        {ct && !statutory && props.runType !== 'Supplemental' && (
          <Checkbox label={t('payroll.edit.inBase')} checked={counts} disabled={busy}
            onChange={(e) => { const v = e.currentTarget.checked; setInBase(v) }} />
        )}
        {ct && !statutory && props.runType !== 'Supplemental' && counts && props.statutoryEdited && (
          <div className="pr-muted">{t('payroll.edit.statutoryMoves')}</div>
        )}
        {!statutory && (
          <TextInput label={t('payroll.edit.label')} value={lineLabel} maxLength={200} disabled={busy}
            onChange={(e) => { const v = e.currentTarget.value; setLabel(v) }} />
        )}
        <Textarea label={t('payroll.edit.reason')} value={reason} minRows={2} autosize maxLength={REASON_MAX} disabled={busy}
          onChange={(e) => { const v = e.currentTarget.value; setReason(v) }} />
        {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
        <div className="pr-actions pr-actions-wrap">
          <Button className="pr-touch" disabled={busy || !ok} onClick={() => void save()}>
            {busy ? t('payroll.edit.saving') : t('payroll.edit.addSave')}
          </Button>
          <Button className="pr-touch" variant="subtle" disabled={busy} onClick={props.onClose}>{t('payroll.approve.back')}</Button>
        </div>
      </Stack>
    </Modal>
  )
}

/* ── a line removed by an edit, put back ─────────────────────────────────────────────────────────── */

export function PutBackModal(props: { opened: boolean; onClose: () => void; edit: LineEditRow | null; onDone: (result: PayrollChangeResult) => void }) {
  const { t } = useTranslation()
  const phone = useIsPhone()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async () => {
    if (!props.edit) return
    setBusy(true)
    setError(null)
    try {
      props.onDone(await payslipsService.revertEdit(props.edit.lineEditId, reason.trim()))
      props.onClose()
    } catch (e) {
      setError(payrollError(e, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened={props.opened} onClose={props.onClose} fullScreen={phone} centered size={480}
      title={`${props.edit?.isAdded ? t('payroll.edit.remove') : t('payroll.edit.revert')} · ${props.edit?.componentName ?? ''}`}>
      <Stack gap="sm">
        <Textarea label={t('payroll.edit.reason')} value={reason} minRows={2} autosize maxLength={REASON_MAX} disabled={busy}
          onChange={(e) => { const v = e.currentTarget.value; setReason(v) }} />
        {error && <div className="wf-balance-warn" dir="auto">{error}</div>}
        <div className="pr-actions pr-actions-wrap">
          <Button className="pr-touch" disabled={busy || reason.trim() === ''} onClick={() => void go()}>
            {busy ? t('payroll.edit.saving') : t('payroll.edit.confirm')}
          </Button>
          <Button className="pr-touch" variant="subtle" disabled={busy} onClick={props.onClose}>{t('payroll.approve.back')}</Button>
        </div>
      </Stack>
    </Modal>
  )
}

/* ── the list of everything changed by hand: the run page's card and the Approve dialog ──────────── */

/** "<who> · <when>" (each isolated: a Latin name beside an Arabic date keeps its order) and, when it was the person
 *  paid, the red words that say so. */
function ByLine({ who, at, byPersonPaid }: { who: string | null; at: string | null; byPersonPaid?: boolean }) {
  const { t } = useTranslation()
  return (
    <span className="pr-muted">
      <bdi>{who ?? '—'}</bdi> · <bdi>{dateTime(at)}</bdi>
      {byPersonPaid && <> · <span className="pr-red-text">{t('payroll.changes.byPersonPaid')}</span></>}
    </span>
  )
}

/** Script 130: a pay basis saved after the run's last generation - not in the figures until the run is regenerated (an edit
 *  says so with its own state, "Waiting for regenerate"). */
function NotInFigures() {
  const { t } = useTranslation()
  return <span className="pr-state pr-state-Waiting">{t('payroll.changes.notInFigures')}</span>
}

/** A reason in its quotes, in its own direction (an English reason inside an Arabic page). */
function Reason({ text }: { text: string | null | undefined }) {
  return text ? <div className="pr-change-reason"><bdi>“{text}”</bdi></div> : null
}

/** The first save of an edit saved again since (a Keep, a new figure): who first changed it, from what, to what, why. */
export function FirstChange({ e, log }: { e: LineEditRow; log: readonly EditLogRow[] | null | undefined }) {
  const { t } = useTranslation()
  const first = firstChange(e, log)
  if (!first) return null
  return (
    <div className="pr-muted">
      {t('payroll.changes.firstChange', {
        by: iso(first.actedByName), at: iso(dateTime(first.actedAtUtc)), from: money(first.oldAmount), to: money(first.newAmount),
        currency: first.currencyCode ?? e.currencyCode,
      })}{' '}<bdi>“{first.reason}”</bdi>
    </div>
  )
}

export function EditRowView({ e, runStatus, link, log, runId }: {
  e: LineEditRow; runStatus: string | null | undefined; link: boolean; log?: readonly EditLogRow[]; runId?: number | null
}) {
  const { t } = useTranslation()
  const { effect, red, grey, done, limit } = readEdit(e, runStatus)
  const before = e.computedAtEdit ?? e.computedAmount
  const name = e.componentName ?? ''
  const head = e.isAdded
    ? t('payroll.changes.added', { amount: money(e.newAmount), currency: e.currencyCode })
    : e.newAmount === 0 && !keepsZeroLine(e.sourceType)
      ? t('payroll.changes.removed', { from: money(before), currency: e.currencyCode })
      : t('payroll.changes.fromTo', { from: money(before), to: money(e.newAmount), currency: e.currencyCode })
  return (
    <li className={red ? 'pr-change pr-change-red' : grey ? 'pr-change pr-change-grey' : 'pr-change'}>
      <div className="pr-change-head">
        <b>{link && e.payslipId ? <Link to={payslipHref(e.payslipId, runId, e.employeeId)}>{e.employeeName}</Link> : e.employeeName}</b>
        {' · '}{name}{e.label ? ` ("${e.label}")` : ''}{' · '}<span className="pr-change-amounts">{head}</span>
        {' '}<span className={`pr-state pr-state-${e.state}`}>{t(`payroll.changes.state.${e.state}`)}</span>
      </div>
      <div>{effectText(t, effect, e.newAmount, limit, e.currencyCode, done)}</div>
      {e.state === 'Changed' && <div className="pr-red-text">{t('payroll.edit.changed', { from: money(e.computedAtEdit), to: money(e.computedAmount) })}</div>}
      <Reason text={e.reason} />
      <ByLine who={e.editedByName} at={e.editedAtUtc} byPersonPaid={e.byPersonPaid} />
      <FirstChange e={e} log={log} />
    </li>
  )
}

function logText(t: TFunction, g: EditLogRow): string {
  if (g.kind === 'RunBasis')
    return t('payroll.changes.log.runBasis', { from: t(`payroll.basis.${basisKey(g.oldBasis)}`), to: t(`payroll.basis.${basisKey(g.newBasis)}`) })
  if (g.kind === 'EmpBasis')
    return g.newBasis == null
      ? t('payroll.changes.log.empBasisCleared', { name: iso(g.employeeName) })
      : t('payroll.changes.log.empBasis', { name: iso(g.employeeName), from: t(`payroll.basis.${basisKey(g.oldBasis)}`), to: t(`payroll.basis.${basisKey(g.newBasis)}`) })
  return t(`payroll.changes.log.${g.action}`, {
    name: iso(g.employeeName), line: iso(g.componentName), from: money(g.oldAmount), to: money(g.newAmount), currency: g.currencyCode ?? '',
  })
}

export function RunChangesList({ changes, link = true, history = false }: { changes: PayrollRunChanges; link?: boolean; history?: boolean }) {
  const { t } = useTranslation()
  const run = changes.run
  const nothing = !(run?.payBasis === 'Full') && changes.employees.length === 0 && changes.edits.length === 0
  return (
    <div className="pr-changes">
      {/* a run never generated has nothing to be "out of date" with: it is simply generated next */}
      {run?.changedSinceGenerated && (run.generatedAt
        ? <div className="pr-red-note">{t('payroll.changes.waitingRegenerate')}</div>
        : <div className="pr-muted">{t('payroll.changes.notGeneratedYet')}</div>)}
      {nothing ? (
        <div className="pr-muted">{t('payroll.changes.none')}</div>
      ) : (
        <ul className="pr-change-list">
          {run?.payBasis === 'Full' && (
            <li className={runBasisMark(run) === 'red' ? 'pr-change pr-change-red' : 'pr-change'}>
              <div className="pr-change-head">
                <b>{t('payroll.changes.runOnFull')}</b>
                {laterThan(run.basisSetAtUtc, run.generatedAt) && <> <NotInFigures /></>}
              </div>
              <div>{t('payroll.basis.fullHint')}</div>
              <Reason text={run.basisReason} />
              <ByLine who={run.basisSetByName} at={run.basisSetAtUtc} />
              {/* red only when the setter gained from it; that they are paid by the run too is a plain note */}
              {runBasisMark(run) === 'red' && <div className="pr-red-text">{t('payroll.basis.setByGains', { name: iso(run.basisSetByName) })}</div>}
              {runBasisMark(run) === 'note' && <div className="pr-muted">{t('payroll.basis.alsoPaid', { name: iso(run.basisSetByName) })}</div>}
            </li>
          )}
          {changes.employees.map((p) => (
            <li key={`b${p.employeeId}`} className={p.byPersonPaid ? 'pr-change pr-change-red' : p.isExempt ? 'pr-change pr-change-grey' : 'pr-change'}>
              <div className="pr-change-head">
                <b>{link && p.payslipId ? <Link to={payslipHref(p.payslipId, run?.payrollRunId, p.employeeId)}>{p.employeeName}</Link> : p.employeeName}</b>
                {' · '}{t('payroll.changes.personBasis', { basis: t(`payroll.basis.inline.${basisKey(p.basis)}`) })}
                {p.isExempt && <> <span className="pr-state pr-state-Exempt">{t('payroll.changes.state.Exempt')}</span></>}
                {!p.isExempt && laterThan(p.setAtUtc, run?.generatedAt) && <> <NotInFigures /></>}
              </div>
              <Reason text={p.reason} />
              <ByLine who={p.setByName} at={p.setAtUtc} byPersonPaid={p.byPersonPaid} />
            </li>
          ))}
          {changes.edits.map((e) => <EditRowView key={e.lineEditId} e={e} runStatus={run?.status} link={link} log={changes.log} runId={run?.payrollRunId} />)}
        </ul>
      )}
      {history && changes.log.length > 0 && (
        <details className="pr-history">
          <summary>{t('payroll.changes.history')} ({changes.log.length})</summary>
          <ul>
            {changes.log.map((g) => (
              <li key={g.editLogId} className={g.byPersonPaid ? 'pr-red-text' : undefined}>
                <span className="pr-muted"><bdi>{dateTime(g.actedAtUtc)}</bdi> · <bdi>{g.actedByName ?? '—'}</bdi></span> — {logText(t, g)} — <bdi>“{g.reason}”</bdi>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
