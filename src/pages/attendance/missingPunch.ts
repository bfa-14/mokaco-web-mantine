/**
 * ONE STEP FOR A MISSING PUNCH. A day with an In and no Out (or an Out and no In) is the commonest fix
 * there is; Daily attendance offers "Enter the missing time" on the row itself. The time is stored as a
 * Correct ruling on the day's MissingPunch anomaly (the same path as Anomalies > Correct time: the original
 * punch is kept, the day is re-derived, the anomaly is closed).
 *
 * Pure, no imports: `npm test` reads this file directly.
 */

/**
 * Which punch is missing on a day, or null when it is not a plain one-side gap (odd punches in the middle). A lone IN
 * later than half the day's length is nearer the shift's end than its start: it is the OUT, and the IN is missing - a
 * night whose IN punch was forgotten has its one punch, the next morning's, stored as the IN, "late" by the whole night.
 */
export function missingSide(record: {
  firstInUtc: string | null
  lastOutUtc: string | null
  hasAnomaly: boolean
  lateMinutes?: number
  standardMinutes?: number
}): 'in' | 'out' | null {
  if (!record.hasAnomaly) return null
  if (record.firstInUtc && !record.lastOutUtc) {
    const late = record.lateMinutes ?? 0
    const length = record.standardMinutes ?? 0
    return length > 0 && late * 2 > length ? 'in' : 'out'
  }
  if (!record.firstInUtc && record.lastOutUtc) return 'in'
  return null
}

export interface MissingPunchAnomaly {
  anomalyId: number
  attendanceId: number
  type: string
  decision: string | null
  shiftStart: string | null
  shiftEnd: string | null
  punchIn: string | null
  punchOut: string | null
}

/** The day's missing-punch anomaly that can still be corrected (a corrected one is final). */
export function findMissingAnomaly<T extends MissingPunchAnomaly>(anomalies: T[], attendanceId: number): T | null {
  return (
    anomalies.find((a) => a.attendanceId === attendanceId && a.type === 'MissingPunch' && a.decision !== 'Corrected') ??
    null
  )
}

/**
 * Which time a missing punch needs, read from the day's ONE punch and its shift: a punch nearer the shift's end than its
 * start is the day's OUT, so the IN is missing - a night whose IN punch was forgotten has its one punch, the next
 * morning's, stored as the IN. Without a shift (or with both punches, or none), the stored side decides. The server
 * takes a time entered before the punch as the IN and the punch as the OUT (script 125), so either answer saves.
 */
export function loneSide(a: Pick<MissingPunchAnomaly, 'shiftStart' | 'shiftEnd' | 'punchIn' | 'punchOut'>): 'in' | 'out' | null {
  const lone = a.punchIn && !a.punchOut ? a.punchIn : !a.punchIn && a.punchOut ? a.punchOut : null
  if (!lone) return null
  const stored: 'in' | 'out' = a.punchIn ? 'out' : 'in'
  if (!a.shiftStart || !a.shiftEnd) return stored
  const t = Date.parse(lone)
  const start = Date.parse(a.shiftStart)
  const end = Date.parse(a.shiftEnd)
  if ([t, start, end].some(Number.isNaN)) return stored
  return Math.abs(t - end) < Math.abs(t - start) ? 'in' : 'out'
}

/**
 * Whether the day's one punch is stored on the other side from the one {@link loneSide} reads: the dialog then says
 * that the punch counts as the time out (or in) and the time entered as the other one.
 */
export function loneSwapped(a: Pick<MissingPunchAnomaly, 'shiftStart' | 'shiftEnd' | 'punchIn' | 'punchOut'>): boolean {
  const side = loneSide(a)
  return (side === 'in' && !!a.punchIn && !a.punchOut) || (side === 'out' && !a.punchIn && !!a.punchOut)
}

