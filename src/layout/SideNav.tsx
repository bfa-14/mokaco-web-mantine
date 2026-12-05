import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { canOpen } from '../auth/routeAccess'
import { dxIcon } from '../components/dxIcons'

/** The group expander, resolved through the same map as everything else. */
const ChevronIcon = dxIcon('spf')

/**
 * The nav carries translation KEYS, not text — these tables are module constants, evaluated once at
 * import, so a `t('…')` call here would freeze the startup language. Holding the key and
 * translating at render is what makes the menu follow the language. (Unchanged from the original.)
 *
 * PORT NOTE: icons were DevExtreme font-icon names; they stay STRING KEYS in the same tables (so
 * the tables diff cleanly against the original) and resolve to Tabler components at render — now
 * through the shared map in components/dxIcons.tsx, which is where the glyph each DX name actually
 * drew is written down once.
 */
function NavIcon({ name }: { name: string }) {
  const Cmp = dxIcon(name)
  // 18px, matching the original's `.side-nav-link .dx-icon { font-size: 18px }`.
  return <Cmp size={18} stroke={1.75} className="side-nav-icon" aria-hidden="true" />
}

/**
 * A leaf carries NO permission of its own any more.
 *
 * Whether it is visible is decided by `canOpen(leaf.to)` against src/auth/routeAccess.ts — the same
 * table the route guards read. That is the whole point of this refactor: a link used to be hidden by
 * one list and the page behind it guarded by another (or, until now, by nothing at all), so the two
 * could drift and did. There is now exactly one place a requirement is written down, and a link is
 * visible precisely when the page behind it will open.
 */
interface NavLeaf {
  to: string
  labelKey: string
  icon: string
  end?: boolean
}

interface NavGroup {
  labelKey: string
  icon: string
  basePath: string
  children: NavLeaf[]
}

const DASHBOARD: NavLeaf = { to: '/', labelKey: 'nav.dashboard', icon: 'home', end: true }

const SETTINGS: NavLeaf = { to: '/settings', labelKey: 'nav.settings', icon: 'preferences' }
/** Every signed-in user has one, so it is never permission-gated. */
const PROFILE: NavLeaf = { to: '/profile', labelKey: 'nav.myProfile', icon: 'user' }
/** Everybody is paid, so everybody may read their own payslips — open, like the profile (QA3 PAY-12). */
const MY_PAYSLIPS: NavLeaf = { to: '/my-payslips', labelKey: 'nav.myPayslips', icon: 'money' }
/** Everybody has attendance, so everybody may read their own — open, like the payslips. */
const MY_ATTENDANCE: NavLeaf = { to: '/my-attendance', labelKey: 'nav.myAttendance', icon: 'clock' }
/** One's own branch's weekly shifts: SHIFTS_VIEW_BRANCH (script 112), shown only to who holds it. */
const MY_SHIFTS: NavLeaf = { to: '/my-shifts', labelKey: 'nav.myShifts', icon: 'event' }
/** The drink recipes: confidential, so shown only to who holds PREP_BOOK_VIEW or PREP_BOOK_MANAGE (script 115). */
const PREP_BOOK: NavLeaf = { to: '/recipes', labelKey: 'nav.prepBook', icon: 'coffee' }

