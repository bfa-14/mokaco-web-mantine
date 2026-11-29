/**
 * "NO SALARY, ATTENDANCE OR ROSTER" (script 124): a person who keeps their employee record but has no payslip, no
 * attendance and no roster. Meant for the owner. The server leaves such a person out of everything it writes and most of
 * what it reads; these are the two things the pages decide themselves.
 *
 * Pure, no imports: `npm test` reads this file directly.
 */

/** The people a roster or an attendance picker offers: never somebody exempt. Order is kept. */
export function withoutExempt<T extends { isExempt?: boolean }>(people: readonly T[]): T[] {
  return people.filter((p) => !p.isExempt)
}

/** The counts of what turning the setting on removed, as the API answers them. */
export interface ExemptCounts {
  rosterDaysRemoved: number
  attendanceDaysRemoved: number
  /** Correction requests removed with their days, and open "wrong day" reports closed. */
  requestsClosed: number
  payslipsRemoved: number
}

/** The i18n key under `hr.exempt` of each count, in the order the message lists them. */
export type ExemptCountKey = 'removedRoster' | 'removedDays' | 'requestsClosed' | 'removedPayslips'

/** The lines of the message after turning the setting on: one per count that is not zero, in a fixed order. */
export function exemptCountLines(result: ExemptCounts): { key: ExemptCountKey; count: number }[] {
  const lines: { key: ExemptCountKey; count: number }[] = [
    { key: 'removedRoster', count: result.rosterDaysRemoved },
    { key: 'removedDays', count: result.attendanceDaysRemoved },
    { key: 'requestsClosed', count: result.requestsClosed },
    { key: 'removedPayslips', count: result.payslipsRemoved },
  ]
  return lines.filter((l) => l.count > 0)
}

/**
 * How the employee's page shows the setting: 'edit' for a holder of EMP_EXEMPT_SET (Owner and Admin, or a role given
 * it); 'readOnly' for anybody else while it is ON, so they can see why the person has no roster or payslip; 'hidden'
 * for anybody else while it is off (nothing to see, nothing they could do).
 */
export type ExemptCardMode = 'edit' | 'readOnly' | 'hidden'

export function exemptCardMode(canSet: boolean, isExempt: boolean): ExemptCardMode {
  if (canSet) return 'edit'
  return isExempt ? 'readOnly' : 'hidden'
}
