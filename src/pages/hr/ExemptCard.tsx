import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, Loader, Table, Textarea } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Modal } from '../../components/dialogs'
import { employeesService } from '../../services/hrService'
import { getErrorMessage } from '../../api/errorMessage'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { currentLocale } from '../../i18n'
import { fmtDateTime } from './hrFormat'
import { exemptCountLines } from './exemptRules'
import type { EmployeeExemptChange } from '../../types/hr'

/** The longest note the change log keeps (hr.EMPLOYEE_EXEMPT_LOG.Note); the API refuses a longer one. */
const NOTE_MAX = 400

/**
 * "NO SALARY, ATTENDANCE OR ROSTER" on the employee's page (script 124). Meant for the owner, who keeps his employee
 * record (approvals, the branch manager post, the org chart) but has no payslip, no attendance and no roster. A holder
 * of EMP_EXEMPT_SET (Owner and Admin, or a role given it) sees the checkbox and every change; anybody else sees the
 * card only while it is on, read-only, so they know why the person has no roster or payslip (the page decides, with
 * exemptCardMode). Turning it on removes what is not paid yet, so it always asks first.
 */
export function ExemptCard({
  employeeId,
  fullName,
  isExempt,
  onChanged,
}: {
  employeeId: number
  fullName: string
  isExempt: boolean
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const canSet = hasPermission(PERMISSION.EMP_EXEMPT_SET)

  const [history, setHistory] = useState<EmployeeExemptChange[] | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  /** The value the person asked for, waiting for the confirmation; null = no dialog. */
  const [asking, setAsking] = useState<boolean | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  /** Bumped after every change made here, so the list is read again. */
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const rows = await employeesService.getExemptHistory(employeeId)
        if (!cancelled) {
          setHistory(rows)
          setHistoryError(null)
        }
      } catch (err) {
        if (!cancelled) setHistoryError(getErrorMessage(err, t('hr.exempt.historyLoadFailed')))
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [employeeId, isExempt, version, t])

  function ask(next: boolean) {
    setNote('')
    setAsking(next)
  }

  async function confirm() {
    if (asking == null) return
    setBusy(true)
    try {
      const result = await employeesService.setExempt(employeeId, asking, note)
      const lines = exemptCountLines(result).map((l) => t(`hr.exempt.${l.key}`, { count: l.count }))
      const head = !result.changed
        ? t('hr.exempt.unchanged')
        : t(result.isExempt ? 'hr.exempt.savedOn' : 'hr.exempt.savedOff', { name: fullName })
      notifications.show({ message: [head, ...lines].join(' '), color: 'green', autoClose: lines.length > 0 ? 9000 : 3000 })
      setAsking(null)
      onChanged()
      setVersion((v) => v + 1)
    } catch (err) {
      notifications.show({ message: getErrorMessage(err, t('hr.exempt.failed')), color: 'red', autoClose: 6000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <Checkbox
        checked={isExempt}
        disabled={!canSet || busy}
        onChange={(event) => {
          // Read the value now: the event is gone by the time React runs anything later (trap 5).
          const next = event.currentTarget.checked
          ask(next)
        }}
        label={<strong>{t('hr.exempt.label')}</strong>}
        description={canSet ? t('hr.exempt.hint') : `${t('hr.exempt.hint')} ${t('hr.exempt.noPermission')}`}
      />

      <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>{t('hr.exempt.historyTitle')}</h3>
      {historyError ? (
        <p className="error-text">{historyError}</p>
      ) : history == null ? (
        <Loader size="sm" />
      ) : history.length === 0 ? (
        <p className="hint">{t('hr.exempt.historyEmpty')}</p>
      ) : (
        <Table.ScrollContainer minWidth={560}>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('hr.exempt.cols.when')}</Table.Th>
                <Table.Th>{t('hr.exempt.cols.change')}</Table.Th>
                <Table.Th>{t('hr.exempt.cols.by')}</Table.Th>
                <Table.Th>{t('hr.exempt.cols.note')}</Table.Th>
                <Table.Th>{t('hr.exempt.cols.removed')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {history.map((h) => (
                <Table.Tr key={h.exemptLogId}>
                  <Table.Td>{fmtDateTime(h.changedAtUtc, currentLocale())}</Table.Td>
                  <Table.Td>{t(h.isExempt ? 'hr.exempt.historyOn' : 'hr.exempt.historyOff')}</Table.Td>
                  <Table.Td>{h.changedByName ?? t('hr.exempt.historySystem')}</Table.Td>
                  <Table.Td>{h.note ?? ''}</Table.Td>
                  <Table.Td>
                    {h.isExempt
                      ? [
                          t('hr.exempt.removedLine', { roster: h.rosterDaysRemoved, days: h.attendanceDaysRemoved, payslips: h.payslipsRemoved }),
                          h.requestsClosed > 0 ? t('hr.exempt.removedLineRequests', { requests: h.requestsClosed }) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : '—'}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}

      <Modal
        opened={asking != null}
        onClose={() => (busy ? undefined : setAsking(null))}
        title={t(asking ? 'hr.exempt.confirmOnTitle' : 'hr.exempt.confirmOffTitle')}
        size={480}
        centered
      >
        <p style={{ marginTop: 0 }}>{t(asking ? 'hr.exempt.confirmOnBody' : 'hr.exempt.confirmOffBody', { name: fullName })}</p>
        <Textarea
          label={t('hr.exempt.note')}
          value={note}
          maxLength={NOTE_MAX}
          autosize
          minRows={2}
          onChange={(event) => {
            const value = event.currentTarget.value
            setNote(value)
          }}
        />
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={() => setAsking(null)} disabled={busy}>
            {t('hr.exempt.cancel')}
          </Button>
          <Button color={asking ? 'red' : undefined} onClick={() => void confirm()} loading={busy}>
            {t(asking ? 'hr.exempt.turnOn' : 'hr.exempt.turnOff')}
          </Button>
        </Group>
      </Modal>
    </div>
  )
}
