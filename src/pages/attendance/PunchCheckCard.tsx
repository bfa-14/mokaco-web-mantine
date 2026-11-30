import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Textarea } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconAlertTriangle } from '@tabler/icons-react'
import { Modal } from '../../components/dialogs'
import { attendanceService } from '../../services/attendanceService'
import type { PunchCheck } from '../../types/attendance'
import { formatDayLabel, formatMinutes, formatTime } from './attendanceFormat'
import { checkMayBeExcused, punchCheckTexts } from './punchPlacement'
import { punchRefusal, punchWords } from './punchWords'
import type { PlacementAsk } from './PunchPlacementDialog'

/**
 * "CHECK THE PUNCHES" — ONE DAY THE MACHINE COULD NOT READ FOR CERTAIN (script 131).
 *
 * Three reasons, each with its own way out (DESIGN §6.3):
 *   - a long day: it was worked (count the overtime), count the shift only, or enter the real times;
 *   - the first punch may be the day before's time out: make it so, or keep it on its day (both are placements, so they
 *     open the preview, with "do the same for the following days");
 *   - worked outside the rostered shift: keep the roster (the shift only), enter the day by hand, or open the roster.
 *     No "it was worked" there: overtime measured against the wrong shift means nothing.
 * While a check is open the day's overtime is held at 0 and the month cannot go to payroll.
 */
