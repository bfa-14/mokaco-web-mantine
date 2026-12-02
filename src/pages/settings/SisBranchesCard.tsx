import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Loader, Select } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { getErrorMessage } from '../../api/errorMessage'
import { Modal } from '../../components/dialogs'
import { sisBranchesService } from '../../services/sisService'
import type { SisBranchesView, SisHrmsBranch } from '../../types/sis'
import { sisSay } from '../payroll/sisServerWords'
import {
  sisBranchChoices,
  sisBranchLabel,
  sisBranchesChanged,
  sisBranchesPayload,
  sisIsProposal,
  sisMatchedNames,
  sisMissingLabels,
  sisNoBranchPick,
  sisPickOf,
  sisUnmatchedWithStaff,
  type SisBranchWords,
  type SisPicks,
} from './sisBranchRules'
import { SettingRow, SettingRows, SettingsCard } from './SettingsCard'
import '../bookings/payments.css'

/**
 * SETTINGS > SIS LINK > BRANCHES (script 133, SIS_LINK_ADMIN): every HRMS branch beside the SIS branch its payroll goes
 * to. SIS's branches are read from SIS when the card opens (GET /api/branches, SIS's Branches.View; without it only the
 * SIS user's own branches, said so). A branch not matched yet starts on SIS's proposal (same name or code), saved only
 * by "Save"; SIS's head office can be chosen ("Head office"). An HRMS branch left empty is not matched, and its payroll
 * is not sent. "Employees with no branch go to" is chosen here too. "Bring the branches from SIS" creates, after a
 * confirmation that lists them, the HRMS branches SIS has and HRMS lacks, and matches them. Nothing here changes SIS.
 */
