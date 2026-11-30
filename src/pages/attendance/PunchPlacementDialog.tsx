import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Loader, Table, Textarea } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Modal } from '../../components/dialogs'
import { attendanceService } from '../../services/attendanceService'
import type { PunchFollowingDay, PunchPlacementResult, PunchRole } from '../../types/attendance'
import {
  PREVIEW_FIELDS,
  followingDaysWords,
  manualDayOf,
  previewCells,
  previewDayState,
  punchServerWords,
} from './punchPlacement'
import type { ManualDay } from './punchPlacement'
import { previewFormat, punchRefusal, punchWords } from './punchWords'

/**
 * WHAT ONE CHOICE ABOUT A PUNCH WOULD DO, BEFORE IT IS DONE.
 *
 * Every choice of the Punches section (and of the check card, and "Give it back to the machine") opens here. The server
 * does the real work in a transaction it rolls back (`dryRun`) and answers the before and after of every day touched;
 * that answer is the preview. Confirm sends the same request for real. Nothing is computed on this side: a preview that
 * guessed would be the one place the numbers could disagree with what is then saved.
 *
 * "Do the same for the following days" is offered when the server finds the next days holding the same pattern (Ali's
 * nights: one placement on the 25th, then the 26th to the 30th). Ticking it asks for the preview again, with them.
 */

/** What the dialog is asked to do. `label` is the menu item's words, used as the title. */
export type PlacementAsk =
  | {
      kind: 'place'
      employeeId: number
      fullName: string
      rawLogId: number
      punchTimeUtc: string
      /** 'yyyy-MM-dd' */
      workDate: string
      role: PunchRole | null
      label: string
      /** The day the punch would join is entered by hand: offer to give it back in the same step. */
      targetManual: boolean
      /** The day the punch counts on now, when known: entered by hand, it is given back first (its own dialog). */
      currentDay?: { workDate: string; attendanceId: number | null }
    }
  | { kind: 'takeBack'; employeeId: number; fullName: string; rawLogId: number; punchTimeUtc: string; auto: boolean; label: string }
  | { kind: 'giveBack'; attendanceId: number; fullName: string; workDate: string; label: string }


type Preview =
  | { status: 'loading' }
  | { status: 'error'; message: string; manual: ManualDay }
  | { status: 'ready'; result: PunchPlacementResult }

/** A preview's answer, with the choices it was asked for: an answer for other choices is a preview still loading. */
type Answer = { key: string } & ({ status: 'error'; message: string; manual: ManualDay } | { status: 'ready'; result: PunchPlacementResult })



