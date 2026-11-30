/**
 * THE TWO DIALECTS core.SETTING actually stores a bool in.
 *
 * The table holds both: AllowSystemReset and NotifyOnRequestClosed are '1', while ShowPageHelp and
 * MachinePullEnabled are 'true'. Reading only 'true' as on — which is what this file did — shows
 * every '1' row as OFF and, worse, writes 'true' the first time somebody touches it. That is not
 * cosmetic for NotifyOnRequestClosed: core.usp_Email_QueueClosedRequests tests `<> '1'` and RETURNS,
 * so a switch that saved 'true' would silently turn the automatic mail OFF while displaying it as on.
 */
export const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on'])

/** Is this stored value the ON state, in either dialect? */
export function isOn(value: string): boolean {
  return TRUE_VALUES.has(value.trim().toLowerCase())
}

/**
 * The new value to store, IN THE DIALECT THE ROW ALREADY USES — read from what the server holds, not
 * from the draft, so toggling twice returns the row to exactly the string it started with. A key
 * with no value yet has no dialect to keep, and gets '1'/'0' (QA3): several procedures test
 * `= '1'` only (the booking switches did until script 104), while every C# reader and every newer
 * procedure accept both, so '1' is the value that every reader understands.
 */
export function boolValue(stored: string, on: boolean): string {
  const current = stored.trim().toLowerCase()
  const words = current === 'true' || current === 'false' || current === 'yes' || current === 'no' || current === 'on' || current === 'off'
  return words ? (on ? 'true' : 'false') : on ? '1' : '0'
}

/**
 * THE SERVER'S REFUSAL OF A SETTING'S VALUE, IN THE READER'S LANGUAGE. The API answers a value it cannot read with one
 * of these sentences (SettingValueRules.Problem): each becomes its key under settings.server; any other sentence is
 * shown as written, its direction isolated so its full stop stays at its end in Arabic.
 */
const SETTING_REFUSALS: Record<string, string> = {
  'The carry-over expiry date must be MM-DD, for example 03-31 (empty means carried days never expire).': 'carryOverExpires',
  'The month must be yyyy-MM, for example 2026-12 (empty means such days never block payroll).': 'offRosterMonth',
  'The date must be yyyy-MM-dd, for example 2026-12-01 (empty means punches are not placed or checked automatically).': 'punchAutoFrom',
  'The time must be HH:mm, for example 04:00.': 'punchAutoBefore',
  'The number of hours must be a whole number from 1 to 12.': 'punchLongDayHours',
  'The number of minutes must be a whole number from 0 to 60 (0 counts every press).': 'punchRepeatMinutes',
}

export function settingRefusalWords(text: string, t: (key: string) => string): string {
  const key = SETTING_REFUSALS[text.trim()]
  return key ? t(`settings.server.${key}`) : `⁨${text}⁩`
}

/** A PunchAutoFrom value as the server reads it: 'yyyy-MM-dd', or '' (off) for anything else. */
export function punchAutoFromOf(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : ''
}
