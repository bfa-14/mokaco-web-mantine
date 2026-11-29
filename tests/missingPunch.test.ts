/** One step for a missing punch: which side is missing, which anomaly is corrected, what the field opens on. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  findMissingAnomaly,
  knownAnomalyNote,
  lateArrivalAsMissing,
  lateArrivalLeavesOutMissing,
  loneInWording,
  loneSide,
  loneSwapped,
  missingSide,
  prefillTime,
  restDayLonePunch,
} from '../src/pages/attendance/missingPunch.ts'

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
  // no shift (a rest day, a month that is not approved): empty - the punch's own time was refused by the server (a time
  // out at the punch's time is not after the time in: a rest day's 06:05 opened "Enter time out" on 06:05)
  assert.equal(prefillTime(a({ shiftStart: null, shiftEnd: null }), 'out'), null)
  assert.equal(prefillTime(a({ shiftStart: null, shiftEnd: null, punchIn: null, punchOut: '2026-11-13T16:05:00' }), 'in'), null)
})

test('a rest day holding one punch has no time to enter: it is entered as a rest day', () => {
  const rest = { status: 'RestDay', firstInUtc: '2026-11-01T06:05:00', lastOutUtc: null, hasAnomaly: true }
  assert.equal(restDayLonePunch(rest), true)
  assert.equal(restDayLonePunch({ ...rest, firstInUtc: null, lastOutUtc: '2026-11-01T06:05:00' }), true)
  // a working day, both punches, no punch, or nothing flagged: not this
  assert.equal(restDayLonePunch({ ...rest, status: 'Present' }), false)
  assert.equal(restDayLonePunch({ ...rest, lastOutUtc: '2026-11-01T14:00:00' }), false)
  assert.equal(restDayLonePunch({ ...rest, firstInUtc: null }), false)
  assert.equal(restDayLonePunch({ ...rest, hasAnomaly: false }), false)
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

/* "Correct time" on the LATE ARRIVAL of a night whose IN is missing: the "late" IN is the missing IN, so the row opens the
   day's missing-punch correction (it used to replace the punch with the time: no time out, nothing worked). */
test('the late arrival of a night whose IN is missing opens its missing punch', () => {
  const late = { ...night, anomalyId: 10, type: 'LateArrival' }
  const missing = { ...night, anomalyId: 11 }
  assert.equal(lateArrivalAsMissing(late, [late, missing])?.anomalyId, 11)
  // the missing punch already ruled (corrected or not there): the late arrival's own correction
  assert.equal(lateArrivalAsMissing(late, [late, { ...missing, decision: 'Corrected' }]), null)
  assert.equal(lateArrivalAsMissing(late, [late]), null)
  // another day's missing punch does not count
  assert.equal(lateArrivalAsMissing(late, [late, { ...missing, attendanceId: 8 }]), null)
  // only a late arrival is redirected
  assert.equal(lateArrivalAsMissing(missing, [late, missing]), null)
})

test('a late IN (the punch nearer the start) keeps its own correction', () => {
  const late = a({ anomalyId: 20, type: 'LateArrival', punchIn: '2026-11-13T08:40:00' })
  const missing = a({ anomalyId: 21, punchIn: '2026-11-13T08:40:00' })
  assert.equal(lateArrivalAsMissing(late, [late, missing]), null)
  // an evening whose one punch is its end: the same as the night
  const eveLate = a({ anomalyId: 30, type: 'LateArrival', shiftStart: '2026-11-13T15:00:00', shiftEnd: '2026-11-13T23:00:00', punchIn: '2026-11-13T22:55:00' })
  const eveMissing = { ...eveLate, anomalyId: 31, type: 'MissingPunch' }
  assert.equal(lateArrivalAsMissing(eveLate, [eveLate, eveMissing])?.anomalyId, 31)
})

/* The words for a day whose one punch is stored as the IN: "never punched out" only when the OUT is the missing side. */
test('a lone IN is described by the side that is missing', () => {
  const rec = { workDate: '2026-11-26', firstInUtc: '2026-11-27T06:02:00', lastOutUtc: null, hasAnomaly: true, lateMinutes: 482, standardMinutes: 480 }
  assert.equal(loneInWording(rec), 'noInNextDay')
  assert.equal(loneInWording({ ...rec, workDate: '2026-11-13', firstInUtc: '2026-11-13T22:55:00', lateMinutes: 475 }), 'noInLate')
  assert.equal(loneInWording({ ...rec, workDate: '2026-11-13', firstInUtc: '2026-11-13T08:40:00', lateMinutes: 40 }), 'neverOut')
  // the side read from the day's anomaly decides when the caller has it
  assert.equal(loneInWording({ ...rec, lateMinutes: 0, standardMinutes: 0 }, 'in'), 'noInNextDay')
  assert.equal(loneInWording(rec, 'out'), 'neverOut')
  // not a lone IN
  assert.equal(loneInWording({ ...rec, lastOutUtc: '2026-11-27T07:00:00' }), null)
  assert.equal(loneInWording({ ...rec, firstInUtc: null }), null)
})