const GROUPS: NavGroup[] = [
  {
    // Operations — everyone raises requests and, if they approve anything, has an inbox.
    labelKey: 'nav.requests.group',
    icon: 'checklist',
    basePath: '/requests',
    children: [
      { to: '/requests', labelKey: 'nav.requests.hub', icon: 'home', end: true },
      { to: '/requests/new', labelKey: 'nav.requests.new', icon: 'plus' },
      { to: '/requests/oversight', labelKey: 'nav.requests.oversight', icon: 'clock' },
    ],
  },
  {
    /* No group-level requirement any more. The four leaves below answer to THREE different codes
       (chains and branch managers to WORKFLOW_CONFIGURE, old versions to WORKFLOW_VERSION_MOVE,
       signatures to USER_MANAGE), so a single gate over all of them was always going to show
       somebody a link they could not use. Each leaf now gates itself and the group disappears when
       none survive. */
    labelKey: 'nav.workflowSetup.group',
    icon: 'preferences',
    basePath: '/workflow',
    children: [
      { to: '/workflow/chains', labelKey: 'nav.workflowSetup.chains', icon: 'orderedlist' },
      { to: '/workflow/old-versions', labelKey: 'nav.workflowSetup.oldVersions', icon: 'clock' },
      { to: '/workflow/branch-managers', labelKey: 'nav.workflowSetup.branchManagers', icon: 'group' },
      { to: '/workflow/signatures', labelKey: 'nav.workflowSetup.signatures', icon: 'edit' },
    ],
  },
  {
    labelKey: 'nav.attendance.group',
    icon: 'clock',
    basePath: '/attendance',
    children: [
      { to: '/attendance', labelKey: 'nav.attendance.overview', icon: 'home', end: true },
      { to: '/attendance/daily', labelKey: 'nav.attendance.daily', icon: 'event' },
      { to: '/attendance/roster', labelKey: 'nav.attendance.roster', icon: 'card' },
      { to: '/attendance/weekly-shifts', labelKey: 'nav.attendance.weeklyShifts', icon: 'event' },
      { to: '/attendance/import', labelKey: 'nav.attendance.import', icon: 'upload' },
      { to: '/attendance/unresolved', labelKey: 'nav.attendance.unresolvedPins', icon: 'help' },
      { to: '/attendance/anomalies', labelKey: 'nav.attendance.anomalies', icon: 'warning' },
      { to: '/attendance/exit-variances', labelKey: 'nav.attendance.exitVariances', icon: 'clock' },
      { to: '/attendance/corrections', labelKey: 'nav.attendance.corrections', icon: 'edit' },
      { to: '/attendance/shifts', labelKey: 'nav.attendance.shifts', icon: 'clock' },
      { to: '/attendance/devices', labelKey: 'nav.attendance.devices', icon: 'tips' },
    ],
  },
  {
    // Runs, advances and adjustments are PAYROLL_VIEW, the tiers page PAYROLL_RUN (it exists only to be
    // edited). The group vanishes for anyone holding neither — derived from the endpoints, as everywhere.
    labelKey: 'nav.payroll.group',
    icon: 'money',
    basePath: '/payroll',
    children: [
      { to: '/payroll/runs', labelKey: 'nav.payroll.runs', icon: 'event' },
      { to: '/payroll/advances', labelKey: 'nav.payroll.advances', icon: 'card' },
      { to: '/payroll/adjustments', labelKey: 'nav.payroll.adjustments', icon: 'edit' },
      { to: '/payroll/tiers', labelKey: 'nav.payroll.tiers', icon: 'money' },
    ],
  },
  {
    labelKey: 'nav.hr.group',
    icon: 'group',
    basePath: '/hr',
    children: [
      { to: '/hr/employees', labelKey: 'nav.hr.employees', icon: 'user' },
      { to: '/hr/org-chart', labelKey: 'nav.hr.orgChart', icon: 'hierarchy' },
      { to: '/hr/employee-accounts', labelKey: 'nav.hr.employeeAccounts', icon: 'key' },
      { to: '/hr/branches', labelKey: 'nav.hr.branches', icon: 'home' },
      { to: '/hr/departments', labelKey: 'nav.hr.departments', icon: 'hierarchy' },
      { to: '/hr/positions', labelKey: 'nav.hr.positions', icon: 'taskhelpneeded' },
      { to: '/hr/component-types', labelKey: 'nav.hr.componentTypes', icon: 'money' },
      { to: '/hr/leave-types', labelKey: 'nav.hr.leaveTypes', icon: 'event' },
      { to: '/hr/leave-policy', labelKey: 'nav.hr.leavePolicy', icon: 'detailslayout' },
      { to: '/hr/tiers', labelKey: 'nav.hr.tiers', icon: 'hierarchy' },
    ],
  },
  {
    /* Bookings. Three leaves are BOOKING_VIEW and Rooms is BOOKING_MANAGE, so a view-only user sees
       a three-item group rather than a fourth link that would refuse them — the same per-leaf
       filtering every other group here relies on. */
    labelKey: 'nav.bookings.group',
    icon: 'event',
    basePath: '/bookings',
    children: [
      { to: '/bookings/calendar', labelKey: 'nav.bookings.calendar', icon: 'event' },
      { to: '/bookings/list', labelKey: 'nav.bookings.list', icon: 'detailslayout' },
      { to: '/bookings/rooms', labelKey: 'nav.bookings.rooms', icon: 'home' },
      { to: '/bookings/report', labelKey: 'nav.bookings.report', icon: 'chart' },
      { to: '/bookings/payments', labelKey: 'nav.bookings.payments', icon: 'money' },
      { to: '/bookings/feedback', labelKey: 'nav.bookings.feedback', icon: 'star' },
      { to: '/bookings/gateway-test', labelKey: 'nav.bookings.gatewayTest', icon: 'tips' },
    ],
  },
  {
    labelKey: 'nav.core.group',
    icon: 'preferences',
    basePath: '/core',
    children: [
      { to: '/core/currencies', labelKey: 'nav.core.currencies', icon: 'money' },
      { to: '/core/exchange-rates', labelKey: 'nav.core.exchangeRates', icon: 'chart' },
      { to: '/core/holidays', labelKey: 'nav.core.holidays', icon: 'event' },
    ],
  },
  {
    labelKey: 'nav.reports.group',
    icon: 'print',
    basePath: '/reports',
    children: [
      {
        to: '/reports/monthly-attendance',
        labelKey: 'nav.reports.monthlyAttendance',
        icon: 'event',
      },
      {
        to: '/reports/daily-attendance',
        labelKey: 'nav.reports.dailyAttendance',
        icon: 'clock',
      },
      { to: '/reports/leave-balance', labelKey: 'nav.reports.leaveBalance', icon: 'card' },
      { to: '/reports/worked-time', labelKey: 'nav.reports.workedTime', icon: 'chart' },
    ],
  },
  {
    labelKey: 'nav.security.group',
    icon: 'lock',
    basePath: '/security',
    children: [
      { to: '/security/users', labelKey: 'nav.security.users', icon: 'group' },
      { to: '/security/roles', labelKey: 'nav.security.roles', icon: 'card' },
      {
        to: '/security/role-permissions',
        labelKey: 'nav.security.rolePermissions',
        icon: 'key',
      },
    ],
  },
]

