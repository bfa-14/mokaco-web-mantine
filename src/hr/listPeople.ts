/**
 * WHO A LIST OFFERS (script 134). People who have left, and people set to "No salary, attendance or roster" (the owner,
 * script 124), are left out of the roster, Daily attendance and the employee dropdowns, unless a setting shows them again
 * (Settings > Preferences: ListsShowLeavers, ListsShowExempt; read by everybody through GET /api/settings/ui). People
 * removed from the employee list never reach a page: GET /api/employees leaves them out.
 *
 * Pure, no imports: `npm test` reads this file directly.
 */

/** The two settings, as GET /api/settings/ui gives them. Both false (left out) until somebody turns one on. */
export interface ListRules {
  /** ListsShowLeavers: list people who have left again, as before script 134. */
  showLeavers: boolean
  /** ListsShowExempt: list people set to "No salary, attendance or roster" again. */
  showExempt: boolean
}

/** What a list reads of a person: GET /api/employees gives all of it. */
export interface ListPerson {
  employeeId: number
  hireDate?: string | null
  terminationDate?: string | null
  isExempt?: boolean
}

export interface ListOptions {
  /** Always listed, whatever the rules say: somebody already on the month's roster, the branch's current manager... */
  keep?: Iterable<number | null | undefined>
  /** Somebody exempt is listed: they still take part here (a branch manager, a device enrolment). */
  keepExempt?: boolean
}

/** The 'yyyy-MM-dd' of a date as the API sends it ('2026-12-08T00:00:00' is '2026-12-08'); null when there is none. */
function dayOf(value: string | null | undefined): string | null {
  return value ? value.slice(0, 10) : null
}

/** Employed on at least one day of [from, to] ('yyyy-MM-dd', both included): hired by its last day, not gone before its first. */
export function employedBetween(person: ListPerson, from: string, to: string): boolean {
  const hired = dayOf(person.hireDate)
  const left = dayOf(person.terminationDate)
  return (hired == null || hired <= to) && (left == null || left >= from)
}

function keptIds(options: ListOptions): Set<number> {
  const ids = new Set<number>()
  for (const id of options.keep ?? []) if (id != null) ids.add(id)
  return ids
}

function exemptListed(person: ListPerson, rules: ListRules, options: ListOptions): boolean {
  return rules.showExempt || options.keepExempt === true || !person.isExempt
}

/**
 * The people a list about the dates [from, to] offers (a month's roster, Daily attendance's days, a year's leave
 * balances), in their order: employed on at least one of those days, and not exempt.
 */
export function peopleIn<T extends ListPerson>(
  people: readonly T[],
  rules: ListRules,
  from: string,
  to: string,
  options: ListOptions = {},
): T[] {
  const keep = keptIds(options)
  return people.filter(
    (p) =>
      keep.has(p.employeeId) ||
      (exemptListed(p, rules, options) && (rules.showLeavers || employedBetween(p, from, to))),
  )
}

/**
 * The people a list about TODAY offers ('yyyy-MM-dd', Beirut): whoever has not left before today (somebody starting
 * later stays: they can be set up ahead), and not exempt. Somebody whose last day is today is still here.
 */
export function peopleNow<T extends ListPerson>(
  people: readonly T[],
  rules: ListRules,
  today: string,
  options: ListOptions = {},
): T[] {
  const keep = keptIds(options)
  return people.filter((p) => {
    if (keep.has(p.employeeId)) return true
    if (!exemptListed(p, rules, options)) return false
    const left = dayOf(p.terminationDate)
    return rules.showLeavers || left == null || left >= today
  })
}
