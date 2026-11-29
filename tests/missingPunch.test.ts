/** One step for a missing punch: which side is missing, which anomaly is corrected, what the field opens on. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findMissingAnomaly, loneSide, loneSwapped, missingSide, prefillTime } from '../src/pages/attendance/missingPunch.ts'

test('the missing side', () => {
  assert.equal(missingSide({ firstInUtc: '2026-11-13T08:03:00', lastOutUtc: null, hasAnomaly: true }), 'out')
  assert.equal(missingSide({ firstInUtc: null, lastOutUtc: '2026-11-13T16:00:00', hasAnomaly: true }), 'in')
  // both present but unpaired, or a clean day: not a one-step fix
  assert.equal(missingSide({ firstInUtc: '2026-11-13T08:00:00', lastOutUtc: '2026-11-13T16:00:00', hasAnomaly: true }), null)
  assert.equal(missingSide({ firstInUtc: '2026-11-13T08:00:00', lastOutUtc: null, hasAnomaly: false }), null)
})

const a = (over: object) => ({
  anomalyId: 1, attendanceId: 7, type: 'MissingPunch', decision: null,
  shiftStart: '2026-11-13T08:00:00', shiftEnd: '2026-11-13T16:00:00', punchIn: '2026-11-13T08:03:00', punchOut: null, ...over,
})

test('the anomaly to correct: this day, a missing punch, not already corrected', () => {
  assert.equal(findMissingAnomaly([a({ attendanceId: 8 }), a({ type: 'LateArrival', anomalyId: 2 }), a({ anomalyId: 3 })], 7)?.anomalyId, 3)
  assert.equal(findMissingAnomaly([a({ decision: 'Corrected' })], 7), null)
  // an excused or deducted one may still be corrected
  assert.equal(findMissingAnomaly([a({ decision: 'Excused' })], 7)?.anomalyId, 1)
})

test('the field opens on the shift time of the missing side', () => {
  assert.equal(prefillTime(a({}), 'out'), '2026-11-13T16:00:00')
  assert.equal(prefillTime(a({ punchIn: null, punchOut: '2026-11-13T16:05:00' }), 'in'), '2026-11-13T08:00:00')
  // no shift (a month that is not approved): the punch that is there, for its date
  assert.equal(prefillTime(a({ shiftEnd: null }), 'out'), '2026-11-13T08:03:00')
})

/* A night whose IN punch is missing (the roster rebuild's NightNoIn): its one punch, the next morning's 06:02, is stored
   as the IN, "late" by the whole night. The OUT was offered and every time HR could enter was refused. */
const night = a({
  shiftStart: '2026-11-26T22:00:00', shiftEnd: '2026-11-27T06:00:00', punchIn: '2026-11-27T06:02:00', punchOut: null,
})

test('a lone punch nearer the end of the shift is the out: the IN is the time to enter', () => {
  assert.equal(loneSide(night), 'in')
  assert.equal(loneSwapped(night), true)
  assert.equal(prefillTime(night, 'in'), '2026-11-26T22:00:00')
  // the day row knows no shift times: a lone IN later than half the day is read the same way
  assert.equal(missingSide({ firstInUtc: '2026-11-27T06:02:00', lastOutUtc: null, hasAnomaly: true, lateMinutes: 482, standardMinutes: 480 }), 'in')
  assert.equal(missingSide({ firstInUtc: '2026-11-13T08:40:00', lastOutUtc: null, hasAnomaly: true, lateMinutes: 40, standardMinutes: 480 }), 'out')
})

test('a lone punch near the start stays the IN, and without a shift the stored side decides', () => {
  assert.equal(loneSide(a({})), 'out')
  assert.equal(loneSwapped(a({})), false)
  assert.equal(loneSide(a({ shiftStart: null, shiftEnd: null, punchIn: '2026-11-27T06:02:00' })), 'out')
  // a lone OUT at the start of the shift is the IN: the time out is missing
  const earlyOut = a({ punchIn: null, punchOut: '2026-11-13T08:01:00' })
  assert.equal(loneSide(earlyOut), 'out')
  assert.equal(loneSwapped(earlyOut), true)
  assert.equal(prefillTime(earlyOut, 'out'), '2026-11-13T16:00:00')
  // both punches or none: not a lone punch
  assert.equal(loneSide(a({ punchOut: '2026-11-13T16:00:00' })), null)
  assert.equal(loneSide(a({ punchIn: null })), null)
})
