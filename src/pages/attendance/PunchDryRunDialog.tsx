import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Loader, Select, Table } from '@mantine/core'
import { MonthPickerInput } from '@mantine/dates'
import { Modal } from '../../components/dialogs'
import { attendanceService } from '../../services/attendanceService'
import type { PunchAutoDryRun } from '../../types/attendance'
import type { Branch } from '../../types/hr'
import { formatDayLabel, periodRange } from './attendanceFormat'
import { PREVIEW_FIELDS, autoReasonWords, previewCells, punchTimeWords } from './punchPlacement'
import { previewFormat, punchRefusal, punchWords } from './punchWords'

/**
 * "CHECK A MONTH BEFORE SWITCHING ON" (script 131, DESIGN §6.7; ATTENDANCE_MANAGE).
 *
 * The automatic placement of punches is off until Settings → Attendance → "Place and check punches automatically from"
 * is filled in. Before that, the owner reads here what it would do over a month: every punch it would move (with its
 * reason), and every day whose figures would change or that would carry a check, before and after. The server runs the
 * rule inside a transaction it rolls back - nothing is saved, and nothing tells another screen.
 */
export function PunchDryRunDialog({
  branches,
  initialMonth,
  initialBranchId,
  onClose,
}: {
  branches: Branch[]
  /** 'yyyy-MM' */
  initialMonth: string
  initialBranchId: number | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const w = useMemo(() => punchWords(t), [t])
  const format = useMemo(() => previewFormat(t), [t])
  const [month, setMonth] = useState(initialMonth)
  const [branchId, setBranchId] = useState<number | null>(initialBranchId)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PunchAutoDryRun | null>(null)

  async function run() {
    const range = periodRange(month)
    setRunning(true)
    setError(null)
    try {
      setResult(await attendanceService.punchAutoDryRun({ from: range.from, to: range.to, branchId }))
    } catch (err) {
      setResult(null)
      setError(punchRefusal(err, t))
    } finally {
      setRunning(false)
    }
  }

  return (
    <Modal opened onClose={() => !running && onClose()} title={t('attendance.punchDryRun.title')} size={1000} centered>
      <p className="hint" style={{ marginTop: 0 }}>{t('attendance.punchDryRun.intro')}</p>
      <Group align="flex-end" gap="sm" wrap="wrap">
        <MonthPickerInput
          label={t('attendance.punchDryRun.month')}
          value={/^\d{4}-\d{2}$/.test(month) ? `${month}-01` : null}
          onChange={(value) => value && setMonth(value.slice(0, 7))}
          valueFormat="MM/YYYY"
          w={160}
          disabled={running}
        />
        <Select
          label={t('attendance.punchDryRun.branch')}
          data={branches.filter((b) => b.isActive).map((b) => ({ value: String(b.branchId), label: b.name }))}
          value={branchId != null ? String(branchId) : null}
          placeholder={t('attendance.punchDryRun.allBranches')}
          onChange={(v) => setBranchId(v != null ? Number(v) : null)}
          clearable
          w={220}
          disabled={running}
        />
        <Button onClick={() => void run()} loading={running}>
          {t('attendance.punchDryRun.run')}
        </Button>
      </Group>

      {error && (
        <div className="alert alert--error" role="alert" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}
      {running && (
        <div className="page-loading">
          <Loader size={32} />
        </div>
      )}

      {result && !running && (
        <div style={{ marginTop: 14 }}>
          <p className="hint" style={{ marginTop: 0 }}>
            {result.autoFrom ? t('attendance.punchDryRun.autoOn', { date: formatDayLabel(result.autoFrom) }) : t('attendance.punchDryRun.autoOff')}{' '}
            {t('attendance.punchDryRun.summary', { people: result.people, moves: result.moves.length, days: result.days.length })}
          </p>

          {result.moves.length === 0 && result.days.length === 0 ? (
            <div className="empty-hint">{t('attendance.punchDryRun.none')}</div>
          ) : (
            <>
              {result.moves.length > 0 && (
                <>
                  <p className="day-actions-title">{t('attendance.punchDryRun.moves')}</p>
                  <div className="table-scroll">
                    <Table className="preview-table" striped>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('attendance.punchDryRun.col.person')}</Table.Th>
                          <Table.Th>{t('attendance.punchDryRun.col.punch')}</Table.Th>
                          <Table.Th>{t('attendance.punchDryRun.col.from')}</Table.Th>
                          <Table.Th>{t('attendance.punchDryRun.col.to')}</Table.Th>
                          <Table.Th>{t('attendance.punchDryRun.col.why')}</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {result.moves.map((m) => (
                          <Table.Tr key={`${m.employeeId}|${m.rawLogId}`}>
                            <Table.Td>
                              {m.fullName}
                              {m.branchName && <div className="hint" style={{ margin: 0 }}>{m.branchName}</div>}
                            </Table.Td>
                            <Table.Td className="preview-day">{punchTimeWords(m.punchTimeUtc, m.toWorkDate, w)}</Table.Td>
                            <Table.Td>{w.day(m.fromWorkDate)}</Table.Td>
                            <Table.Td>{w.day(m.toWorkDate)}</Table.Td>
                            <Table.Td title={m.reason ?? undefined}>{moveReason(m, w)}</Table.Td>
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  </div>
                </>
              )}

              {result.days.length > 0 && (
                <>
                  <p className="day-actions-title" style={{ marginTop: 16 }}>{t('attendance.punchDryRun.days')}</p>
                  <div className="table-scroll">
                    <Table className="preview-table" striped>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('attendance.punchDryRun.col.person')}</Table.Th>
                          <Table.Th />
                          {PREVIEW_FIELDS.map((field) => (
                            <Table.Th key={field}>{t(`attendance.punches.preview.field.${field}`)}</Table.Th>
                          ))}
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {result.days.map((change) => {
                          const reasons = change.after?.checkReasons ?? []
                          return (
                            <Table.Tr key={`${change.employeeId}|${change.workDate}`}>
                              <Table.Td>{change.fullName}</Table.Td>
                              <Table.Td className="preview-day">
                                {w.day(change.workDate)}
                                {reasons.length > 0 && (
                                  <div className="badge badge--check" style={{ whiteSpace: 'normal' }}>
                                    {t('attendance.punchDryRun.checks', {
                                      reasons: reasons.map((r) => t(`attendance.punchDryRun.reason.${r}`)).join(', '),
                                    })}
                                  </div>
                                )}
                              </Table.Td>
                              {previewCells(change, format).map((cell) => (
                                <Table.Td key={cell.field}>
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
                </>
              )}
            </>
          )}
        </div>
      )}

      <div className="form-actions">
        <Button variant="default" onClick={onClose} disabled={running}>
          {t('common.close')}
        </Button>
      </div>
    </Modal>
  )
}

/** A move's reason: the rule's words from its code (the punches around it are not in this answer: the short forms; the
    server's own sentence, with its times, is the cell's tooltip). */
function moveReason(m: PunchAutoDryRun['moves'][number], w: ReturnType<typeof punchWords>): string {
  // A placement the run takes away has no code: the punch counts where it would without it.
  if (!m.reasonCode && !m.role) return w.t('attendance.punches.reason.removed', { day: w.shortDay(m.toWorkDate) })
  return autoReasonWords(
    {
      rawLogId: m.rawLogId, punchTimeUtc: m.punchTimeUtc, punchType: 0, source: '', deviceId: null, deviceName: null, serialNumber: null,
      countsOn: m.toWorkDate, readAs: m.role === 'IN' || m.role === 'OUT' ? m.role : null, notCounted: null, forcedBy: 'Placement',
      placement: { source: 'Auto', workDate: m.toWorkDate, role: m.role, reasonCode: m.reasonCode, reason: m.reason, byUserId: null, byName: null, atUtc: '' },
    },
    [],
    w,
  )
}