function leafClassName({ isActive }: { isActive: boolean }): string {
  return isActive ? 'side-nav-link side-nav-link--active' : 'side-nav-link'
}

function NavGroupSection({
  group,
  onNavigate,
}: {
  group: NavGroup
  onNavigate?: () => void
}) {
  const { t } = useTranslation()
  const location = useLocation()
  const containsActive = location.pathname.startsWith(group.basePath)
  const [open, setOpen] = useState(containsActive)

  return (
    <div className="side-nav-group">
      <button
        type="button"
        className={
          containsActive
            ? 'side-nav-group-header side-nav-group-header--active'
            : 'side-nav-group-header'
        }
        onClick={() => setOpen((value) => !value)}
      >
        <NavIcon name={group.icon} />
        <span className="side-nav-label">{t(group.labelKey)}</span>
        {/* DX's 'spf': a DOWN chevron rotating 180° on open. Down/up are direction-neutral, so
            this is the one arrow in the app that needs no RTL handling. */}
        <ChevronIcon
          size={14}
          className={`side-nav-chevron${open ? ' side-nav-chevron--open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="side-nav-children">
          {group.children.map((leaf) => (
            <NavLink
              key={leaf.to}
              to={leaf.to}
              end={leaf.end}
              className={leafClassName}
              onClick={onNavigate}
            >
              <NavIcon name={leaf.icon} />
              <span className="side-nav-label">{t(leaf.labelKey)}</span>
            </NavLink>
          ))}
        </div>
      )}
    </div>
  )
}

export function SideNav({
  className = 'side-nav',
  /**
   * Fired by a LEAF only — going somewhere is what dismisses the overlay drawer. A group header
   * expands or collapses in place and must NOT close it, or opening a section on a narrow screen
   * would slam the drawer shut before anything could be picked from it.
   */
  onNavigate,
}: {
  className?: string
  onNavigate?: () => void
} = {}) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()

  /**
   * Every leaf is filtered through the SAME predicate the route guard uses, then a group that has
   * emptied out disappears — the existing behaviour, now applied over the full map rather than the
   * three leaves that happened to be gated by hand.
   *
   * There is no group-level check left. A group is exactly the sum of the leaves this user can
   * open, which is the only definition that cannot disagree with the routes: the old version could
   * pass a group gate and then show four links to a user who could open one of them.
   */
  const visibleGroups = GROUPS.map((group) => ({
    ...group,
    children: group.children.filter((leaf) => canOpen(leaf.to, hasPermission)),
  })).filter((group) => group.children.length > 0)

  return (
    <nav className={className}>
      <NavLink
        to={DASHBOARD.to}
        end={DASHBOARD.end}
        className={leafClassName}
        onClick={onNavigate}
      >
        <NavIcon name={DASHBOARD.icon} />
        <span className="side-nav-label">{t(DASHBOARD.labelKey)}</span>
      </NavLink>

      {canOpen(PREP_BOOK.to, hasPermission) && (
        <NavLink to={PREP_BOOK.to} className={leafClassName} onClick={onNavigate}>
          <NavIcon name={PREP_BOOK.icon} />
          <span className="side-nav-label">{t(PREP_BOOK.labelKey)}</span>
        </NavLink>
      )}

      {visibleGroups.map((group) => (
        <NavGroupSection key={group.basePath} group={group} onNavigate={onNavigate} />
      ))}

      <NavLink to={PROFILE.to} className={leafClassName} onClick={onNavigate}>
        <NavIcon name={PROFILE.icon} />
        <span className="side-nav-label">{t(PROFILE.labelKey)}</span>
      </NavLink>

      <NavLink to={MY_ATTENDANCE.to} className={leafClassName} onClick={onNavigate}>
        <NavIcon name={MY_ATTENDANCE.icon} />
        <span className="side-nav-label">{t(MY_ATTENDANCE.labelKey)}</span>
      </NavLink>

      {canOpen(MY_SHIFTS.to, hasPermission) && (
        <NavLink to={MY_SHIFTS.to} className={leafClassName} onClick={onNavigate}>
          <NavIcon name={MY_SHIFTS.icon} />
          <span className="side-nav-label">{t(MY_SHIFTS.labelKey)}</span>
        </NavLink>
      )}

      <NavLink to={MY_PAYSLIPS.to} className={leafClassName} onClick={onNavigate}>
        <NavIcon name={MY_PAYSLIPS.icon} />
        <span className="side-nav-label">{t(MY_PAYSLIPS.labelKey)}</span>
      </NavLink>

      <NavLink to={SETTINGS.to} className={leafClassName} onClick={onNavigate}>
        <NavIcon name={SETTINGS.icon} />
        <span className="side-nav-label">{t(SETTINGS.labelKey)}</span>
      </NavLink>
    </nav>
  )
}