export function SisBranchesCard({ onChanged }: { onChanged: () => void }) {
  const { t } = useTranslation()
  const [view, setView] = useState<SisBranchesView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(true)
  const [again, setAgain] = useState(0)
  const [picks, setPicks] = useState<SisPicks>({})
  const [noBranchPick, setNoBranchPick] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState<'save' | 'bring' | null>(null)
  const [bringOpen, setBringOpen] = useState(false)

  useEffect(() => {
    let stale = false
    sisBranchesService
      .get()
      .then((answer) => {
        if (stale) return
        setView(answer)
        setError(null)
      })
      .catch((err) => {
        if (!stale) setError(sisSay(getErrorMessage(err), t))
      })
      .finally(() => {
        if (!stale) setReading(false)
      })
    return () => {
      stale = true
    }
  }, [again, t])

  const readAgain = useCallback(() => {
    setReading(true)
    setAgain((n) => n + 1)
  }, [])

  const words: SisBranchWords = useMemo(
    () => ({
      headOffice: t('sis.branches.headOffice'),
      inactive: (label: string) => t('sis.branches.inactiveInSis', { name: label }),
      notFound: (label: string) => t('sis.branches.notFoundInSis', { name: label }),
    }),
    [t],
  )

  async function save() {
    if (!view) return
    setBusy('save')
    setError(null)
    try {
      const answer = await sisBranchesService.save(sisBranchesPayload(view, picks, noBranchPick))
      notifications.show({ message: sisSay(answer.message, t), color: 'green' })
      setPicks({})
      setNoBranchPick(undefined)
      readAgain()
      onChanged()
    } catch (err) {
      setError(sisSay(getErrorMessage(err), t))
    } finally {
      setBusy(null)
    }
  }

  async function bring() {
    setBusy('bring')
    setError(null)
    try {
      const answer = await sisBranchesService.bring()
      notifications.show({ message: sisSay(answer.message, t), color: answer.created.length > 0 ? 'green' : 'gray' })
      setBringOpen(false)
      readAgain()   // the choices made and not saved stay as they are
      onChanged()
    } catch (err) {
      setError(sisSay(getErrorMessage(err), t))
      setBringOpen(false)
    } finally {
      setBusy(null)
    }
  }

  const head = (
    <Button variant="light" size="xs" onClick={readAgain} loading={reading && view != null}>
      {t('sis.branches.readAgain')}
    </Button>
  )

  if (!view) {
    return (
      <SettingsCard title={t('sis.branches.title')} description={t('sis.branches.description')} headExtra={head}>
        {error ? (
          <div className="alert alert--error" role="alert" dir="auto">
            {error}
          </div>
        ) : (
          <Loader size={24} />
        )}
      </SettingsCard>
    )
  }

  const choices = sisBranchChoices(view, words)
  const changed = sisBranchesChanged(view, picks, noBranchPick)
  const unmatched = sisUnmatchedWithStaff(view, picks)
  const matchedTo = sisMatchedNames(view, picks)
  const noBranchValue = sisNoBranchPick(view, noBranchPick)
  const missing = sisMissingLabels(view)
  const proposals = view.hrmsBranches.filter((b) => sisIsProposal(b, picks)).length
  const sisRead = view.sisSource != null

  function hintOf(branch: SisHrmsBranch): string {
    const parts = [t('sis.branches.people', { count: branch.employeeCount })]
    const pick = sisPickOf(branch, picks)
    if (sisIsProposal(branch, picks)) parts.push(t(branch.proposed!.by === 'code' ? 'sis.branches.proposedCode' : 'sis.branches.proposedName'))
    else if (pick == null) parts.push(branch.employeeCount > 0 ? t('sis.branches.notMatchedSent') : t('sis.branches.notMatched'))
    else if (branch.match && pick === String(branch.match.sisBranchId) && branch.match.foundInSis === false) parts.push(t('sis.branches.goneFromSis'))
    return parts.join(' · ')
  }

  return (
    <SettingsCard title={t('sis.branches.title')} description={t('sis.branches.description')} headExtra={head}>
      {view.sisProblem && (
        <div className="alert alert--warning gw-check" dir="auto">
          {t('sis.branches.notRead', { reason: sisSay(view.sisProblem, t) })}
        </div>
      )}
      {view.sisNote && (
        <div className="alert alert--warning gw-check" dir="auto">
          {sisSay(view.sisNote, t)}
        </div>
      )}
      {sisRead && (
        <p className="sis-note">
          {view.company ? t('sis.branches.readFrom', { company: `\u2068${view.company}\u2069`, count: view.sisBranches.length }) : t('sis.branches.readCount', { count: view.sisBranches.length })}
        </p>
      )}
      {proposals > 0 && <div className="alert alert--success gw-check">{t('sis.branches.proposals', { count: proposals })}</div>}

      <SettingRows>
        {view.hrmsBranches.map((branch) => (
          <SettingRow
            key={branch.branchId}
            label={branch.isActive ? branch.name : t('sis.branches.inactiveHrms', { name: branch.name })}
            hint={hintOf(branch)}
            control={
              <Select
                data={choices}
                value={sisPickOf(branch, picks)}
                onChange={(next) => setPicks((current) => ({ ...current, [branch.branchId]: next }))}
                placeholder={t('sis.branches.notMatchedPlaceholder')}
                clearable
                searchable
                w={{ base: '100%', xs: 300 }}
                aria-label={t('sis.branches.sisBranchOf', { name: branch.name })}
              />
            }
          />
        ))}
        <SettingRow
          label={t('sis.branches.noBranch')}
          hint={
            view.employeesWithoutBranch > 0
              ? t('sis.branches.noBranchPeople', { count: view.employeesWithoutBranch })
              : t('sis.branches.noBranchNone')
          }
          control={
            <Select
              data={choices}
              value={noBranchValue}
              onChange={(next) => setNoBranchPick(next)}
              placeholder={t('sis.branches.notChosen')}
              clearable
              searchable
              w={{ base: '100%', xs: 300 }}
              aria-label={t('sis.branches.noBranch')}
            />
          }
        />
      </SettingRows>

      {unmatched.length > 0 && (
        <div className="alert alert--warning gw-check">
          {t('sis.branches.unmatchedWarn', { count: unmatched.length })}
          <ul className="sis-problems">
            {unmatched.map((b) => (
              <li key={b.branchId}>
                <bdi>{b.name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      )}
      {view.employeesWithoutBranch > 0 && noBranchValue == null && (
        <div className="alert alert--warning gw-check">{t('sis.branches.noBranchWarn', { count: view.employeesWithoutBranch })}</div>
      )}

      {error && (
        <div className="alert alert--error gw-check" role="alert" dir="auto">
          {error}
        </div>
      )}
      <div className="gw-buttons">
        <Button onClick={() => void save()} loading={busy === 'save'} disabled={!changed || busy != null}>
          {t('sis.branches.save')}
        </Button>
        <Button variant="default" onClick={() => setBringOpen(true)} disabled={!sisRead || missing.length === 0 || busy != null}>
          {t('sis.branches.bring')}
        </Button>
      </div>
      {sisRead && missing.length === 0 && <p className="sis-note">{t('sis.branches.nothingToBring')}</p>}

      {sisRead && view.sisBranches.length > 0 && (
        <div className="sis-side">
          <div className="sis-side-title">{t('sis.branches.sisSide')}</div>
          <ul className="gw-history">
            {view.sisBranches.map((b) => {
              const names = matchedTo.get(b.id) ?? []
              return (
                <li key={b.id} className="sis-side-row">
                  <span dir="auto">{sisBranchLabel(b, words)}</span>
                  {!b.isActive && <span className="pay-tag pay-tag--plain">{t('sis.branches.inactiveTag')}</span>}
                  <span className="pay-sub" dir="auto">
                    {names.length > 0 ? t('sis.branches.hrmsList', { names: names.join(', ') }) : t('sis.branches.noHrms')}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <Modal opened={bringOpen} onClose={() => setBringOpen(false)} title={t('sis.branches.bringTitle')} centered>
        <p>{t('sis.branches.bringBody', { count: missing.length })}</p>
        <ul className="sis-problems">
          {missing.map((label) => (
            <li key={label}>
              <bdi>{label}</bdi>
            </li>
          ))}
        </ul>
        <p className="sis-note">{t('sis.branches.bringNote')}</p>
        <div className="pay-refund-actions">
          <Button variant="default" onClick={() => setBringOpen(false)} disabled={busy != null}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void bring()} loading={busy === 'bring'}>
            {t('sis.branches.bringConfirm', { count: missing.length })}
          </Button>
        </div>
      </Modal>
    </SettingsCard>
  )
}
