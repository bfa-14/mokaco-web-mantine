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
 * What the time field opens on: the shift's time for the missing side (the most likely answer, and on the
 * work date), else the punch that IS there, so the date part at least is right.
 */
export function prefillTime(anomaly: MissingPunchAnomaly, side: 'in' | 'out'): string | null {
  return side === 'in'
    ? (anomaly.shiftStart ?? anomaly.punchOut ?? anomaly.punchIn)
    : (anomaly.shiftEnd ?? anomaly.punchIn ?? anomaly.punchOut)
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

/**
 * A note the server wrote on an anomaly, read for the words on screen: the roster rebuild's two notes have their own
 * translation (the id of the rebuild kept); any other note is shown as it was written.
 */
export function knownAnomalyNote(note: string | null | undefined): { key: 'rebuildExcused' | 'rebuildNightNoIn'; id: number } | null {
  if (!note) return null
  const excused = /^Excused when the roster was rebuilt from attendance \(#(\d+)\)\.$/.exec(note)
  if (excused) return { key: 'rebuildExcused', id: Number(excused[1]) }
  const night = /^Not excused when the roster was rebuilt from attendance \(#(\d+)\): the night's IN punch is missing/.exec(note)
  if (night) return { key: 'rebuildNightNoIn', id: Number(night[1]) }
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