/**
 * What the time field opens on: the shift's time for the missing side (the most likely answer, and on the work date).
 * Without a shift it opens empty: the punch's own time was the only other guess, and the server refuses it (a time out at
 * the punch's time is not after the time in) - a rest day's lone punch then read "Enter time out" opened on 06:05.
 */
export function prefillTime(anomaly: MissingPunchAnomaly, side: 'in' | 'out'): string | null {
  return side === 'in' ? anomaly.shiftStart : anomaly.shiftEnd
}

/**
 * Whether a day is a REST DAY holding one punch, with the punches flagged: there is no time to enter - nobody was due
 * to work. The commonest is the 1st whose punch, early in the morning, is the end of last month's last night (the roster
 * rebuild saves it as a rest day and says so in the missing punch's note); a punch by mistake on a day off is another.
 * Daily attendance then describes the punch so and offers to enter the day as a rest day (Edit day, Status: Rest day,
 * no times), instead of "Enter time out" - a time out after that punch would turn the rest day into a worked one.
 */
export function restDayLonePunch(record: {
  status: string
  firstInUtc: string | null
  lastOutUtc: string | null
  hasAnomaly?: boolean
}): boolean {
  return record.status === 'RestDay' && record.hasAnomaly !== false && !record.firstInUtc !== !record.lastOutUtc
}

/**
 * The correction a LATE ARRIVAL row opens. On a day whose one punch is its OUT - nearer the shift's end than its start,
 * with the day's missing punch still undecided - the "late" IN is the MISSING IN: a night whose IN punch is missing has
 * its one punch, the next morning's, stored as the IN, "late" by the whole night. "Correct time" on that late arrival then
 * opens the day's missing-punch correction (the time entered is the IN, the punch the OUT), as the server rules it
 * (script 125: a late arrival corrected on such a day is its missing punch's Correct). It used to replace the punch with
 * the time: no time out, nothing worked, both anomalies closed. Null for any other row.
 */
export function lateArrivalAsMissing<T extends MissingPunchAnomaly>(row: T, rows: readonly T[]): T | null {
  if (row.type !== 'LateArrival') return null
  const missing = rows.find((r) => r.attendanceId === row.attendanceId && r.type === 'MissingPunch' && r.decision == null)
  return missing && loneSwapped(missing) && loneSide(missing) === 'in' ? missing : null
}

/**
 * How a day whose one punch is stored as the IN, with no OUT, is described: 'neverOut' (the OUT is missing), else, when
 * the IN is the one missing (the punch is past the middle of the shift, {@link missingSide}), 'noInNextDay' (the punch is
 * on the next day: a night whose IN punch is missing) or 'noInLate' (late in the shift, the same day). Null for any
 * other day. `side`, when the caller read it from the day's anomaly ({@link loneSide}), decides instead of the record.
 */
export function loneInWording(
  record: {
    workDate?: string | null
    firstInUtc: string | null
    lastOutUtc: string | null
    hasAnomaly?: boolean
    lateMinutes?: number
    standardMinutes?: number
  },
  side?: 'in' | 'out' | null,
): 'neverOut' | 'noInNextDay' | 'noInLate' | null {
  if (!record.firstInUtc || record.lastOutUtc) return null
  const missing = side ?? missingSide({ ...record, hasAnomaly: record.hasAnomaly ?? true })
  if (missing !== 'in') return 'neverOut'
  return record.workDate && record.firstInUtc.slice(0, 10) > record.workDate.slice(0, 10) ? 'noInNextDay' : 'noInLate'
}

/** A note the server wrote that the page translates (see {@link knownAnomalyNote}). */
export type KnownAnomalyNote =
  | { key: 'rebuildExcused' | 'rebuildNightNoIn' | 'rebuildLoneOut'; id: number }
  | { key: 'rebuildPrevNightWorked' | 'rebuildPrevNightRest'; id: number; time: string }
  | {
      key: 'reopenedPunch' | 'reopenedShift'
      /** The decision that was taken back: Excused or Deducted. */
      decision: string
      minutes: number
      /** What moved: the punch in or out, or the shift's start or end. */
      side: 'in' | 'out' | 'start' | 'end'
      /** HH:mm, null for "none". */
      from: string | null
      to: string | null
      /** The note the row had before, as written (it may itself be one of these). */
      earlier?: string
    }