export function PunchPlacementDialog({
  ask,
  onClose,
  onDone,
  onAsk,
}: {
  ask: PlacementAsk
  onClose: () => void
  /** After a real save: the drawer and the grid read again. */
  onDone: () => void | Promise<void>
  /** Opens another choice in this dialog's place (giving back the day the punch counts on now). */
  onAsk?: (ask: PlacementAsk) => void
}) {
  const { t } = useTranslation()
  const w = useMemo(() => punchWords(t), [t])
  const format = useMemo(() => previewFormat(t), [t])
  const [note, setNote] = useState('')
  const [following, setFollowing] = useState(false)
  const [giveBack, setGiveBack] = useState(false)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const askedKey = `${following}|${giveBack}`
  const preview: Preview = answer && answer.key === askedKey ? answer : { status: 'loading' }
  /** The following days as first offered: the option keeps its words while its own preview is read. */
  const [offered, setOffered] = useState<PunchFollowingDay[]>([])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  /** The one request, dry or real. The note travels only with the real one (a preview does not need it). */
  function send(dryRun: boolean, withNote: string | null): Promise<PunchPlacementResult> {
    switch (ask.kind) {
      case 'place':
        return attendanceService.placePunch({
          employeeId: ask.employeeId,
          rawLogId: ask.rawLogId,
          workDate: ask.workDate,
          role: ask.role,
          note: withNote,
          applyToFollowing: following,
          giveBackManualDay: giveBack,
          dryRun,
        })
      case 'takeBack':
        return attendanceService.takeBackPunch(ask.employeeId, ask.rawLogId, dryRun)
      case 'giveBack':
        return attendanceService.giveBackDay(ask.attendanceId, withNote, dryRun)
    }
  }

  // The preview follows the two boxes that change what would be done; the note does not.
  useEffect(() => {
    let cancelled = false
    const key = `${following}|${giveBack}`
    send(true, null)
      .then((result) => {
        if (cancelled) return
        setAnswer({ key, status: 'ready', result })
        if (result.following.length > 0) setOffered((current) => (current.length > 0 ? current : result.following))
      })
      .catch((err) => {
        if (cancelled) return
        const message = punchRefusal(err, t)
        const said = String((err as Error)?.message ?? '')
        setAnswer({ key, status: 'error', message, manual: ask.kind === 'place' ? manualDayOf(said, ask.workDate, ask.currentDay?.workDate) : null })
      })
    return () => {
      cancelled = true
    }
    // `send` reads the props and the two boxes named here; it is rebuilt every render on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, following, giveBack, t])

  async function confirm() {
    setSaving(true)
    setSaveError(null)
    try {
      const result = await send(false, note.trim() || null)
      const notes = result.notes.map((n) => punchServerWords(n, w))
      notifications.show({
        message: [t('attendance.punches.dialog.saved'), ...notes].join(' '),
        color: 'green',
        autoClose: notes.length > 0 ? 8000 : 4000,
      })
      await onDone()
      onClose()
    } catch (err) {
      setSaveError(punchRefusal(err, t))
    } finally {
      setSaving(false)
    }
  }

  const time = 'punchTimeUtc' in ask ? ask.punchTimeUtc.slice(11, 16) : null
  const showGiveBackBox =
    ask.kind === 'place' && (ask.targetManual || giveBack || (preview.status === 'error' && preview.manual === 'target'))
  /** The punch's own day is the one entered by hand: the box above would not help; that day goes back first. */
  const currentToGiveBack =
    ask.kind === 'place' && preview.status === 'error' && preview.manual === 'current' && ask.currentDay?.attendanceId != null && onAsk
      ? { attendanceId: ask.currentDay.attendanceId, workDate: ask.currentDay.workDate }
      : null

  return (
    <Modal opened onClose={() => !saving && onClose()} title={ask.label} size={720} centered>
      <p className="hint" style={{ marginTop: 0 }}>
        {ask.kind === 'giveBack'
          ? ask.fullName
          : t('attendance.punches.dialog.who', { name: ask.fullName, time, day: w.day(ask.punchTimeUtc) })}
      </p>
      {ask.kind === 'giveBack' && <p className="hint">{t('attendance.punches.dialog.giveBackText')}</p>}
      {ask.kind === 'takeBack' && ask.auto && <p className="hint">{t('attendance.punches.menu.takeBackAuto')}</p>}

      {showGiveBackBox && ask.kind === 'place' && (
        <Checkbox
          mb="sm"
          checked={giveBack}
          disabled={saving}
          onChange={(e) => setGiveBack(e.currentTarget.checked)}
          label={
            ask.role === 'OUT'
              ? t('attendance.punches.dialog.giveBackFirst', { day: w.shortDay(ask.workDate), time })
              : t('attendance.punches.dialog.giveBackFirstOther', { day: w.shortDay(ask.workDate) })
          }
        />
      )}

      {preview.status === 'loading' ? (
        <div className="hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader size={18} /> {t('attendance.punches.preview.loading')}
        </div>
      ) : preview.status === 'error' ? (
        <div className="alert alert--error" role="alert">
          {preview.message}
          {currentToGiveBack && onAsk && (
            <div style={{ marginTop: 8 }}>
              <Button
                size="xs"
                variant="default"
                onClick={() =>
                  onAsk({
                    kind: 'giveBack',
                    attendanceId: currentToGiveBack.attendanceId,
                    fullName: ask.fullName,
                    workDate: currentToGiveBack.workDate.slice(0, 10),
                    label: t('attendance.punches.dialog.giveBackTitle', { day: w.day(currentToGiveBack.workDate) }),
                  })
                }
              >
                {t('attendance.punches.dialog.giveBackFirstOther', { day: w.shortDay(currentToGiveBack.workDate) })}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <PreviewTable result={preview.result} format={format} />
      )}

      {preview.status === 'ready' &&
        preview.result.notes
          .map((n) => punchServerWords(n, w))
          // The automatic placement's "may place it again" is said once, above, by the dialog itself.
          .filter((words) => !(ask.kind === 'takeBack' && ask.auto && words === t('attendance.punches.menu.takeBackAuto')))
          .map((words) => (
            <p key={words} className="hint">
              {words}
            </p>
          ))}

      {ask.kind === 'place' && offered.length > 0 && (
        <>
          <Checkbox
            mt="sm"
            checked={following}
            disabled={saving}
            onChange={(e) => setFollowing(e.currentTarget.checked)}
            label={t('attendance.punches.dialog.following', { days: followingDaysWords(offered, w.locale) })}
          />
          <p className="hint" style={{ marginTop: 4 }}>
            {t('attendance.punches.dialog.followingHint')}
          </p>
        </>
      )}

      {ask.kind !== 'takeBack' && (
        <Textarea
          mt="sm"
          label={t('attendance.punches.dialog.note')}
          placeholder={t('attendance.punches.dialog.notePlaceholder')}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          autosize
          minRows={2}
          maxLength={400}
          disabled={saving}
        />
      )}

      {saveError && (
        <div className="alert alert--error" role="alert" style={{ marginTop: 12 }}>
          {saveError}
        </div>
      )}

      <div className="form-actions">
        <Button variant="default" onClick={onClose} disabled={saving}>
          {t('common.cancel')}
        </Button>
        <Button onClick={() => void confirm()} loading={saving} disabled={preview.status !== 'ready'}>
          {t('attendance.punches.dialog.confirm')}
        </Button>
      </div>
    </Modal>
  )
}

/** One row per day touched; a changed value shows what it was (struck through) above what it becomes. */
function PreviewTable({ result, format }: { result: PunchPlacementResult; format: ReturnType<typeof previewFormat> }) {
  const { t } = useTranslation()
  if (result.days.length === 0) return <p className="hint">{t('attendance.punches.preview.nothing')}</p>
  return (
    <div className="table-scroll">
      <Table className="preview-table" withRowBorders>
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            {PREVIEW_FIELDS.map((field) => (
              <Table.Th key={field}>{t(`attendance.punches.preview.field.${field}`)}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {result.days.map((change) => {
            const state = previewDayState(change)
            const cells = previewCells(change, format)
            return (
              <Table.Tr key={`${change.employeeId}|${change.workDate}`}>
                <Table.Td className="preview-day">
                  {format.day(change.workDate)}
                  {state !== 'changed' && (
                    <div className="hint" style={{ margin: 0, fontWeight: 400, whiteSpace: 'normal' }}>
                      {t(`attendance.punches.preview.${state}`)}
                    </div>
                  )}
                </Table.Td>
                {cells.map((cell) => (
                  <Table.Td key={cell.field} className={`preview-cell preview-cell--${cell.field}`}>
                    {cell.changed ? (
                      <>
                        <span className="preview-before">{cell.before}</span>
                        <span className="preview-after">{cell.after}</span>
                      </>
                    ) : (
                      cell.after
                    )}
                  </Table.Td>
                ))}
              </Table.Tr>
            )
          })}
        </Table.Tbody>
      </Table>
    </div>
  )
}
