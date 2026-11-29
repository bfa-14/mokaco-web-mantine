import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Loader, Tabs } from '@mantine/core'
import { IconChevronLeft, IconChevronRight, IconPencil } from '@tabler/icons-react'
import { employeesService } from '../../services/hrService'
import { getErrorMessage } from '../../api/errorMessage'
import { EmployeeFormPopup } from './EmployeeFormPopup'
import { SalaryComponentsTab } from './SalaryComponentsTab'
import { LeaveTab } from './LeaveTab'
import { DocumentsTab } from './DocumentsTab'
import { BranchHistoryTab } from './BranchHistoryTab'
import { ExemptCard } from './ExemptCard'
import { exemptCardMode } from './exemptRules'
import type { EmployeeProfile } from '../../types/hr'
import { chevronBack } from '../../i18n/physical'
import { useAuth } from '../../auth/useAuth'
import { PERMISSION } from '../../auth/routeAccess'
import { fmtDay } from './hrFormat'

/**
 * The direction-aware "back" chevron. chevronBack() still speaks DevExtreme's icon vocabulary
 * ('chevronleft' / 'chevronright'), mapped here to the Tabler glyphs.
 */
function BackChevron() {
  return chevronBack() === 'chevronleft' ? (
    <IconChevronLeft size={16} />
  ) : (
    <IconChevronRight size={16} />
  )
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="detail">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{value || '—'}</span>
    </div>
  )
}

