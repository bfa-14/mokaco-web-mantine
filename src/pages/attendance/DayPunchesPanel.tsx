import { forwardRef, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Loader, Menu } from '@mantine/core'
import { IconChevronDown, IconRefresh } from '@tabler/icons-react'
import type { DayPunches, DayPunchesDay } from '../../types/attendance'
import { pairingOf, punchLine, punchMenu, punchMenuLabel } from './punchPlacement'
import type { PunchMenuItem } from './punchPlacement'
import { punchWords } from './punchWords'
import type { PlacementAsk } from './PunchPlacementDialog'

/**
 * THE DRAWER'S "PUNCHES" SECTION (script 131): every punch from the day before to noon of the next day, one line each,
 * saying which day it counts on and how it is read - and, for HR, what can be done with it.
 *
 * The pairs panel shows what the processor made of a day; this shows the evidence it was made from, punch by punch,
 * including the punches of the neighbouring days: the 00:40 that ends this day may be stored on the next one, and the
 * 06:05 at the top of this one may be the end of last night. A choice opens the placement preview (PunchPlacementDialog);
 * nothing is changed from here directly, and the machine's punches themselves are never changed at all.
 */

/** The section's data: in flight, failed (an older API answers 404 - the rest of the drawer works as before), or here. */
export type DayPunchesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: DayPunches }

