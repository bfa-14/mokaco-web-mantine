/**
 * core.SETTING — the system's global key/value configuration.
 *
 * NOT an attendance concern. Attendance was simply the first feature that needed configuration;
 * payroll and workflow will add their own keys to the same table.
 */

/** GET /api/settings — the full list. Requires SETTING_MANAGE. */
export interface Setting {
  settingKey: string
  settingValue: string
  /** bool | int | decimal | string — decides which control the Settings page renders for it. */
  dataType: string
  /** What this setting controls, in words. This IS the label the user reads. */
  description: string | null
  /**
   * Which band of the page this belongs to — "Attendance", "Payroll", "Notifications".
   *
   * THE GROUPING IS DATA, not a map in this codebase: a feature that adds keys with a Section gets
   * its own heading with no frontend change. Null for an unfiled key, which then renders in the
   * ungrouped remainder rather than vanishing.
   */
  section: string | null
  /** Reading order within the section. The API already returns rows in it, so it rarely needs sorting again. */
  sortOrder: number | null
  modifiedAt: string | null
  modifiedBy: number | null
}

/** PUT /api/settings/{key}. */
export interface SettingUpsertRequest {
  settingValue: string
  dataType: string
  description?: string | null
}

/**
 * GET /api/settings/ui — the settings that change how the UI behaves, readable by ANY signed-in
 * user.
 *
 * It exists because the full list is gated on SETTING_MANAGE, which HR deliberately does not have
 * — yet every user's screen needs to know whether the help panels are on.
 */
export interface UiSettings {
  showPageHelp: boolean
  /**
   * Script 134 (ListsShowLeavers): the roster, Daily attendance and the employee dropdowns list people who have left
   * again. Missing from an API before the script: read as false (left out).
   */
  listsShowLeavers?: boolean
  /** Script 134 (ListsShowExempt): the same lists show people set to "No salary, attendance or roster" again. */
  listsShowExempt?: boolean
}

/** The key the help toggle is stored under, so the Settings page and the provider cannot drift apart. */
export const SHOW_PAGE_HELP_KEY = 'ShowPageHelp'

/** Script 134: the two list settings (Settings > Preferences); saving either refreshes every page's lists at once. */
export const LISTS_SHOW_LEAVERS_KEY = 'ListsShowLeavers'
export const LISTS_SHOW_EXEMPT_KEY = 'ListsShowExempt'

/**
 * The key that ARMS the system reset. Owned by the Danger zone and hidden from the ordinary
 * settings list — it is not a preference, and it must not sit among the pay-affecting values where
 * someone could flip it while looking for something else.
 */
export const ALLOW_SYSTEM_RESET_KEY = 'AllowSystemReset'

/** The permission that may reset the system. Admin and Owner only. */
export const SYSTEM_RESET_PERMISSION = 'SYSTEM_RESET'

/**
 * The machine-pull schedule. These three are pulled OUT of the generic settings list for the
 * same reason the reset flag is: they belong WITH the list of machines they govern. A bare
 * "MachinePullMinutes" card among the pay-affecting values tells nobody which machines it polls,
 * or whether any of them are configured at all.
 *
 * The machine's ADDRESS is not here — that lives on the device record, because it is a fact about
 * one piece of hardware. These three are the schedule, which is global.
 */
export const MACHINE_PULL_ENABLED_KEY = 'MachinePullEnabled'
export const MACHINE_PULL_MINUTES_KEY = 'MachinePullMinutes'
export const MACHINE_PULL_AUTO_PROCESS_KEY = 'MachinePullAutoProcess'

/** All three, for the one place that needs to exclude them from the generic list. */
export const MACHINE_PULL_KEYS: readonly string[] = [
  MACHINE_PULL_ENABLED_KEY,
  MACHINE_PULL_MINUTES_KEY,
  MACHINE_PULL_AUTO_PROCESS_KEY,
]

/**
 * How a punch's DIRECTION is decided.
 *
 * 'Device' trusts the In/Out state key on the terminal. 'Alternate' ignores it and infers the
 * direction from the order of the day's punches — first is in, next is out, and so on. Alternate
 * exists because people do not reliably press the state key, and a day of punches that all claim
 * to be check-ins is not something the processor can pair.
 *
 * Pulled out of the generic settings list for the same reason as the machine-pull keys: the mode
 * and its debounce window are one decision, and a lone "PunchDebounceMinutes" card among the
 * pay-affecting values tells nobody what it debounces.
 */