test('the roster rebuild\'s notes are known; any other note is shown as written', () => {
  assert.deepEqual(knownAnomalyNote('Excused when the roster was rebuilt from attendance (#12).'), { key: 'rebuildExcused', id: 12 })
  assert.deepEqual(
    knownAnomalyNote("Not excused when the roster was rebuilt from attendance (#3): the night's IN punch is missing - its one punch is the next morning's. Enter the missing IN."),
    { key: 'rebuildNightNoIn', id: 3 },
  )
  assert.equal(knownAnomalyNote('Punch corrected to 2026-11-13 15:00.'), null)
  assert.equal(knownAnomalyNote(null), null)
})

test('the rebuild\'s later notes are known too: a lone punch that is the time out, the 1st\'s punch from last month\'s night', () => {
  assert.deepEqual(
    knownAnomalyNote("Not excused when the roster was rebuilt from attendance (#5): the day's one punch is nearer the shift's end than its start - it is the time out, and the time in is missing. Enter the missing IN."),
    { key: 'rebuildLoneOut', id: 5 },
  )
  assert.deepEqual(
    knownAnomalyNote("Roster rebuilt from attendance (#7): the first punch of this day, 06:05, is the end of last month's last night. Enter this day on Daily attendance with its own times."),
    { key: 'rebuildPrevNightWorked', id: 7, time: '06:05' },
  )
  assert.deepEqual(
    knownAnomalyNote("Roster rebuilt from attendance (#7): this day's one punch, 05:55, is the end of last month's last night. Enter this day as a rest day on Daily attendance."),
    { key: 'rebuildPrevNightRest', id: 7, time: '05:55' },
  )
})

test('a decision taken back because the punch or the shift changed is known, with the earlier note kept as written', () => {
  // scripts 83 / 100: the rebuild excused the late arrival, HR then entered the real IN and 20 minutes reopened
  assert.deepEqual(
    knownAnomalyNote('The punch changed after this was decided (was Excused, 475 min, in 22:55 \u2192 15:20) \u2014 decide again. Earlier note: Excused when the roster was rebuilt from attendance (#1).'),
    { key: 'reopenedPunch', decision: 'Excused', minutes: 475, side: 'in', from: '22:55', to: '15:20', earlier: 'Excused when the roster was rebuilt from attendance (#1).' },
  )
  assert.deepEqual(
    knownAnomalyNote('The shift changed after this was decided (was Deducted, 30 min, end 16:00 \u2192 none) \u2014 decide again.'),
    { key: 'reopenedShift', decision: 'Deducted', minutes: 30, side: 'end', from: '16:00', to: null },
  )
  // the earlier note is read again by the caller: here, one of the rebuild's
  const reopened = knownAnomalyNote('The punch changed after this was decided (was Excused, 5 min, out none \u2192 16:00) \u2014 decide again. Earlier note: Late, agreed.')
  assert.equal(reopened && 'earlier' in reopened ? reopened.earlier : null, 'Late, agreed.')
})

test('correcting a late IN while the out is missing too is flagged: the time out is entered first', () => {
  const late = a({ anomalyId: 40, type: 'LateArrival', punchIn: '2026-11-13T08:40:00' })
  const missing = a({ anomalyId: 41, punchIn: '2026-11-13T08:40:00' })
  assert.equal(lateArrivalLeavesOutMissing(late, [late, missing]), true)
  assert.equal(lateArrivalLeavesOutMissing(late, [late, { ...missing, decision: 'Corrected' }]), false)
  assert.equal(lateArrivalLeavesOutMissing(late, [late]), false)
  // a night whose IN is missing is redirected instead, not flagged
  const nightLate = { ...night, anomalyId: 42, type: 'LateArrival' }
  assert.equal(lateArrivalLeavesOutMissing(nightLate, [nightLate, { ...night, anomalyId: 43 }]), false)
})
