/**
 * Shared number/date formatting for the employee-profile tabs.
 *
 * WHY THIS FILE EXISTS. Each tab had its own `const fmtNum = (v: number) => v.toLocaleString(…)`,
 * typed as though the value could not be missing. That type is a promise the API does not keep:
 * add a column to a view and the frontend reads `undefined` for it until the server catches up, and
 * `undefined.toLocaleString()` does not render an empty cell — it throws, and React unmounts the
 * whole tab. One missing figure took out the entire profile page.
 *
 * So these are NULL-SAFE BY CONSTRUCTION and accept what actually arrives, not what the type
 * claims. A missing number reads as 0, which for a ledger balance is the truthful answer: nothing
 * has been posted. Every tab imports these rather than declaring its own, so the guarantee cannot
 * be re-lost one file at a time.
 */

/** What a JSON number field can really be before the API is caught up. */
type MaybeNumber = number | null | undefined

/** DX format="#,##0.##" — grouped thousands, up to two decimals. Missing reads as 0. */
export function fmtNumber(v: MaybeNumber): string {
  return (v ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })
}

/**
 * The same figure with its SIGN KEPT — for adjustments, where the direction is the whole meaning.
 * A bare "2" cannot be told from "−2" at a glance, and the two are opposite facts about a balance.
 * Exact zero (and missing, which formats as zero) prints plain: "+0" would suggest something
 * happened when nothing did.
 */
export function fmtSigned(v: MaybeNumber): string {
  const n = v ?? 0
  return n > 0 ? `+${fmtNumber(n)}` : fmtNumber(n)
}

/** DX dataType="date" — the API timestamp shown as its plain date. Missing reads as empty. */
export function fmtDate(v: string | null | undefined): string {
  return v ? v.slice(0, 10) : ''
}

/**
 * A calendar day (a hire date, '2020-01-01T00:00:00') in the app's day-first shape, '01/01/2020' - the shape of the date
 * pickers, the attendance pages and {@link fmtDayTime}. Reshuffles the string (no time zone: it is a day, not a moment).
 * Missing reads as empty.
 */
export function fmtDay(v: string | null | undefined): string {
  if (!v) return ''
  const [year, month, day] = v.slice(0, 10).split('-')
  return year && month && day ? `${day}/${month}/${year}` : v
}

/** A byte count as B / KB / MB. Missing reads as 0 B rather than throwing on .toFixed. */
export function fmtBytes(bytes: MaybeNumber): string {
  const n = bytes ?? 0
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${n} B`
}

/**
 * An API timestamp the SERVER stamped (SYSUTCDATETIME) as the moment it is.
 *
 * It arrives as '2026-10-19T21:30:00' — UTC, but with no zone on the wire — and `new Date()` reads
 * a zoneless date-time as LOCAL time, so it was shown three hours early in Beirut (QA3 WEB-11). A
 * zoneless date-time is therefore read as UTC; one that carries a zone ('Z', '+03:00') is taken as it
 * is. Null for a missing or unreadable value, never an "Invalid Date".
 */
export function parseUtcStamp(v: string | null | undefined): Date | null {
  if (!v) return null
  const zoneless = v.includes('T') && !/(Z|[+-]\d{2}:?\d{2})$/i.test(v)
  const d = new Date(zoneless ? `${v}Z` : v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** An API timestamp (UTC) as a local date+time. Missing reads as empty, never "Invalid Date". */
export function fmtDateTime(v: string | null | undefined, locale?: string): string {
  const d = parseUtcStamp(v)
  return d ? d.toLocaleString(locale) : ''
}

/**
 * An API timestamp (UTC) as a local date and time in the app's day-first shape, '29/11/2026 14:41', in every language:
 * the same shape as the date pickers and the attendance pages (toLocaleString gave '11/29/2026, 2:41 PM' in English).
 */
export function fmtDayTime(v: string | null | undefined): string {
  const d = parseUtcStamp(v)
  if (!d) return ''
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`
}

/** An API timestamp (UTC) as the local DATE it fell on — 23:30 UTC is already tomorrow in Beirut. */
export function fmtLocalDate(v: string | null | undefined, locale?: string): string {
  const d = parseUtcStamp(v)
  return d ? d.toLocaleDateString(locale) : ''
}