export const PUNCH_DIRECTION_MODE_KEY = 'PunchDirectionMode'
export const PUNCH_DEBOUNCE_MINUTES_KEY = 'PunchDebounceMinutes'

export const PUNCH_DIRECTION_KEYS: readonly string[] = [
  PUNCH_DIRECTION_MODE_KEY,
  PUNCH_DEBOUNCE_MINUTES_KEY,
]

/**
 * Script 131, punches on the right day: the automatic placement and its checks. NOT pulled out of the generic list - they
 * are four rows of Section 'Attendance', rendered by SystemSettingRow like any other (titles in settings.rowTitles,
 * hints in settings.rowHints). PunchAutoFrom is a date, empty = off; the other three have their bounds there.
 */
export const PUNCH_AUTO_FROM_KEY = 'PunchAutoFrom'
export const PUNCH_AUTO_BEFORE_KEY = 'PunchAutoBefore'
export const PUNCH_LONG_DAY_HOURS_KEY = 'PunchLongDayHours'
export const PUNCH_REPEAT_MINUTES_KEY = 'PunchRepeatMinutes'

/**
 * The Google sign-in gate's four rows (Section 'Security'). Pulled out of the generic list and NOT
 * editable there: the API refuses them on PUT /api/settings/{key}, because only the Google sign-in
 * tab's own endpoint (api/access) carries the guard that stops somebody locking everyone out —
 * themself included. That tab owns them; see types/access.ts.
 */
export const GOOGLE_SIGNIN_KEYS: readonly string[] = [
  'GoogleSignInRequired',
  'GoogleClientId',
  'GoogleSignInDays',
  'GoogleSignInEpoch',
]

/**
 * The bookings mailbox: the address booking e-mails are sent from, and its own login. Pulled out of the
 * generic list because they are one decision with one home, the "Bookings mailbox" card on Notifications,
 * which also creates the rows a database does not have yet.
 */
export const BOOKING_MAIL_KEYS: readonly string[] = [
  'BookingFromEmail',
  'BookingFromName',
  'BookingSmtpUser',
  'BookingSmtpPassword',
  'BookingSmtpHost',
  'BookingSmtpPort',
]

/** core.SETTING TestMailRecipients: who a TEST system may write to. Owned by the same card. */
export const TEST_MAIL_RECIPIENTS_KEY = 'TestMailRecipients'

/**
 * GET /api/settings/mail-guard. A system that is not the production one (the test side runs on a copy of
 * production: real staff, real guests) writes only to the recipients listed here. Production is never guarded.
 */
export interface MailGuardState {
  production: boolean
  recipients: string[]
  settingKey: string
}

/** POST /api/settings/mail-test: what the mail server said to one test message. */
export interface MailTestResult {
  ok: boolean
  /** 'hr' | 'booking' */
  account: string
  /** server:port the message went through; empty when there was none. */
  through: string
  from: string
  to: string
  /** login | unreachable | certificate | refused | other | no-login | no-server | bad-from | hr-off */
  kind: string | null
  /** The same, in English, for a kind this page has no words for. */
  message: string | null
  /** The mail server's own answer. */
  serverAnswer: string | null
}

/** The confirmation phrase, exactly as core.usp_System_ResetTestData compares it. */
export const RESET_CONFIRM_PHRASE = 'DELETE ALL DATA'

/**
 * One line of the "what survived" summary a reset returns — "Users: 9", "Published chains: 4".
 * The point of the feature, not a receipt: it answers "what else did that take with it".
 */
export interface SystemResetSummaryRow {
  /** What was kept. The procedure's column is Item; older versions aliased it Kept. */
  item?: string
  /** Older shape, tolerated so a summary never renders as anonymous numbers. */
  kept?: string
  rows: number
}

/**
 * The two booking keys the CALENDAR reads, and the only reason it touches settings at all.
 *
 * BookingSlotMinutes is the step a room is sold in — the faint rules between the hour lines, and
 * the granularity a drag over empty time snaps to. BookingMinHours is the shortest booking the
 * server will take, and therefore how long the slot a single click proposes should be; a room's own
 * `minHours` overrides it where the room sets one.
 *
 * READ BEST-EFFORT. /api/settings is SETTING_MANAGE and the people who live on the calendar do not
 * have it, so the fetch is expected to 403 for most of them and the defaults in bookingShared stand.
 * That is why neither value is allowed to decide anything a booking depends on: they shape the grid
 * and seed a form, and the server still owns every rule.
 */
export const BOOKING_SLOT_MINUTES_KEY = 'BookingSlotMinutes'
export const BOOKING_MIN_HOURS_KEY = 'BookingMinHours'
