/**
 * PUNCHES ON THE RIGHT DAY (script 131): the words and rules of the drawer's Punches section, the placement preview, the
 * "Check the punches" card and the server's sentences about them.
 *
 * A punch counts on its own day unless a placement row says otherwise (HR's, or the automatic rule's): "00:40 counts on
 * 10 Nov as its time out". Nothing here decides anything - the server does, and answers a dry run with the before and
 * after of every day it touches. This file only says what the answers mean, in the reader's language.
 *
 * Pure: the words come in through `t` and a day formatter, so `npm test` checks every sentence with Node alone. Only
 * type imports (erased when Node reads the file).
 */
import type {
  DayPunch,
  DayPunchesDay,
  DevicePunchKeys,
  PunchCheck,
  PunchCheckReason,
  PunchDayChange,
  PunchDayFigures,
  PunchFollowingDay,
  PunchRole,
} from '../../types/attendance'

export type Translate = (key: string, options?: Record<string, unknown>) => string

/** What a sentence needs besides `t`: a day in the reader's words ('Tue 10 Nov', '10 Nov') and minutes ('6 h 49'). */
export interface PunchWords {
  t: Translate
  /** 'Tue 10 Nov' (punchDay). */
  day: (iso: string) => string
  /** '10 Nov' (punchDayShort). */
  shortDay: (iso: string) => string
  minutes: (minutes: number) => string
  /** The reader's locale (en, ar-u-nu-latn): dates the server wrote in English are said again in it. */
  locale: string
}

/* First strong isolate ... pop directional isolate: a time, a date or a name keeps its own order inside the other
   language's sentence. */
const FSI = '⁨'
const PDI = '⁩'
export function iso(text: string | number | null | undefined): string {
  return `${FSI}${text ?? '—'}${PDI}`
}

const P = 'attendance.punches.'
const C = 'attendance.punchCheck.'

/* ── days and times ──────────────────────────────────────────────────────────────────────────────────────────────── */

const dateOf = (value: string) => value.slice(0, 10)
const hhmm = (value: string | null | undefined) => (value ? value.slice(11, 16) : '—')
const utcDay = (day: string) => new Date(`${dateOf(day)}T00:00:00Z`)

/** 'en' alone is month-first; the day-month order is what people here read. */
function dateTag(locale: string): string {
  return locale === 'en' || locale.startsWith('en-') ? 'en-GB' : locale
}

/** A day with its weekday: 'Tue 10 Nov' in English, the Arabic weekday and month in Arabic. */
export function punchDay(day: string, locale: string): string {
  const d = utcDay(day)
  if (Number.isNaN(d.getTime())) return day
  return new Intl.DateTimeFormat(dateTag(locale), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d)
}

/** A day without its weekday: '10 Nov'. */
export function punchDayShort(day: string, locale: string): string {
  const d = utcDay(day)
  if (Number.isNaN(d.getTime())) return day
  return new Intl.DateTimeFormat(dateTag(locale), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d)
}