const ARROW = '\u2192'
const DASH = '\u2014'

/**
 * A note the server wrote on an anomaly, read for the words on screen: the roster rebuild's notes (script 125: excused,
 * not excused - a night's missing IN, a lone punch that is the time out -, the 1st's punch from last month's night on a
 * worked day or a rest day) and the note of a decision taken back because the punch or the shift changed (scripts 83 and
 * 100: "The punch changed after this was decided (was Excused, 475 min, in 22:55 → 15:20) — decide again. Earlier note:
 * ...") have their own translation; any other note is shown as it was written (the page isolates its direction).
 */
export function knownAnomalyNote(note: string | null | undefined): KnownAnomalyNote | null {
  if (!note) return null
  const excused = /^Excused when the roster was rebuilt from attendance \(#(\d+)\)\.$/.exec(note)
  if (excused) return { key: 'rebuildExcused', id: Number(excused[1]) }
  const night = /^Not excused when the roster was rebuilt from attendance \(#(\d+)\): the night's IN punch is missing/.exec(note)
  if (night) return { key: 'rebuildNightNoIn', id: Number(night[1]) }
  const lone = /^Not excused when the roster was rebuilt from attendance \(#(\d+)\): the day's one punch is nearer the shift's end/.exec(note)
  if (lone) return { key: 'rebuildLoneOut', id: Number(lone[1]) }
  const worked = /^Roster rebuilt from attendance \(#(\d+)\): the first punch of this day, (\d\d:\d\d), is the end of last month's last night\./.exec(note)
  if (worked) return { key: 'rebuildPrevNightWorked', id: Number(worked[1]), time: worked[2] }
  const rest = /^Roster rebuilt from attendance \(#(\d+)\): this day's one punch, (\d\d:\d\d), is the end of last month's last night\./.exec(note)
  if (rest) return { key: 'rebuildPrevNightRest', id: Number(rest[1]), time: rest[2] }
  const reopened = new RegExp(
    `^The (punch|shift) changed after this was decided \\(was (\\w+), (-?\\d+) min, (in|out|start|end) (\\d\\d:\\d\\d|none) ${ARROW} ` +
      `(\\d\\d:\\d\\d|none)\\) ${DASH} decide again\\.(?: Earlier note: ([\\s\\S]*))?$`,
  ).exec(note)
  if (reopened) {
    const known: KnownAnomalyNote = {
      key: reopened[1] === 'punch' ? 'reopenedPunch' : 'reopenedShift',
      decision: reopened[2],
      minutes: Number(reopened[3]),
      side: reopened[4] as 'in' | 'out' | 'start' | 'end',
      from: reopened[5] === 'none' ? null : reopened[5],
      to: reopened[6] === 'none' ? null : reopened[6],
    }
    return reopened[7] ? { ...known, earlier: reopened[7] } : known
  }
  return null
}

/**
 * Whether "Correct time" on a LATE ARRIVAL leaves the day without a time out: its one punch is the IN (nearer the shift's
 * start) and its missing punch, the OUT, is still undecided. The correction stores the IN and makes the day manual with
 * no time out - nothing worked, and the missing punch is no longer asked for - so the dialog says to enter the time out
 * first, on the missing punch's row.
 */
export function lateArrivalLeavesOutMissing<T extends MissingPunchAnomaly>(row: T, rows: readonly T[]): boolean {
  if (row.type !== 'LateArrival' || lateArrivalAsMissing(row, rows)) return false
  return rows.some((r) => r.attendanceId === row.attendanceId && r.type === 'MissingPunch' && r.decision == null)
}