export default function EmployeeProfilePage() {
  const { id } = useParams()
  const employeeId = Number(id)
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  // Salaries are HR's and payroll's (QA3): the API answers 403 to anyone else, so the tab is not offered.
  const canSeeSalary = hasPermission('EMP_VIEW_ALL') || hasPermission('PAYROLL_VIEW')
  // EMP_VIEW opens the profile; editing it is EMP_EDIT, which the API checks (QA3 WEB-14) — so no
  // Edit button that could only end in a 403.
  const canEdit = hasPermission(PERMISSION.EMP_EDIT)
  /** Script 124: the setting's card - only for its permission's holders, or read-only while it is on. */
  const canSetExempt = hasPermission(PERMISSION.EMP_EXEMPT_SET)

  const [profile, setProfile] = useState<EmployeeProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editVisible, setEditVisible] = useState(false)
  /** Bumped on every save: an edit may have been a transfer, and the history tab must not show the list from before it. */
  const [savedCount, setSavedCount] = useState(0)

  async function reload() {
    setProfile(await employeesService.getProfile(employeeId))
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const data = await employeesService.getProfile(employeeId)
        if (!cancelled) {
          setProfile(data)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [employeeId])

  if (loading) {
    return (
      <div className="page-loading">
        <Loader size={40} />
      </div>
    )
  }

  if (error || !profile) {
    return (
      <div>
        <Button
          variant="subtle"
          leftSection={<BackChevron />}
          onClick={() => navigate('/hr/employees')}
        >
          {t('hr.profile.back')}
        </Button>
        <div className="alert alert--error" role="alert" style={{ marginTop: 12 }}>
          {error ?? t('hr.profile.notFound')}
        </div>
      </div>
    )
  }

  const terminated = Boolean(profile.terminationDate)

  return (
    <div>
      <Button
        variant="subtle"
        leftSection={<BackChevron />}
        onClick={() => navigate('/hr/employees')}
      >
        {t('hr.profile.backToList')}
      </Button>

      <div className="profile-head">
        <div className="profile-avatar">
          {profile.fullName
            .split(' ')
            .map((p) => p[0])
            .slice(0, 2)
            .join('')
            .toUpperCase()}
        </div>
        <div className="profile-head-main">
          <h1 className="page-title" style={{ marginBottom: 2 }}>
            {profile.fullName}
          </h1>
          <p className="profile-subline">
            {profile.positionTitle} · {profile.departmentName} · {profile.branchName}
          </p>
        </div>
        <div className="profile-head-side">
          <span className={terminated ? 'badge badge--off' : 'badge badge--on'}>
            {terminated ? t('hr.employees.terminated') : t('hr.employees.active')}
          </span>
          {profile.isExempt && (
            <span className="badge badge--muted" title={t('hr.exempt.label')}>
              {t('hr.exempt.badge')}
            </span>
          )}
          {canEdit && (
            <Button leftSection={<IconPencil size={16} />} onClick={() => setEditVisible(true)}>
              {t('common.edit')}
            </Button>
          )}
        </div>
      </div>

      {/* PORT NOTE: DX TabPanel deferRendering → Mantine Tabs with keepMounted={false}, so a tab's
          content still mounts (and fetches) only when first shown; swipeEnabled has no equivalent. */}
      <Tabs defaultValue="overview" keepMounted={false} className="profile-tabs">
        <Tabs.List>
          <Tabs.Tab value="overview">{t('hr.profile.tab.overview')}</Tabs.Tab>
          {canSeeSalary && <Tabs.Tab value="salary">{t('hr.profile.tab.salary')}</Tabs.Tab>}
          <Tabs.Tab value="leave">{t('hr.profile.tab.leave')}</Tabs.Tab>
          <Tabs.Tab value="documents">{t('hr.profile.tab.documents')}</Tabs.Tab>
          <Tabs.Tab value="branches">{t('hr.branchHistory.tab')}</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="overview">
          <div className="card" style={{ marginTop: 16 }}>
            <div className="detail-grid">
              <Detail label={t('hr.profile.field.employeeId')} value={profile.employeeId} />
              <Detail label={t('hr.profile.field.nationalId')} value={profile.nationalId} />
              <Detail label={t('hr.profile.field.nssfNumber')} value={profile.nssfNumber} />
              <Detail label={t('hr.employee.email')} value={profile.email} />
              <Detail label={t('hr.employee.phoneNumber')} value={profile.phoneNumber} />
              <Detail
                label={t('hr.employee.preferredLanguage')}
                value={profile.preferredLanguage === 'ar' ? 'العربية' : 'English'}
              />
              <Detail label={t('hr.profile.field.hireDate')} value={fmtDay(profile.hireDate)} />
              <Detail
                label={t('hr.profile.field.terminationDate')}
                value={fmtDay(profile.terminationDate)}
              />
              <Detail
                label={t('hr.profile.field.linkedLogin')}
                value={profile.userId ? t('hr.profile.loginUser', { id: profile.userId }) : t('hr.profile.noLogin')}
              />
            </div>
          </div>
          {/* Script 124: "No salary, attendance or roster" - for EMP_EXEMPT_SET holders; read-only for others while it is on. */}
          {exemptCardMode(canSetExempt, Boolean(profile.isExempt)) !== 'hidden' && (
            <ExemptCard
              employeeId={employeeId}
              fullName={profile.fullName}
              isExempt={Boolean(profile.isExempt)}
              onChanged={() => void reload()}
            />
          )}
        </Tabs.Panel>

        {canSeeSalary && (
          <Tabs.Panel value="salary">
            <div style={{ marginTop: 16 }}>
              {/* The tier travels down for the basic-salary band hint — already loaded here, so the
                  tab does not fetch it again and cannot disagree with the header above. */}
              <SalaryComponentsTab
                employeeId={employeeId}
                approvalTier={profile?.approvalTier ?? null}
              />
            </div>
          </Tabs.Panel>
        )}

        <Tabs.Panel value="leave">
          <div style={{ marginTop: 16 }}>
            <LeaveTab employeeId={employeeId} />
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="documents">
          <div style={{ marginTop: 16 }}>
            <DocumentsTab employeeId={employeeId} />
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="branches">
          <div style={{ marginTop: 16 }}>
            {/* Cancelling a planned transfer changes nothing in the header today, but the profile is re-read so the
                two can never disagree. */}
            <BranchHistoryTab employeeId={employeeId} reloadKey={savedCount} onChanged={() => void reload()} />
          </div>
        </Tabs.Panel>
      </Tabs>

      {canEdit && (
        <EmployeeFormPopup
          visible={editVisible}
          employee={profile}
          onClose={() => setEditVisible(false)}
          onSaved={() => {
            setSavedCount((n) => n + 1)
            void reload()
          }}
        />
      )}
    </div>
  )
}
