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
