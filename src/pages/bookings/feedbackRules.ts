import { utcToCompany } from '../attendance/companyClock.ts'

/**
 * TABLE FEEDBACK (script 132): what guests answered to "How was your visit?" on the QR card at their table. The rules
 * of the page, with no screen and no translation in them: what is asked of the server, the default period and its
 * limit, and how the summary and the stars are written. `npm test` reads this file directly.
 */

/** Reading the feedback. The Owner and the Admin hold it through script 126; anybody else is given it on Role permissions. */
export const FEEDBACK_VIEW = 'FEEDBACK_VIEW'

/** The longest period GET /api/feedback answers, in days, both ends counted. */
export const MAX_PERIOD_DAYS = 366

/** The five numbers of stars, the best first: the order of the distribution and of the stars filter. */
export const STAR_VALUES = [5, 4, 3, 2, 1] as const

/** The source a guest's answer carries when the page that sent it did not name itself. */
export const UNKNOWN_SOURCE = 'unknown'

/** What the page asks for. `source` and `stars` null = no narrowing. */
export interface FeedbackFilter {
  from: string
  to: string
  source: string | null
  stars: number | null
}

/** A stars filter as the address or a select carries it: a whole number from 1 to 5, else null (every number). */
export function starsOf(value: string | number | null | undefined): number | null {
  const text = typeof value === 'number' ? String(value) : (value ?? '').trim()
  if (!/^[1-5]$/.test(text)) return null
  return Number(text)
}

/** A source filter in the shape the server stores (lower case, letters, digits, - and _, at most 40), else null. */
export function sourceOf(value: string | null | undefined): string | null {
  const text = (value ?? '').trim().toLowerCase()
  return /^[a-z0-9_-]{1,40}$/.test(text) ? text : null
}

/** GET /api/feedback's query string: the period always, the source and the stars only when they narrow the list. */
export function feedbackQuery(filter: FeedbackFilter): string {
  const query = new URLSearchParams({ from: filter.from, to: filter.to })
  const source = sourceOf(filter.source)
  if (source) query.set('source', source)
  const stars = starsOf(filter.stars)
  if (stars != null) query.set('stars', String(stars))
  return query.toString()
}

/**
 * THE QUESTION BEHIND THE "STARS GIVEN" BARS: the same period and place, never the stars filter. The bars are also that
 * filter, so drawn from a stars-filtered answer they said 0 for every other number of stars - no 5-star review in a
 * month that had four - and each bar's count misstated what its tap would list. With no stars filter it is the list's
 * own question, and the page asks nothing more.
 */
export function spreadQuery(filter: FeedbackFilter): string {
  return feedbackQuery({ ...filter, stars: null })
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const pad = (n: number) => String(n).padStart(2, '0')

/** The month of a 'yyyy-MM-dd' day, first day to last: the page opens on this month of Beirut's calendar. */
export function monthOf(day: string): { from: string; to: string } {
  const [year, month] = day.slice(0, 10).split('-').map(Number)
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` }
}

/** The days of a period, both ends counted: 1 to 30 November is 30. Calendar arithmetic in UTC, so no clock moves it. */
export function periodDays(from: string, to: string): number {
  const at = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return Math.round((at(to) - at(from)) / 86_400_000) + 1
}

/** Why a period cannot be asked for: not two days in order ('invalid'), or longer than the server answers ('tooLong'). */
export type PeriodProblem = 'invalid' | 'tooLong'

export function periodProblem(from: string | null | undefined, to: string | null | undefined): PeriodProblem | null {
  if (!from || !to || !YMD.test(from) || !YMD.test(to) || from > to) return 'invalid'
  return periodDays(from, to) > MAX_PERIOD_DAYS ? 'tooLong' : null
}

/** The average to one decimal ('4.3'), or null when there is nothing to average. */
export function averageText(average: number | null | undefined): string | null {
  if (average == null || !Number.isFinite(average)) return null
  // Rounded on the tenths as a whole number first: 4.25 is 4.3, not the 4.2 a binary 4.249999… would give.
  return (Math.round(Number((average * 10).toPrecision(12))) / 10).toFixed(1)
}

/** One bar of the distribution: how many answers gave this many stars, and their whole-percent share of all of them. */
export interface StarBar {
  stars: number
  count: number
  percent: number
}

/**
 * The five bars, five stars first. The share is of the bars' own total, so the five read as one whole; a count the
 * server left out, or sent as something other than a number, is 0.
 */
export function starBars(byStars: Partial<Record<string, number>> | null | undefined): StarBar[] {
  const counts = STAR_VALUES.map((stars) => {
    const value = Number(byStars?.[String(stars)] ?? 0)
    return { stars, count: Number.isFinite(value) && value > 0 ? Math.floor(value) : 0 }
  })
  const total = counts.reduce((sum, bar) => sum + bar.count, 0)
  return counts.map((bar) => ({ ...bar, percent: total > 0 ? Math.round((bar.count / total) * 100) : 0 }))
}

/** A number of stars as five glyphs, the given number filled: 4 is ★★★★☆. Anything outside 0..5 is brought inside it. */
export function starGlyphs(stars: number): string {
  const filled = Number.isFinite(stars) ? Math.min(5, Math.max(0, Math.round(stars))) : 0
  return '★'.repeat(filled) + '☆'.repeat(5 - filled)
}

/** The moment an answer was stored (UTC) on Beirut's clock: '26/11/2026 14:32', or null when it cannot be read. */
export function whenText(createdUtc: string | null | undefined): string | null {
  const at = utcToCompany(createdUtc)
  return at ? `${at.day} ${at.time}` : null
}

/** What the guest wrote, or null when they wrote nothing (the list then shows a muted dash). */
export function feedbackText(text: string | null | undefined): string | null {
  const trimmed = (text ?? '').trim()
  return trimmed === '' ? null : trimmed
}