export const DayPunchesPanel = forwardRef<HTMLDivElement, {
  state: DayPunchesState
  /** The drawer's day, 'yyyy-MM-dd…'. */
  workDate: string
  canCorrect: boolean
  onPlace: (ask: PlacementAsk) => void
  onRetry: () => void
}>(function DayPunchesPanel({ state, workDate, canCorrect, onPlace, onRetry }, ref) {
  const { t } = useTranslation()
  const w = useMemo(() => punchWords(t), [t])

  if (state.status === 'loading') {
    return (
      <div ref={ref} className="punch-section">
        <p className="day-actions-title">{t('attendance.punches.title')}</p>
        <Loader size={20} />
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div ref={ref} className="punch-section">
        <p className="day-actions-title">{t('attendance.punches.title')}</p>
        <p className="hint">{t('attendance.punches.loadError', { error: state.message })}</p>
        <Button size="xs" variant="default" leftSection={<IconRefresh size={14} />} onClick={onRetry}>
          {t('common.refresh')}
        </Button>
      </div>
    )
  }

  const { data } = state
  const pairs = pairingOf(data.punches)
  const days = data.days
  const dayOf = (iso: string): DayPunchesDay | undefined => days.find((d) => d.workDate.slice(0, 10) === iso.slice(0, 10))

  function choose(item: PunchMenuItem, rawLogId: number, punchTimeUtc: string, auto: boolean, countsOn: string | null) {
    if (item.action === 'takeBack') {
      onPlace({
        kind: 'takeBack',
        employeeId: data.employeeId,
        fullName: data.fullName,
        rawLogId,
        punchTimeUtc,
        auto,
        label: t('attendance.punches.dialog.takeBackTitle', { time: punchTimeUtc.slice(11, 16) }),
      })
      return
    }
    onPlace({
      kind: 'place',
      employeeId: data.employeeId,
      fullName: data.fullName,
      rawLogId,
      punchTimeUtc,
      workDate: item.workDate,
      role: item.role,
      label: punchMenuLabel(item, w),
      targetManual: dayOf(item.workDate)?.isManual ?? false,
      currentDay: countsOn ? { workDate: countsOn.slice(0, 10), attendanceId: dayOf(countsOn)?.attendanceId ?? null } : undefined,
    })
  }

  return (
    <div ref={ref} className="punch-section">
      <p className="day-actions-title">{t('attendance.punches.title')}</p>
      <p className="hint" style={{ marginTop: 0 }}>
        {t('attendance.punches.help')}{' '}
        {data.autoFrom ? t('attendance.punches.autoFrom', { date: w.day(data.autoFrom) }) : t('attendance.punches.autoOff')}
      </p>

      {data.punches.length === 0 ? (
        <p className="hint">{t('attendance.punches.empty')}</p>
      ) : (
        <div className="punch-list">
          {data.punches.map((p) => {
            const line = punchLine(p, workDate, data.punches, w, pairs)
            const menu = canCorrect ? punchMenu(p, data.punches, days) : []
            return (
              <div key={p.rawLogId} className={line.otherDay ? 'punch-line punch-line--other' : 'punch-line'}>
                <div className="punch-line-body">
                  <div>
                    <span className="punch-line-time">{line.time}</span>
                    <span className="punch-line-meta">
                      {' · '}
                      {line.key}
                      {line.terminal ? ` · ${line.terminal}` : ''}
                    </span>
                  </div>
                  <div className="punch-line-meta">
                    {line.countsOn} · {line.readAs}
                  </div>
                  {line.badge && (
                    <div className="punch-line-badges">
                      <span className={line.badge.kind === 'hr' ? 'badge badge--on' : 'badge badge--muted'}>{line.badge.text}</span>
                    </div>
                  )}
                  {line.note && <div className="punch-line-note">{line.note}</div>}
                </div>
                {menu.length > 0 && (
                  <div className="punch-line-menu">
                    <Menu position="bottom-end" withinPortal shadow="md">
                      <Menu.Target>
                        <Button size="compact-xs" variant="default" rightSection={<IconChevronDown size={12} />} title={t('attendance.punches.menu.openTitle')}>
                          {t('attendance.punches.menu.open')}
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        {menu.map((item) => (
                          <Menu.Item
                            key={item.action}
                            disabled={item.blocked !== null}
                            title={
                              item.blocked === 'paid'
                                ? t('attendance.punches.menu.paid')
                                : item.blocked === 'manual'
                                  ? t('attendance.punches.menu.manual')
                                : item.action === 'takeBack' && p.placement?.source === 'Auto'
                                  ? t('attendance.punches.menu.takeBackAuto')
                                  : undefined
                            }
                            onClick={() => choose(item, p.rawLogId, p.punchTimeUtc, p.placement?.source === 'Auto', p.countsOn)}
                          >
                            {punchMenuLabel(item, w)}
                          </Menu.Item>
                        ))}
                      </Menu.Dropdown>
                    </Menu>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
})

/**
 * A DAY ENTERED BY HAND DOES NOT READ ITS PUNCHES (DESIGN §6.2). Said at the top of the drawer, with the way back: "Give
 * it back to the machine" works the day out again from the punches (the manual figures are kept aside). Refused while a
 * correction request of the day is waiting, and on a paid day - the button says why instead of failing.
 */
export function GiveBackBanner({
  day,
  canCorrect,
  onGiveBack,
}: {
  day: DayPunchesDay | null
  canCorrect: boolean
  onGiveBack: () => void
}) {
  const { t } = useTranslation()
  const w = useMemo(() => punchWords(t), [t])
  // "Mon 23 Nov", as the rest of the drawer says a day. Without an author (Edit day records none) the date is when the day
  // was last saved, and the banner says so.
  const when = day?.manualAtUtc ? w.day(day.manualAtUtc) : null
  const text = when && day?.manualBy
    ? t('attendance.punches.giveBack.banner', { date: when, who: `⁨${day.manualBy}⁩` })
    : when
      ? t('attendance.punches.giveBack.bannerDate', { date: when })
      : t('attendance.punches.giveBack.bannerPlain')
  const blocked = day?.isPaid ? t('attendance.punches.giveBack.paid') : day?.pendingCorrection ? t('attendance.punches.giveBack.pending') : null
  return (
    <div className="alert alert--warning" role="status">
      <div>{text}</div>
      {day?.hrNote && <div className="hint" style={{ margin: '4px 0 0' }}>{`⁨${day.hrNote}⁩`}</div>}
      {canCorrect && day?.attendanceId != null && (
        <div style={{ marginTop: 8 }}>
          <Button size="xs" variant="default" disabled={blocked !== null} title={blocked ?? undefined} onClick={onGiveBack}>
            {t('attendance.punches.giveBack.button')}
          </Button>
          {blocked && <span className="hint" style={{ marginInlineStart: 8 }}>{blocked}</span>}
        </div>
      )}
    </div>
  )
}
