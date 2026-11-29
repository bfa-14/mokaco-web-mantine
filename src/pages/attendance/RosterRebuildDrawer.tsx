import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Loader, SegmentedControl, Select } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { IconCalendarCheck, IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { Drawer, Modal } from '../../components/dialogs'
import { ApiError } from '../../api/client'
import { getErrorMessage } from '../../api/errorMessage'
import { rosterRebuildService } from '../../services/rosterRebuildService'
import type { RosterRebuildDay, RosterRebuildPreview, RosterRebuildResult } from '../../types/rosterRebuild'
import { formatDayLabel, periodLabel } from './attendanceFormat'
import { companyToday } from './dayProgress'
import {
  OTHER,
  REST,
  approvedAndChanging,
  blockingRequests,
  branchShifts,
  changesWith,
  choicesMayExplain,
  choicesToSend,
  clock,
  commitErrorKey,
  countsOf,
  currentOf,
  dailyAttendanceLink,
  dayKey,
  dayPickedForNight,
  daysOf,
  defaultRebuildMonth,
  nightPicked,
  noPunchAllMonth,
  noPunchPeople,
  notRebuiltFrom,
  pickOf,
  plannedOf,
  punchOnLaterDay,
  rebuildMonths,
  restPickedWithPunch,
  shiftChoices,
  shiftListToCheck,
  visibleDays,
} from './rosterRebuild'
import type { RebuildFilter, RowState } from './rosterRebuild'
import './rosterRebuild.css'

/**
 * REBUILD A PAST MONTH'S ROSTER FROM ATTENDANCE (docs/125_roster_rebuild_from_attendance.sql) — the owner's action.
 * The page mounts it only while it is open, so each opening starts again from the page's month and branch.
 *
 * Choose a month and a branch (or every branch), read the preview, check the days to confirm (one punch, a night with
 * no IN punch, a day longer than any shift) and the branch's list of shifts (where it came from), then confirm: the
 * server writes the roster, logs every day, approves the month, works its days out again and, when asked, excuses its
 * late arrivals, early departures and half-day absences. Nothing is saved before the confirmation; a roster or
 * attendance that moved since the preview is refused, and the preview is opened again. When the step after the save
 * did not complete, the result says so plainly (excusing included) and offers "Try again"; the night finishes it too.
 *
 * The day list reads on a phone too: each day is one line that wraps — the date, now → new, the punches, the reason —
 * and a day to confirm carries its own picker (the branch's shifts first, then the others, then a rest day). Somebody
 * with no punch all month is flagged (not on the fingerprint device?). The result names the days to check, each a link
 * to Daily attendance for that day and person.
 */
export function RosterRebuildDrawer({
  opened,
  onClose,
  period,
  branchId,
  branches,
  shiftNames,
  onDone,
}: {
  opened: boolean
  onClose: () => void
  /** The page's month, 'yyyy-MM': the drawer opens on it when it can be rebuilt. */
  period: string
  /** The page's branch filter; null = every branch. */
  branchId: number | null
  branches: { branchId: number; name: string; isActive: boolean }[]
  /** Every shift's name, for the rows as they are now (a shift the branch no longer lists included). */
  shiftNames: ReadonlyMap<number, string>
  /** After a rebuild: the page reads its month again. */
  onDone: () => void
}) {
  const { t } = useTranslation()
  const isCompact = useMediaQuery('(max-width: 640px)', false, { getInitialValueInEffect: false })
  const today = companyToday()
  const months = useMemo(() => rebuildMonths(today), [today])

  const [month, setMonth] = useState(() => defaultRebuildMonth(period, today))
  const [branch, setBranch] = useState<string>(branchId != null ? String(branchId) : 'all')
  const [preview, setPreview] = useState<RosterRebuildPreview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<RebuildFilter>('changed')
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [excuse, setExcuse] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [result, setResult] = useState<RosterRebuildResult | null>(null)
  const [retrying, setRetrying] = useState(false)
  /** The people whose days are open; the "All days" list starts closed (a month of 60 people is long). */
  const [open, setOpen] = useState<Record<string, boolean>>({})

  const branchName = (id: number) =>
    preview?.branches.find((b) => b.branchId === id)?.branchName ?? branches.find((b) => b.branchId === id)?.name ?? `#${id}`
  const shiftName = (id: number | null) => {
    if (id == null) return t('common.dash')
    return preview?.shifts.find((s) => s.shiftId === id)?.name ?? shiftNames.get(id) ?? `#${id}`
  }
  const rowText = (row: RowState) =>
    !row.exists
      ? t('attendance.rosterRebuild.state.none')
      : row.isRestDay
        ? t('attendance.rosterRebuild.state.rest')
        : shiftName(row.shiftId)

  async function loadPreview() {
    setLoading(true)
    setError(null)
    setPreview(null)
    setPicks({})
    setOpen({})
    try {
      const answer = await rosterRebuildService.preview({ month, branchId: branch === 'all' ? null : Number(branch) })
      setPreview(answer)
      setFilter(answer.summary.toConfirm > 0 ? 'confirm' : 'changed')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  async function commit() {
    if (!preview) return
    setCommitting(true)
    setError(null)
    try {
      const done = await rosterRebuildService.commit({
        month,
        branchId: branch === 'all' ? null : Number(branch),
        planHash: preview.summary.planHash,
        choices: choicesToSend(preview.days, picks),
        excuseLateEarly: excuse,
      })
      setResult(done)
      setConfirming(false)
      onDone()
    } catch (err) {
      // A conflict (the plan moved since the preview, a roster request waiting) is said in the page's language: the
      // server's English sentence read backwards in the Arabic drawer.
      const own = err instanceof ApiError ? commitErrorKey(err.status) : null
      setError(own ? t(own) : getErrorMessage(err))
      setConfirming(false)
      // The preview on screen is no longer the one to confirm. The sentence stays; "Show the preview" reads it again.
      if (err instanceof ApiError && err.status === 409) setPreview(null)
    } finally {
      setCommitting(false)
    }
  }

  async function retryFinish() {
    if (!result) return
    setRetrying(true)
    setError(null)
    try {
      setResult(await rosterRebuildService.finish(result.rebuildId))
      onDone()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setRetrying(false)
    }
  }

  const totals = useMemo(() => (preview ? countsOf(preview.days, picks) : null), [preview, picks])
  const blocked = preview ? blockingRequests(preview.branches) : []
  const noPunch = preview ? noPunchPeople(preview.employees) : []
  const approvedAgain = preview ? approvedAndChanging(preview.branches, preview.days, picks) : []
  const notRebuilt = preview ? notRebuiltFrom(month, preview.summary.toDate) : null
  const whereText =
    branch === 'all' ? t('attendance.rosterRebuild.allBranchesInSentence') : branchName(Number(branch))

  function setPick(day: RosterRebuildDay, value: string | null) {
    if (value == null) return
    setPicks((current) => ({ ...current, [dayKey(day)]: value }))
  }

  /** A punch's time, saying so when it falls on the next day (a night's out, or a night whose IN is missing). */
  const punchTime = (day: RosterRebuildDay, value: string | null) =>
    punchOnLaterDay(day.workDate, value)
      ? t('attendance.rosterRebuild.nextDay', { time: clock(value) })
      : clock(value)

  function dayLine(day: RosterRebuildDay) {
    const now = currentOf(day)
    const planned = plannedOf(day, picks)
    /* the count, then the first-last range on one line of its own: a narrow column wraps between them, not inside it */
    const punches =
      day.punchCount === 0 ? (
        t('attendance.rosterRebuild.punches', { count: 0 })
      ) : (
        <>
          {t('attendance.rosterRebuild.punches', { count: day.punchCount })} ·{' '}
          <span className="rebuild-punch-range">
            {punchTime(day, day.firstPunch)}
            {day.punchCount > 1 ? `–${punchTime(day, day.lastPunch)}` : ''}
          </span>
        </>
      )
    const shiftOption = (s: { shiftId: number; name: string; startTime: string; endTime: string }) => ({
      value: String(s.shiftId),
      label: `${s.name} (${clock(s.startTime)}–${clock(s.endTime)})`,
    })
    const choices = day.needsConfirm ? shiftChoices(preview?.shifts ?? [], day.branchId, day.newShiftId) : []
    const otherChoices = choices.filter((s) => s.source === OTHER)
    const options = day.needsConfirm
      ? [
          {
            group: t('attendance.rosterRebuild.pickGroup.branch'),
            items: [
              ...choices.filter((s) => s.source !== OTHER).map(shiftOption),
              { value: REST, label: t('attendance.rosterRebuild.state.rest') },
            ],
          },
          ...(otherChoices.length > 0
            ? [{ group: t('attendance.rosterRebuild.pickGroup.other'), items: otherChoices.map(shiftOption) }]
            : []),
        ]
      : []
    const changes = changesWith(day, picks)
    return (
      <div
        key={dayKey(day)}
        className={`rebuild-day${changes ? ' rebuild-day--changed' : ''}${day.leftAlone ? ' rebuild-day--alone' : ''}`}
      >
        <span className="rebuild-day-date">{formatDayLabel(day.workDate)}</span>
        <span className="rebuild-day-now">
          {isCompact && <span className="hint">{t('attendance.rosterRebuild.col.now')} </span>}
          {rowText(now)}
        </span>
        <span className="rebuild-day-punches hint">{punches}</span>
        <span className="rebuild-day-new">
          {isCompact && !day.needsConfirm && <span className="hint">{t('attendance.rosterRebuild.col.new')} </span>}
          {day.needsConfirm ? (
            <>
              <Select
                size="xs"
                aria-label={t('attendance.rosterRebuild.pickLabel', { day: formatDayLabel(day.workDate) })}
                data={options}
                value={pickOf(day, picks)}
                onChange={(value) => setPick(day, value)}
                allowDeselect={false}
                comboboxProps={{ withinPortal: true }}
              />
              {/* A night picked instead of the proposal: the next morning's punch will count with it once saved. */}
              {nightPicked(day, picks, preview?.shifts ?? []) && (
                <span className="hint rebuild-night-hint">{t('attendance.rosterRebuild.nightPick')}</span>
              )}
              {/* A day shift picked for a night whose IN is missing: its one punch, the next morning's, goes to the next day. */}
              {dayPickedForNight(day, picks, preview?.shifts ?? []) && (
                <span className="hint rebuild-night-hint">{t('attendance.rosterRebuild.dayPickNight')}</span>
              )}
              {/* A rest day picked for a day with a punch: the punch stays and leaves a missing punch to clear by hand. */}
              {restPickedWithPunch(day, picks) && (
                <span className="hint rebuild-night-hint">{t('attendance.rosterRebuild.restPick')}</span>
              )}
            </>
          ) : (
            <strong>{rowText(planned)}</strong>
          )}
        </span>
        <span className="rebuild-day-why">
          {t(`attendance.rosterRebuild.reason.${day.reason}`, {
            defaultValue: day.reason,
            time: day.prevNightOutPunch ? clock(day.prevNightOutPunch) : '',
          })}
        </span>
      </div>
    )
  }

  const people = useMemo(() => {
    if (!preview) return []
    return preview.employees.map((e) => {
      const days = daysOf(preview.days, e.employeeId, e.branchId)
      return { employee: e, days, counts: countsOf(days, picks), shown: visibleDays(days, filter, picks) }
    })
  }, [preview, picks, filter])
  const manyBranches = (preview?.branches.length ?? 0) > 1

  return (
    <>
      <Drawer
        opened={opened}
        onClose={onClose}
        position="right"
        size={isCompact ? '100%' : 900}
        title={<strong>{t('attendance.rosterRebuild.title')}</strong>}
      >
        {result ? (
          <div className="rebuild-done">
            <div className="alert alert--success" role="status">
              <strong>{t('attendance.rosterRebuild.done.title', { month: periodLabel(month) })}</strong>
              <ul>
                <li>{t('attendance.rosterRebuild.done.changed', { count: result.daysChanged })}</li>
                <li>
                  {result.branchesApproved > 0
                    ? t('attendance.rosterRebuild.done.approved', { count: result.branchesApproved })
                    : t('attendance.rosterRebuild.done.approvedNone')}
                </li>
                {result.finished && result.excuseLateEarly && (
                  <li>{t('attendance.rosterRebuild.done.excused', { count: result.anomaliesExcused })}</li>
                )}
                {result.finished && result.lateEarlyLeft > 0 && (
                  <li>{t('attendance.rosterRebuild.done.lateLeft', { count: result.lateEarlyLeft })}</li>
                )}
                {result.finished && <li>{t('attendance.rosterRebuild.done.missing', { count: result.missingPunchesLeft })}</li>}
              </ul>
            </div>
            {result.finished && (result.daysToCheck ?? 0) > 0 && (
              <div className="alert alert--warning" role="status">
                {t('attendance.rosterRebuild.done.toCheck', { count: result.daysToCheck ?? 0 })}
                {/* The shift of a day to confirm - chosen now, or kept from an earlier rebuild - can move a punch to the day
                    before or after, which the preview counted otherwise: those days are named too, and may need nothing. */}
                {choicesMayExplain(result) && <> {t('attendance.rosterRebuild.done.toCheckChoices')}</>}
                {/* Which days: each opens Daily attendance on that day for that person. */}
                {(result.daysToCheckList?.length ?? 0) > 0 && (
                  <ul className="rebuild-check-list">
                    {(result.daysToCheckList ?? []).map((d) => (
                      <li key={`${d.employeeId}|${d.workDate}`}>
                        <Link to={dailyAttendanceLink(d.workDate, d.employeeId)}>
                          {d.fullName} · {formatDayLabel(d.workDate)}
                        </Link>{' '}
                        <span className="hint">
                          {t('attendance.rosterRebuild.done.checkPunches', { plan: d.planPunches, saved: d.savedPunches })}
                          {d.prevNightOut && <> {t('attendance.rosterRebuild.done.checkPrevNight')}</>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {!result.finished && (
              <div className="alert alert--warning" role="alert">
                <p style={{ margin: 0 }}>{t('attendance.rosterRebuild.done.notFinished')}</p>
                {result.excuseLateEarly && (
                  <p style={{ margin: '4px 0 0' }}>
                    <strong>{t('attendance.rosterRebuild.done.notExcused')}</strong>
                  </p>
                )}
                <p style={{ margin: '4px 0 0' }}>{t('attendance.rosterRebuild.done.retryHint')}</p>
              </div>
            )}
            {error && (
              <div className="alert alert--error" role="alert">
                {error}
              </div>
            )}
            <div className="rebuild-confirm-actions">
              {!result.finished && (
                <Button onClick={() => void retryFinish()} disabled={retrying}>
                  {retrying ? t('attendance.rosterRebuild.done.retrying') : t('attendance.rosterRebuild.done.retry')}
                </Button>
              )}
              <Button variant={result.finished ? 'filled' : 'default'} onClick={onClose} disabled={retrying}>
                {t('common.close')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="hint" style={{ marginTop: 0 }}>
              {t('attendance.rosterRebuild.intro')}
            </p>
            <div className="rebuild-choose">
              <Select
                label={t('attendance.rosterRebuild.month')}
                data={months.map((m) => ({ value: m, label: periodLabel(m) }))}
                value={month}
                onChange={(v) => {
                  if (v) {
                    setMonth(v)
                    setPreview(null)
                  }
                }}
                allowDeselect={false}
                w={190}
              />
              <Select
                label={t('attendance.rosterRebuild.branch')}
                data={[
                  { value: 'all', label: t('attendance.rosterRebuild.allBranches') },
                  ...branches
                    .filter((b) => b.isActive || String(b.branchId) === branch)
                    .map((b) => ({ value: String(b.branchId), label: b.name })),
                ]}
                value={branch}
                onChange={(v) => {
                  if (v) {
                    setBranch(v)
                    setPreview(null)
                  }
                }}
                allowDeselect={false}
                w={220}
              />
              <Button onClick={() => void loadPreview()} disabled={loading} variant={preview ? 'default' : 'filled'}>
                {loading ? t('attendance.rosterRebuild.previewing') : t('attendance.rosterRebuild.preview')}
              </Button>
            </div>

            {error && (
              <div className="alert alert--error" role="alert">
                {error}
              </div>
            )}
            {loading && (
              <div className="page-loading">
                <Loader size="sm" />
              </div>
            )}

            {preview && totals && (
              <div className="rebuild-preview">
                <p className="rebuild-range">
                  {t('attendance.rosterRebuild.range', {
                    from: formatDayLabel(preview.summary.fromDate),
                    to: formatDayLabel(preview.summary.toDate),
                  })}
                </p>
                {notRebuilt && preview.days.length > 0 && (
                  <div className="alert alert--warning">
                    {t('attendance.rosterRebuild.notRebuilt', { from: formatDayLabel(notRebuilt) })}
                  </div>
                )}
                <div className="rebuild-totals">
                  <span className="badge badge--late">{t('attendance.rosterRebuild.summary.changed', { count: totals.changed })}</span>
                  <span className="badge badge--muted">
                    {t('attendance.rosterRebuild.summary.working', { count: totals.workingAfter })}
                  </span>
                  <span className="badge badge--muted">{t('attendance.rosterRebuild.summary.rest', { count: totals.restAfter })}</span>
                  {totals.toConfirm > 0 && (
                    <span className="badge badge--missing">
                      {t('attendance.rosterRebuild.summary.confirm', { count: totals.toConfirm })}
                    </span>
                  )}
                  {totals.absencesCleared > 0 && (
                    <span className="badge badge--on">
                      {t('attendance.rosterRebuild.summary.absences', { count: totals.absencesCleared })}
                    </span>
                  )}
                  <span className="badge badge--muted">
                    {t('attendance.rosterRebuild.summary.people', { count: preview.summary.employees })}
                  </span>
                </div>

                {/* Somebody with no punch all month has no day to check: named here whatever the filter shows. */}
                {noPunch.length > 0 && (
                  <div className="alert alert--warning">
                    {t('attendance.rosterRebuild.noPunch.people', {
                      count: noPunch.length,
                      names: noPunch.map((e) => e.fullName).join(t('common.listSeparator')),
                    })}
                  </div>
                )}
                {blocked.map((b) => (
                  <div key={b.branchId} className="alert alert--error" role="alert">
                    {t('attendance.rosterRebuild.blocked', { branch: b.branchName, id: b.openRequestId })}{' '}
                    <Link to={`/requests/${b.openRequestId}`}>{t('attendance.rosterRebuild.viewRequest')}</Link>
                  </div>
                ))}
                {preview.summary.payrollRunStatus && (
                  <div className="alert alert--warning">
                    {t('attendance.rosterRebuild.payroll', {
                      status: t(`attendance.rosterRebuild.payrollStatus.${preview.summary.payrollRunStatus}`, {
                        defaultValue: preview.summary.payrollRunStatus,
                      }),
                    })}
                  </div>
                )}
                {approvedAgain.length > 0 && (
                  <div className="alert alert--warning">{t('attendance.rosterRebuild.approvedAlready')}</div>
                )}
                {/* The shifts a day may be given, per branch, and where each came from. A list that is not all the
                    branch's staffing requirements may lack a shift people really worked: that shift is never given. */}
                {preview.branches.map((b) => {
                  const own = branchShifts(preview.shifts, b.branchId)
                  if (own.length === 0) return null
                  const list = own
                    .map((s) => `${s.name} (${t(`attendance.rosterRebuild.source.${s.source}`, { defaultValue: s.source })})`)
                    .join(t('common.listSeparator'))
                  return shiftListToCheck(preview.shifts, b.branchId) ? (
                    <div key={`shifts-${b.branchId}`} className="alert alert--warning">
                      <p style={{ margin: 0 }}>{t('attendance.rosterRebuild.shiftList', { branch: b.branchName, list })}</p>
                      <p style={{ margin: '4px 0 0' }}>{t('attendance.rosterRebuild.shiftListCheck')}</p>
                    </div>
                  ) : (
                    <p key={`shifts-${b.branchId}`} className="hint rebuild-shift-list">
                      {t('attendance.rosterRebuild.shiftList', { branch: b.branchName, list })}
                    </p>
                  )
                })}
                {preview.days.length === 0 && <p className="hint">{t('attendance.rosterRebuild.nobody')}</p>}
                {preview.days.length > 0 && totals.changed === 0 && totals.toConfirm === 0 && (
                  <p className="hint">{t('attendance.rosterRebuild.summary.nothing')}</p>
                )}

                {preview.days.length > 0 && (
                  <SegmentedControl
                    className="rebuild-filter"
                    value={filter}
                    onChange={(v) => setFilter(v as RebuildFilter)}
                    data={[
                      { value: 'changed', label: t('attendance.rosterRebuild.filter.changed', { count: totals.changed }) },
                      { value: 'confirm', label: t('attendance.rosterRebuild.filter.confirm', { count: totals.toConfirm }) },
                      { value: 'all', label: t('attendance.rosterRebuild.filter.all') },
                    ]}
                    fullWidth={isCompact}
                  />
                )}

                {!isCompact && preview.days.length > 0 && (
                  <div className="rebuild-day rebuild-day--head" aria-hidden="true">
                    <span>{t('attendance.rosterRebuild.col.day')}</span>
                    <span>{t('attendance.rosterRebuild.col.now')}</span>
                    <span>{t('attendance.rosterRebuild.col.punches')}</span>
                    <span>{t('attendance.rosterRebuild.col.new')}</span>
                    <span>{t('attendance.rosterRebuild.col.why')}</span>
                  </div>
                )}

                {people
                  .filter((p) => filter === 'all' || p.shown.length > 0)
                  .map(({ employee, counts, shown }) => {
                    const key = `${employee.employeeId}-${employee.branchId}`
                    const isOpen = open[key] ?? filter !== 'all'
                    const noPunch = noPunchAllMonth(employee)
                    return (
                      <section key={key} className="rebuild-person">
                        <button
                          type="button"
                          className="rebuild-person-head"
                          onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}
                          aria-expanded={isOpen}
                        >
                          <span className="rebuild-person-name">
                            {employee.fullName}
                            {manyBranches && <span className="hint"> · {branchName(employee.branchId)}</span>}
                            {noPunch && (
                              <span className="badge badge--missing rebuild-nopunch">{t('attendance.rosterRebuild.noPunch.badge')}</span>
                            )}
                          </span>
                          <span className="rebuild-person-facts hint">
                            {t('attendance.rosterRebuild.person.line', {
                              wb: counts.workingBefore,
                              wa: counts.workingAfter,
                              rb: counts.restBefore,
                              ra: counts.restAfter,
                            })}
                            {' · '}
                            {t('attendance.rosterRebuild.person.changes', { count: counts.changed })}
                            {counts.toConfirm > 0 && <> · {t('attendance.rosterRebuild.person.confirm', { count: counts.toConfirm })}</>}
                            {counts.absencesCleared > 0 && (
                              <> · {t('attendance.rosterRebuild.person.absences', { count: counts.absencesCleared })}</>
                            )}
                          </span>
                          {isOpen ? <IconChevronUp size={16} aria-hidden="true" /> : <IconChevronDown size={16} aria-hidden="true" />}
                        </button>
                        {noPunch && <p className="hint rebuild-nopunch-text">{t('attendance.rosterRebuild.noPunch.text')}</p>}
                        {isOpen && (
                          <div className="rebuild-days">
                            {shown.length === 0 ? (
                              <p className="hint">{t('attendance.rosterRebuild.empty')}</p>
                            ) : (
                              shown.map((d) => dayLine(d))
                            )}
                          </div>
                        )}
                      </section>
                    )
                  })}

                <div className="rebuild-footer">
                  <Checkbox
                    checked={excuse}
                    onChange={(e) => {
                      const checked = e.currentTarget.checked
                      setExcuse(checked)
                    }}
                    label={t('attendance.rosterRebuild.excuse')}
                    description={t('attendance.rosterRebuild.excuseHint')}
                  />
                  <Button
                    leftSection={<IconCalendarCheck size={16} />}
                    onClick={() => setConfirming(true)}
                    disabled={committing || blocked.length > 0 || preview.days.length === 0}
                  >
                    {t('attendance.rosterRebuild.commit')}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Drawer>

      <Modal
        opened={confirming}
        onClose={() => (committing ? undefined : setConfirming(false))}
        title={<strong>{t('attendance.rosterRebuild.confirm.title', { month: periodLabel(month) })}</strong>}
        centered
      >
        <p>{t('attendance.rosterRebuild.confirm.body', { count: totals?.changed ?? 0, branch: whereText })}</p>
        <p className="hint">
          {excuse ? t('attendance.rosterRebuild.confirm.excuse') : t('attendance.rosterRebuild.confirm.noExcuse')}
        </p>
        <div className="rebuild-confirm-actions">
          <Button variant="default" onClick={() => setConfirming(false)} disabled={committing}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void commit()} disabled={committing}>
            {committing ? t('attendance.rosterRebuild.confirm.running') : t('attendance.rosterRebuild.confirm.go')}
          </Button>
        </div>
      </Modal>
    </>
  )
}