/** The calendar day before a 'yyyy-MM-dd[...]' day, as 'yyyy-MM-dd'. */
export function dayBeforeOf(day: string): string {
  const d = utcDay(day)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** Whole days from `day` to the date of `value` (both read as calendar dates). */
function daysBetween(day: string, value: string): number {
  return Math.round((utcDay(value).getTime() - utcDay(day).getTime()) / 86400000)
}

/** Minutes from one wall-clock time to another (both 'yyyy-MM-ddTHH:mm[:ss]'). */
function minutesBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 16)}:00Z`) - Date.parse(`${from.slice(0, 16)}:00Z`)) / 60000)
}

/** A time said against a day: '08:00', '00:40 the next day', '23:10 the day before', or 'Mon 9 Nov 07:00' further off. */
export function punchTimeWords(value: string | null | undefined, day: string, w: Pick<PunchWords, 't' | 'day'>): string {
  if (!value) return '—'
  const offset = daysBetween(day, value)
  const time = hhmm(value)
  if (offset === 0) return time
  if (offset === 1) return w.t(`${P}time.nextDay`, { time })
  if (offset === -1) return w.t(`${P}time.dayBefore`, { time })
  return `${w.day(value)} ${time}`
}

/** The terminal key in words: 'Check-in key', 'Check-out key', 'Overtime-out key'; another code is 'Key 7'. */
export function keyWords(punchType: number, t: Translate): string {
  return punchType >= 0 && punchType <= 5 ? t(`${P}key.${punchType}`) : t(`${P}key.other`, { key: punchType })
}

/* ── how the counted punches of a day pair up ────────────────────────────────────────────────────────────────────── */

export type Pairing = 'paired' | 'outNoIn' | 'outAfterPair' | 'inNoOut'

/**
 * How each counted punch pairs with the others of the day it counts on: an IN followed by an OUT is a pair; an OUT with
 * no IN before it is the day's first punch ('outNoIn': the time in was forgotten) or comes after a pair ('outAfterPair':
 * back from somewhere without punching in); an IN with no OUT after it is 'inNoOut'. Not counted punches have no entry.
 */
export function pairingOf(punches: readonly DayPunch[]): Map<number, Pairing> {
  const result = new Map<number, Pairing>()
  const byDay = new Map<string, DayPunch[]>()
  for (const p of punches) {
    if (!p.readAs) continue
    const key = dateOf(p.countsOn)
    byDay.set(key, [...(byDay.get(key) ?? []), p])
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.punchTimeUtc.localeCompare(b.punchTimeUtc) || a.rawLogId - b.rawLogId)
    let open: DayPunch | null = null
    let pairs = 0
    for (const p of list) {
      if (p.readAs === 'IN') {
        if (open) result.set(open.rawLogId, 'inNoOut')
        open = p
      } else if (open) {
        result.set(open.rawLogId, 'paired')
        result.set(p.rawLogId, 'paired')
        open = null
        pairs++
      } else {
        result.set(p.rawLogId, pairs > 0 ? 'outAfterPair' : 'outNoIn')
      }
    }
    if (open) result.set(open.rawLogId, 'inNoOut')
  }
  return result
}

/* ── the automatic rule's reason ─────────────────────────────────────────────────────────────────────────────────── */

/** The last counted IN of `day` before the punch: the open IN rules T1 and A speak of. */
function openInBefore(p: DayPunch, day: string, punches: readonly DayPunch[]): DayPunch | null {
  let found: DayPunch | null = null
  for (const q of punches) {
    if (q.readAs === 'IN' && dateOf(q.countsOn) === dateOf(day) && q.punchTimeUtc < p.punchTimeUtc) {
      if (!found || q.punchTimeUtc > found.punchTimeUtc) found = q
    }
  }
  return found
}

/** The press before a repeated one: the nearest earlier punch counted on the same day. */
function pressBefore(p: DayPunch, punches: readonly DayPunch[]): DayPunch | null {
  let found: DayPunch | null = null
  for (const q of punches) {
    if (q.rawLogId === p.rawLogId || q.punchTimeUtc > p.punchTimeUtc || dateOf(q.countsOn) !== dateOf(p.countsOn)) continue
    if (q.punchTimeUtc === p.punchTimeUtc && q.rawLogId > p.rawLogId) continue
    if (!found || q.punchTimeUtc >= found.punchTimeUtc) found = q
  }
  return found
}

/**
 * Why the automatic rule placed a punch, in the reader's words, from the rule's code and the punches around it (the
 * stored English reason is shown as written for a code this page does not know).
 */
export function autoReasonWords(p: DayPunch, punches: readonly DayPunch[], w: PunchWords): string {
  const placement = p.placement
  if (!placement) return ''
  const target = placement.workDate
  const day = w.shortDay(target)
  switch (placement.reasonCode) {
    case 'T1':
    case 'A': {
      const open = openInBefore(p, target, punches)
      const name = placement.reasonCode === 'T1' ? 'keyAfterIn' : 'openIn'
      return open
        ? w.t(`${P}reason.${name}`, { day, time: hhmm(open.punchTimeUtc), minutes: w.minutes(minutesBetween(open.punchTimeUtc, p.punchTimeUtc)) })
        : w.t(`${P}reason.${name}Short`, { day })
    }
    case 'T2':
      return w.t(`${P}reason.keyNoPunch`, { day })
    case 'B':
      return w.t(`${P}reason.emptyDay`, { day, next: w.shortDay(p.punchTimeUtc) })
    case 'R': {
      const before = pressBefore(p, punches)
      return before
        ? w.t(`${P}reason.repeat`, { minutes: w.minutes(minutesBetween(before.punchTimeUtc, p.punchTimeUtc)), time: hhmm(before.punchTimeUtc) })
        : w.t(`${P}reason.repeatShort`)
    }
    default:
      return placement.reason ? iso(placement.reason) : w.t(`${P}reason.unknown`)
  }
}

/* ── one punch, one line ─────────────────────────────────────────────────────────────────────────────────────────── */

export interface PunchLine {
  /** '00:40 the next day' against the drawer's day. */
  time: string
  /** 'Check-in key'. */
  key: string
  /** The terminal's name, else its serial; null when unknown. */
  terminal: string | null
  /** 'Counts on Tue 10 Nov'. */
  countsOn: string
  /** 'Time in' / 'Time out' / 'Not counted'. */
  readAs: string
  badge: { kind: 'hr' | 'auto'; text: string } | null
  /** What else the reader should know about the punch (its pairing, why it is read so), or null. */
  note: string | null
  /** The punch counts on another day than the drawer's. */
  otherDay: boolean
}

/**
 * Everything one punch line of the Punches section says. `day` is the drawer's day; `punches` the whole list (the
 * pairing and the rule's reasons are read from the punches around this one).
 */
export function punchLine(p: DayPunch, day: string, punches: readonly DayPunch[], w: PunchWords, pairs: Map<number, Pairing> = pairingOf(punches)): PunchLine {
  const { t } = w
  const placement = p.placement

  let readAs: string
  if (p.readAs === 'IN') readAs = t(`${P}readAs.in`)
  else if (p.readAs === 'OUT') readAs = t(`${P}readAs.out`)
  else if (p.notCounted === 'Repeat') {
    const before = pressBefore(p, punches)
    readAs = before
      ? t(`${P}readAs.repeat`, { minutes: w.minutes(Math.max(0, minutesBetween(before.punchTimeUtc, p.punchTimeUtc))), time: hhmm(before.punchTimeUtc) })
      : t(`${P}readAs.notCounted`)
  } else readAs = t(`${P}readAs.notCounted`)

  let badge: PunchLine['badge'] = null
  if (placement?.source === 'HR') {
    const when = `${w.shortDay(placement.atUtc)} ${hhmm(placement.atUtc)}`
    const who = placement.byName ? t(`${P}badge.whoWhen`, { who: iso(placement.byName), when }) : when
    const kept = placement.role === null
    const base = t(kept ? `${P}badge.hrKept` : `${P}badge.hr`, { who })
    badge = { kind: 'hr', text: placement.reason ? `${base}: ${iso(placement.reason)}` : base }
  } else if (placement?.source === 'Auto') {
    badge = { kind: 'auto', text: t(`${P}badge.auto`, { reason: autoReasonWords(p, punches, w) }) }
  }

  const notes: string[] = []
  if (!placement && p.readAs === 'OUT' && p.forcedBy === 'Key') notes.push(t(`${P}note.key`))
  if (!placement && p.readAs === 'OUT' && p.forcedBy === 'LonePunch') notes.push(t(`${P}note.lone`))
  // The pairing is said for the drawer's own day only: the list stops at noon of the next day and starts at midnight of
  // the day before, so a neighbouring day's partner punch may simply be out of view.
  const otherDay = dateOf(p.countsOn) !== dateOf(day)
  const pairing = otherDay ? undefined : pairs.get(p.rawLogId)
  if (pairing === 'outAfterPair') notes.push(t(`${P}note.cameBack`))
  else if (pairing === 'outNoIn') notes.push(t(`${P}note.outNoIn`))
  else if (pairing === 'inNoOut') notes.push(t(`${P}note.inNoOut`))

  return {
    time: punchTimeWords(p.punchTimeUtc, day, w),
    key: keyWords(p.punchType, t),
    terminal: p.deviceName || p.serialNumber || null,
    countsOn: t(`${P}countsOn`, { day: w.day(p.countsOn) }),
    readAs,
    badge,
    note: notes.length > 0 ? notes.join(' ') : null,
    otherDay,
  }
}

/* ── the menu of one punch ───────────────────────────────────────────────────────────────────────────────────────── */

export type PunchAction = 'dayBefore' | 'keep' | 'readIn' | 'readOut' | 'skip' | 'takeBack'

export interface PunchMenuItem {
  action: PunchAction
  /** The day the placement names, 'yyyy-MM-dd' (take-back: the day the punch counts on now). */
  workDate: string
  role: PunchRole | null
  /** Why the item cannot be used now (the day the punch would leave is paid; a take-back off a day entered by hand); null when it can. */
  blocked: 'paid' | 'manual' | null
}

/** Whether the punch is the first one counted on its own date, before noon: the one that may be the day before's out. */
export function isFirstOfOwnDay(p: DayPunch, punches: readonly DayPunch[]): boolean {
  const own = dateOf(p.punchTimeUtc)
  if (hhmm(p.punchTimeUtc) >= '12:00') return false
  const first = punches
    .filter((q) => q.readAs && dateOf(q.punchTimeUtc) === own && dateOf(q.countsOn) === own)
    .sort((a, b) => a.punchTimeUtc.localeCompare(b.punchTimeUtc) || a.rawLogId - b.rawLogId)[0]
  return first?.rawLogId === p.rawLogId
}

/**
 * What can be done with one punch (DESIGN §6.1), in the menu's order. An item that would only repeat what the punch
 * already is (made the time out of the day before when it is already that) is left out. Taking a punch off a paid day is
 * refused by the server, so those items come `blocked: 'paid'`; placing a punch ONTO a paid day from an open one is
 * allowed (the paid figures stay).
 */
export function punchMenu(p: DayPunch, punches: readonly DayPunch[], days: readonly DayPunchesDay[]): PunchMenuItem[] {
  const own = dateOf(p.punchTimeUtc)
  const before = dayBeforeOf(own)
  const counts = dateOf(p.countsOn)
  const placement = p.placement
  const countsPaid = days.find((d) => dateOf(d.workDate) === counts)?.isPaid ?? false
  const blocked: PunchMenuItem['blocked'] = countsPaid ? 'paid' : null
  const items: PunchMenuItem[] = []

  const alreadyOutOfBefore = counts === before && p.readAs === 'OUT'
  if (!alreadyOutOfBefore) items.push({ action: 'dayBefore', workDate: before, role: 'OUT', blocked })

  const keptByHr = placement?.source === 'HR' && placement.role === null && dateOf(placement.workDate) === own
  if (!keptByHr && (counts !== own || placement !== null || isFirstOfOwnDay(p, punches))) {
    items.push({ action: 'keep', workDate: own, role: null, blocked: counts !== own ? blocked : null })
  }

  if (p.readAs !== 'IN') items.push({ action: 'readIn', workDate: counts, role: 'IN', blocked })
  if (p.readAs !== 'OUT') items.push({ action: 'readOut', workDate: counts, role: 'OUT', blocked })
  if (p.readAs !== null) items.push({ action: 'skip', workDate: counts, role: 'SKIP', blocked })
  // Taking a placement back off a day entered by hand is refused (its figures were made with the punch): that day goes
  // back to the machine first, from its own banner.
  const countsManual = days.find((d) => dateOf(d.workDate) === counts)?.isManual ?? false
  if (placement) items.push({ action: 'takeBack', workDate: counts, role: null, blocked: blocked ?? (countsManual ? 'manual' : null) })
  return items
}

/** The menu item's words: 'Make it the time out of Tue 10 Nov', 'Keep it on Wed 11 Nov', 'Read it as a time in'. */
export function punchMenuLabel(item: PunchMenuItem, w: Pick<PunchWords, 't' | 'day'>): string {
  switch (item.action) {
    case 'dayBefore':
      return w.t(`${P}menu.dayBefore`, { day: w.day(item.workDate) })
    case 'keep':
      return w.t(`${P}menu.keep`, { day: w.day(item.workDate) })
    default:
      return w.t(`${P}menu.${item.action}`)
  }
}

/* ── the preview: before → after of every day touched ────────────────────────────────────────────────────────────── */

export type PreviewField = 'status' | 'in' | 'out' | 'worked' | 'overtime' | 'anomalies'
export const PREVIEW_FIELDS: PreviewField[] = ['status', 'in', 'out', 'worked', 'overtime', 'anomalies']

export interface PreviewCell {
  field: PreviewField
  before: string
  after: string
  changed: boolean
}

/** How the preview says each value; the page passes the app's formatters. */
export interface PreviewFormat extends Pick<PunchWords, 't' | 'day' | 'minutes'> {
  status: (status: string) => string
  anomaly: (type: string) => string
}

function figureText(fig: PunchDayFigures | null, field: PreviewField, f: PreviewFormat): string {
  if (!fig) return field === 'status' ? f.t(`${P}preview.noRecord`) : '—'
  switch (field) {
    case 'status':
      return fig.status ? f.status(fig.status) : f.t(`${P}preview.noRecord`)
    case 'in':
      return punchTimeWords(fig.firstInUtc, fig.workDate, f)
    case 'out':
      return punchTimeWords(fig.lastOutUtc, fig.workDate, f)
    case 'worked':
      return f.minutes(fig.workedMinutes)
    case 'overtime':
      return overtimeWords(fig, f)
    case 'anomalies': {
      const list = [...fig.anomalies]
      return list.length === 0 ? '—' : list.map(f.anomaly).join(', ')
    }
  }
}

/** The overtime of a day as the grid says it: the minutes, or 'held 6 h 37' while a punch check holds them. */
export function overtimeWords(fig: Pick<PunchDayFigures, 'overtimeMinutes' | 'heldMinutes'>, f: Pick<PunchWords, 't' | 'minutes'>): string {
  return fig.heldMinutes > 0 ? f.t(`${P}held`, { minutes: f.minutes(fig.heldMinutes) }) : f.minutes(fig.overtimeMinutes)
}

/** One day of the preview: every field before and after, and whether it changed. */
export function previewCells(change: PunchDayChange, f: PreviewFormat): PreviewCell[] {
  return PREVIEW_FIELDS.map((field) => {
    const before = figureText(change.before, field, f)
    const after = figureText(change.after, field, f)
    return { field, before, after, changed: before !== after }
  })
}

/** What happens to the day as a whole: it appears, it is removed, it stays as it was paid, or its figures change. */
export function previewDayState(change: PunchDayChange): 'created' | 'removed' | 'paid' | 'changed' | 'same' {
  if (!change.before && change.after) return 'created'
  if (change.before && !change.after) return 'removed'
  if (change.before?.isPaid) return 'paid'
  return previewCells(change, PLAIN).some((c) => c.changed) ? 'changed' : 'same'
}

/** Values as they are, for comparing only. */
const PLAIN: PreviewFormat = {
  t: (key, o) => `${key}${o ? JSON.stringify(o) : ''}`,
  day: (d) => d,
  minutes: (m) => String(m),
  status: (s) => s,
  anomaly: (a) => a,
}

/* ── "Do the same for the following days" ────────────────────────────────────────────────────────────────────────── */

/**
 * The following days as the option names them: '26, 27, 28, 29, 30 Nov' (the punches' own dates, a month's days
 * together, the month after its last day; another month starts a new group: '30 Nov, 1 Dec').
 */
export function followingDaysWords(following: readonly PunchFollowingDay[], locale: string): string {
  const groups: { month: string; days: string[]; last: string }[] = []
  for (const f of following) {
    const date = dateOf(f.punchTimeUtc)
    const month = date.slice(0, 7)
    const day = String(Number(date.slice(8, 10)))
    const group = groups[groups.length - 1]
    if (group && group.month === month) {
      group.days.push(day)
      group.last = date
    } else groups.push({ month, days: [day], last: date })
  }
  const tag = dateTag(locale)
  // Arabic lists with its own comma.
  const comma = locale.startsWith('ar') ? '، ' : ', '
  const monthName = (date: string) => new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'UTC' }).format(utcDay(date))
  return groups.map((g) => `${g.days.join(comma)} ${monthName(g.last)}`).join(comma)
}

/* ── "Check the punches" ─────────────────────────────────────────────────────────────────────────────────────────── */

export interface CheckBlock {
  reason: PunchCheckReason
  text: string
}

/** The check card's sentence for each reason of a check (DESIGN §6.3). */
export function punchCheckTexts(check: PunchCheck, w: PunchWords): CheckBlock[] {
  const day = check.workDate
  const blocks: CheckBlock[] = []
  for (const reason of check.reasons) {
    if (reason === 'LongDay') {
      const from = punchTimeWords(check.pairInUtc, day, w)
      const to = punchTimeWords(check.pairOutUtc, day, w)
      const length = check.pairMinutes != null ? w.minutes(check.pairMinutes) : '—'
      const over = check.pairMinutes != null && check.shiftMinutes != null ? check.pairMinutes - check.shiftMinutes : null
      blocks.push({
        reason,
        text: over != null && over > 0
          ? w.t(`${C}longDay`, { from, to, length, over: w.minutes(over) })
          : w.t(`${C}longDayNoShift`, { from, to, length }),
      })
    } else if (reason === 'DayBefore') {
      const time = hhmm(check.suggestPunchUtc)
      const before = check.suggestWorkDate ?? dayBeforeOf(day)
      const why =
        check.dayBeforeWhy === 'OpenIn'
          ? w.t(`${C}why.openIn`, { day: w.shortDay(before), time: hhmm(check.dayBeforeInUtc) })
          : check.dayBeforeWhy === 'NoPunch'
            ? w.t(`${C}why.noPunch`, { day: w.shortDay(before) })
            : check.dayBeforeWhy === 'NoShiftNear'
              ? w.t(`${C}why.noShift`, { time })
              : null
      const main = w.t(`${C}dayBefore`, {
        time,
        day: w.day(check.suggestPunchUtc ?? day),
        before: w.day(before),
      })
      blocks.push({ reason, text: why ? w.t(`${C}withWhy`, { main, why }) : w.t(`${C}withoutWhy`, { main }) })
    } else if (reason === 'OffShift') {
      const words = {
        from: punchTimeWords(check.pairInUtc, day, w),
        to: punchTimeWords(check.pairOutUtc, day, w),
        shift: iso(check.shiftName),
        start: hhmm(check.shiftStartUtc),
        end: hhmm(check.shiftEndUtc),
      }
      blocks.push({ reason, text: w.t(check.shiftName ? `${C}offShift` : `${C}offShiftNoName`, words) })
    }
  }
  return blocks
}

/** Whether a check can be released with "It was worked": not when the day was worked on another shift. */
export function checkMayBeExcused(check: Pick<PunchCheck, 'reasons'>): boolean {
  return !check.reasons.includes('OffShift')
}

/** The undecided checks of a period, by the attendance day they hold. */
export function openChecksByDay(checks: readonly PunchCheck[]): Map<number, PunchCheck> {
  const map = new Map<number, PunchCheck>()
  for (const c of checks) if (c.decision == null) map.set(c.attendanceId, c)
  return map
}

/**
 * What a row's "Enter time in / out" opens: the day's check card while a check is open (the punches may belong to
 * another day, so a time typed now could be wrong), else the missing side as before.
 */
export function missingRoute(side: 'in' | 'out' | null, openCheck: PunchCheck | null | undefined): 'check' | 'in' | 'out' | null {
  if (openCheck) return 'check'
  return side
}

/* ── an out-only day (the time in was forgotten; script 131 keeps it Present) ────────────────────────────────────── */

/** A day with a time out and no time in. */
export function isOutOnly(day: { firstIn?: string | null; firstInUtc?: string | null; lastOut?: string | null; lastOutUtc?: string | null }): boolean {
  const first = day.firstIn ?? day.firstInUtc ?? null
  const last = day.lastOut ?? day.lastOutUtc ?? null
  return !first && !!last
}

/** 'Time in missing · time out 00:40 the next morning' (or 'time out 18:34' on the day itself). */
export function outOnlyWords(workDate: string, lastOut: string, t: Translate): string {
  return daysBetween(workDate, lastOut) >= 1
    ? t(`${P}outOnly.nextMorning`, { time: hhmm(lastOut) })
    : t(`${P}outOnly.sameDay`, { time: hhmm(lastOut) })
}

/* ── the server's sentences ──────────────────────────────────────────────────────────────────────────────────────── */

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY = String.raw`((?:[A-Z][a-z]{2} )?\d{1,2} [A-Z][a-z]{2})`
const TIME = String.raw`(\d{2}:\d{2})`

/**
 * A day the server wrote in English ('Tue 10 Nov', '10 Nov') in the reader's language. The server writes no year, so the
 * weekday is said by its name and the month by its number (any year has the same month names).
 */
export function serverDayWords(text: string, locale: string): string {
  if (dateTag(locale) === 'en-GB') return text
  const m = /^(?:([A-Z][a-z]{2}) )?(\d{1,2}) ([A-Z][a-z]{2})$/.exec(text)
  if (!m) return text
  const month = EN_MONTHS.indexOf(m[3])
  if (month < 0) return text
  const tag = dateTag(locale)
  const dayMonth = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, month, Number(m[2]))),
  )
  if (!m[1]) return dayMonth
  const weekday = EN_WEEKDAYS.indexOf(m[1])
  if (weekday < 0) return dayMonth
  // 2 Jan 2000 was a Sunday: the weekday's name from a day that is one.
  const name = new Intl.DateTimeFormat(tag, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 2 + weekday)))
  return `${name} ${dayMonth}`
}

const FIXED: Record<string, string> = {
  'This punch can count only on its own day or the day before.': 'ownDayOrBefore',
  "This punch is not this person's.": 'notTheirs',
  'You can only change the punches of the branches you manage.': 'scope',
  'Attendance is being processed; try again in a moment.': 'busy',
  'A correction request for this day is waiting: decide it first.': 'pendingCorrection',
  'This day was not entered by hand: the machine already reads its punches.': 'notManual',
  'The rule may place it again; choose Keep it on this day to stop it.': 'mayPlaceAgain',
  'Decision must be Worked or ShiftOnly.': 'badDecision',
  'This punch has no placement to take back.': 'noPlacement',
  'Role must be IN, OUT, SKIP or empty.': 'badRole',
  'This check was answered when the day was entered by hand.': 'checkAnsweredByHand',
  'Choose the first and the last day of the period (the last on or after the first).': 'periodRange',
  'This period is paid — raise a payroll adjustment instead.': 'paidPeriod',
  'Punch check not found.': 'checkNotFound',
  'Employee not found.': 'employeeNotFound',
  'Attendance record not found.': 'recordNotFound',
  'Device not found.': 'deviceNotFound',
  'Key use must be Auto, Trust or Ignore.': 'badKeyUse',
  'The note can be at most 300 characters.': 'noteTooLong',
  'Placing punches on their day is not available yet: the database update for it has not been applied.': 'notAvailable',
}

/**
 * A refusal or a note of script 131 in the reader's language (DESIGN §6.1, the HTTP contract §9), or null when the
 * sentence is not one of them (show the server's text then, its direction isolated).
 */
export function punchServerText(text: string | null | undefined, w: Pick<PunchWords, 't' | 'locale'>): string | null {
  if (!text) return null
  const S = 'attendance.punches.server.'
  const fixed = FIXED[text]
  if (fixed) return w.t(`${S}${fixed}`)
  const d = (value: string) => iso(serverDayWords(value, w.locale))
  let m: RegExpExecArray | null

  m = new RegExp(`^${DAY} was entered by hand\\. Give it back to the machine first — or choose 'Give ${DAY} back and make ${TIME} its time out'\\.$`).exec(text)
  if (m) return w.t(`${S}manualGiveBack`, { day: d(m[1]), target: d(m[2]), time: iso(m[3]) })
  m = new RegExp(`^${DAY} was entered by hand\\. Give it back to the machine first\\.$`).exec(text)
  if (m) return w.t(`${S}manual`, { day: d(m[1]) })
  m = new RegExp(`^${DAY} is paid: a punch cannot be taken off a paid day\\. Raise a payroll adjustment instead\\.$`).exec(text)
  if (m) return w.t(`${S}paidSource`, { day: d(m[1]) })
  m = new RegExp(`^${DAY} is paid: a punch cannot be put back on a paid day\\. Raise a payroll adjustment instead\\.$`).exec(text)
  if (m) return w.t(`${S}paidReturn`, { day: d(m[1]) })
  m = new RegExp(`^${DAY} is paid: it cannot be given back to the machine\\. Raise a payroll adjustment instead\\.$`).exec(text)
  if (m) return w.t(`${S}paidGiveBack`, { day: d(m[1]) })
  m = new RegExp(`^${DAY} is paid: its figures stay as they were paid\\. ${DAY} stops counting this punch\\.$`).exec(text)
  if (m) return w.t(`${S}paidTarget`, { day: d(m[1]), other: d(m[2]) })
  m = new RegExp(`^${TIME} on ${DAY} is counted on ${DAY}: make that punch the time out of ${DAY} instead \\(Daily attendance, the day, Punches\\)\\.$`).exec(text)
  if (m) return w.t(`${S}nextMorning`, { time: iso(m[1]), day: d(m[2]), counted: d(m[3]), target: d(m[4]) })
  m = /^(\d+) following days were placed the same way\.$/.exec(text)
  if (m) return w.t(`${S}followingPlaced`, { count: Number(m[1]) })
  if (text.startsWith('A punch check is decided with its own buttons')) return w.t(`${S}checkOwnButtons`)
  if (text.startsWith('A day worked outside its rostered shift cannot be excused')) return w.t(`${S}offShiftNoExcuse`)
  return null
}

/** Which day a "was entered by hand" refusal is about: the day the punch would join, or the day it counts on now. */
export type ManualDay = 'target' | 'current' | null

/**
 * The server's "<day> was entered by hand" refusals of a placement, decided by the day the sentence names (the plain
 * sentence is the same for both days). About the day the punch would join (`workDate`), the dialog's give-back box is
 * the one-step way out; about the day the punch counts on now (`currentDay`, when it is another day), that day is given
 * back first, on its own - the box would give back the wrong day. Null for any other sentence or day.
 */
export function manualDayOf(message: string, workDate: string, currentDay?: string | null): ManualDay {
  const m = new RegExp(`^${DAY} was entered by hand\\. Give it back to the machine first`).exec(message)
  if (!m) return null
  if (serverDayIs(m[1], workDate)) return 'target'
  if (currentDay && dateOf(currentDay) !== dateOf(workDate) && serverDayIs(m[1], currentDay)) return 'current'
  return null
}

/** Whether a server day ('Wed 11 Nov' or '11 Nov') is the date 'yyyy-MM-dd[...]'. */
function serverDayIs(text: string, day: string): boolean {
  const m = /(\d{1,2}) ([A-Z][a-z]{2})$/.exec(text)
  return !!m && Number(m[1]) === Number(day.slice(8, 10)) && EN_MONTHS.indexOf(m[2]) + 1 === Number(day.slice(5, 7))
}

/**
 * The key of a decision line on My attendance (attendance.my.type.*): a punch check that holds nothing (a first punch
 * that may be last night's time out) is "Punches being checked", without "overtime held 0m".
 */
export function myDecisionType(d: { type: string; minutes?: number | null }): string {
  return d.type === 'PunchCheck' && !(d.minutes ?? 0) ? 'PunchCheckNothingHeld' : d.type
}

/** A server sentence to show: translated when known, else as written with its direction isolated. */
export function punchServerWords(text: string, w: Pick<PunchWords, 't' | 'locale'>): string {
  return punchServerText(text, w) ?? iso(text)
}

/* ── a terminal's keys (Devices page) ────────────────────────────────────────────────────────────────────────────── */

/**
 * The measured line under a terminal's "Punch keys" choice (DESIGN §6.6): '23 clean days · check-out key on 100 % of
 * time outs, 0 % of time ins — followed'. On "Automatic", a terminal whose check-out key shows up on arrivals is said to
 * be set by the clock, and one with fewer than 20 clean days too few to decide; both are not used.
 */
export function punchKeysLine(k: DevicePunchKeys | null | undefined, t: Translate): string {
  const K = 'attendance.devicesKeys.'
  if (!k || k.cleanDays == null || !k.measuredUtc) return t(`${K}never`)
  const pct = (value: number | null) => String(Math.round(value ?? 0))
  if (k.keyUse === 'Auto' && (k.outOnFirstPct ?? 0) > 5) return t(`${K}clock`)
  if (k.keyUse === 'Auto' && k.cleanDays < 20) return t(`${K}few`, { days: k.cleanDays })
  return t(`${K}measured`, {
    days: k.cleanDays,
    last: pct(k.outOnLastPct),
    first: pct(k.outOnFirstPct),
    verdict: t(k.followed ? `${K}verdict.followed` : `${K}verdict.notUsed`),
  })
}