export function PunchCheckCard({
  check,
  canCorrect,
  onDecided,
  onPlace,
  onEnterTimes,
  onOpenRoster,
  onChangeRead,
}: {
  check: PunchCheck
  canCorrect: boolean
  /** After "It was worked" / "Count the shift only": the day and its row read again. */
  onDecided: () => void | Promise<void>
  /** A DayBefore choice: opens the placement preview. */
  onPlace: (ask: PlacementAsk) => void
  /** "Enter the real times" / "Enter the day by hand". */
  onEnterTimes: () => void
  onOpenRoster: () => void
  /** "Change how a punch is read": the Punches section, where each punch has its menu. Absent where it is not on screen. */
  onChangeRead?: () => void
}) {
  const { t } = useTranslation()
  const w = useMemo(() => punchWords(t), [t])
  const blocks = punchCheckTexts(check, w)
  const [deciding, setDeciding] = useState<'Worked' | 'ShiftOnly' | null>(null)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = check.decision == null
  const mayExcuse = checkMayBeExcused(check)

  function place(kind: 'makeOut' | 'keep') {
    if (check.suggestRawLogId == null || !check.suggestPunchUtc) return
    const day = kind === 'makeOut' ? (check.suggestWorkDate ?? check.workDate) : check.workDate
    onPlace({
      kind: 'place',
      employeeId: check.employeeId,
      fullName: check.fullName,
      rawLogId: check.suggestRawLogId,
      punchTimeUtc: check.suggestPunchUtc,
      workDate: day.slice(0, 10),
      role: kind === 'makeOut' ? 'OUT' : null,
      label: t(`attendance.punchCheck.${kind}`, { day: w.day(day) }),
      targetManual: false,
      // The punch counts on the check's day now.
      currentDay: { workDate: check.workDate.slice(0, 10), attendanceId: check.attendanceId },
    })
  }

  async function decide() {
    if (!deciding) return
    setSaving(true)
    setError(null)
    try {
      await attendanceService.decidePunchCheck(check.anomalyId, { decision: deciding, note: note.trim() || null })
      notifications.show({
        message: t(`attendance.punchCheck.saved.${deciding}`, { name: check.fullName, date: formatDayLabel(check.workDate) }),
        color: 'green',
        autoClose: 4000,
      })
      setDeciding(null)
      await onDecided()
    } catch (err) {
      setError(punchRefusal(err, t))
    } finally {
      setSaving(false)
    }
  }

  const decidedLine = !open
    ? check.decision === 'Corrected'
      ? t('attendance.punchCheck.decided.Corrected')
      : t(`attendance.punchCheck.decided.${check.decision}`, {
          who: check.decidedBy ?? t('attendance.anomalies.automatic'),
          when: check.decidedAt ? `${formatDayLabel(check.decidedAt)} ${formatTime(check.decidedAt)}` : t('common.dash'),
        })
    : null

  return (
    <div className="card check-card">
      <div className="empty-hint-main">
        <IconAlertTriangle size={16} className="anomaly-icon" aria-hidden="true" /> {t('attendance.punchCheck.title')}
        {open && check.heldMinutes > 0 && (
          <span className="badge badge--check" style={{ marginInlineStart: 8 }}>
            {t('attendance.punchCheck.held', { minutes: formatMinutes(check.heldMinutes) })}
          </span>
        )}
      </div>
      {open && <p className="hint" style={{ marginTop: 4 }}>{t('attendance.punchCheck.help')}</p>}
      {decidedLine && <p className="hint" style={{ marginTop: 4 }}>{decidedLine}</p>}
      {check.note && <p className="hint" style={{ marginTop: 4 }}>{`⁨${check.note}⁩`}</p>}

      {blocks.map((block) => (
        <div key={block.reason} className="check-card-block">
          <p style={{ margin: 0, fontSize: 13.5 }}>{block.text}</p>
          {open && canCorrect && (
            <div className="check-card-actions">
              {block.reason === 'LongDay' && (
                <>
                  {mayExcuse && (
                    <Button size="xs" onClick={() => setDeciding('Worked')}>
                      {t('attendance.punchCheck.worked')}
                    </Button>
                  )}
                  <Button size="xs" variant="default" onClick={() => setDeciding('ShiftOnly')}>
                    {t('attendance.punchCheck.shiftOnly')}
                  </Button>
                  <Button size="xs" variant="default" onClick={onEnterTimes}>
                    {t('attendance.punchCheck.enterTimes')}
                  </Button>
                  {onChangeRead && (
                    <Button size="xs" variant="subtle" onClick={onChangeRead}>
                      {t('attendance.punchCheck.changeRead')}
                    </Button>
                  )}
                </>
              )}
              {block.reason === 'DayBefore' && check.suggestRawLogId != null && (
                <>
                  <Button size="xs" onClick={() => place('makeOut')}>
                    {t('attendance.punchCheck.makeOut', { day: w.day(check.suggestWorkDate ?? check.workDate) })}
                  </Button>
                  <Button size="xs" variant="default" onClick={() => place('keep')}>
                    {t('attendance.punchCheck.keep', { day: w.day(check.workDate) })}
                  </Button>
                </>
              )}
              {block.reason === 'OffShift' && (
                <>
                  <Button size="xs" onClick={() => setDeciding('ShiftOnly')}>
                    {t('attendance.punchCheck.keepRoster')}
                  </Button>
                  <Button size="xs" variant="default" onClick={onEnterTimes}>
                    {t('attendance.punchCheck.enterByHand')}
                  </Button>
                  <Button size="xs" variant="default" onClick={onOpenRoster}>
                    {t('attendance.punchCheck.openRoster')}
                  </Button>
                </>
              )}
            </div>
          )}
          {open && block.reason === 'OffShift' && <p className="hint" style={{ marginBottom: 0 }}>{t('attendance.punchCheck.noExcuse')}</p>}
        </div>
      ))}

      {deciding && (
        <Modal
          opened
          onClose={() => !saving && setDeciding(null)}
          title={t('attendance.punchCheck.confirmTitle', {
            what: t(deciding === 'Worked' ? 'attendance.punchCheck.worked' : 'attendance.punchCheck.shiftOnly'),
            name: check.fullName,
            date: formatDayLabel(check.workDate),
          })}
          size={520}
          centered
        >
          <p className="hint" style={{ marginTop: 0 }}>
            {t(deciding === 'Worked' ? 'attendance.punchCheck.confirmWorked' : 'attendance.punchCheck.confirmShiftOnly', {
              minutes: formatMinutes(check.heldMinutes),
            })}
          </p>
          <Textarea
            label={t('attendance.punches.dialog.note')}
            placeholder={t('attendance.punchCheck.notePlaceholder')}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
            autosize
            minRows={2}
            maxLength={300}
            disabled={saving}
          />
          {error && (
            <div className="alert alert--error" role="alert" style={{ marginTop: 12 }}>
              {error}
            </div>
          )}
          <div className="form-actions">
            <Button variant="default" onClick={() => setDeciding(null)} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void decide()} loading={saving}>
              {t('attendance.punches.dialog.confirm')}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
