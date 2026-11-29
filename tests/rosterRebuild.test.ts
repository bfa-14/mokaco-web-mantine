/**
 * REBUILD A PAST MONTH'S ROSTER FROM ATTENDANCE (docs/125): which months can be rebuilt, what a one-punch day is set
 * to, which choices travel, and the counts with the person's picks. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  OTHER,
  REST,
  approvedAndChanging,
  blockingRequests,
  branchShifts,
  changesWith,
  choicesMayExplain,
  choicesToSend,
  clock,
  commitErrorKey,
  countsOf,
  dailyAttendanceLink,
  dayKey,
  dayPickedForNight,
  daysOf,
  defaultRebuildMonth,
  nightPicked,
  noPunchAllMonth,
  noPunchPeople,
  notRebuiltFrom,
  pickOf,
  plannedOf,
  punchOnLaterDay,
  rebuildMonths,
  restPickedWithPunch,
  shiftChoices,
  shiftListToCheck,
  visibleDays,
} from '../src/pages/attendance/rosterRebuild.ts'
import type { RosterRebuildDay, RosterRebuildShift } from '../src/types/rosterRebuild.ts'

function day(over: Partial<RosterRebuildDay>): RosterRebuildDay {
  return {
    employeeId: 4, branchId: 1, workDate: '2026-11-03T00:00:00',
    curExists: true, curShiftId: 1, curIsRestDay: false, recStatus: 'Present',
    punchCount: 2, firstPunch: '2026-11-03T08:00:00', lastPunch: '2026-11-03T16:00:00', suggestedShiftId: 1,
    newExists: true, newShiftId: 1, newIsRestDay: false,
    reason: 'Worked', changed: false, needsConfirm: false, leftAlone: false,
    ...over,
  }
}

const worked = day({})
const otherShift = day({ workDate: '2026-11-04', newShiftId: 2, reason: 'OtherShift', changed: true })
const noPunch = day({ workDate: '2026-11-05', punchCount: 0, recStatus: 'Absent', newShiftId: null, newIsRestDay: true, reason: 'NoPunches', changed: true })
const onePunch = day({ workDate: '2026-11-06', punchCount: 1, newShiftId: 2, suggestedShiftId: 2, reason: 'OnePunch', changed: true, needsConfirm: true })
const onePunchSame = day({ workDate: '2026-11-07', punchCount: 1, reason: 'OnePunch', needsConfirm: true })
const holiday = day({ workDate: '2026-11-08', punchCount: 0, reason: 'Holiday', leftAlone: true })
const month = [worked, otherShift, noPunch, onePunch, onePunchSame, holiday]

test('a month can be rebuilt once its 1st is yesterday or earlier, newest first', () => {
  assert.deepEqual(rebuildMonths('2026-11-29', 3), ['2026-11', '2026-10', '2026-09'])
  // on the 1st, the month that starts today has no completed day yet
  assert.deepEqual(rebuildMonths('2026-12-01', 2), ['2026-11', '2026-10'])
  // across the new year
  assert.deepEqual(rebuildMonths('2027-01-01', 2), ['2026-12', '2026-11'])
  assert.deepEqual(rebuildMonths('2027-01-02', 2), ['2027-01', '2026-12'])
})

test('the drawer opens on the page\'s month when it can be rebuilt, else the newest that can', () => {
  assert.equal(defaultRebuildMonth('2026-11', '2026-11-29'), '2026-11')
  assert.equal(defaultRebuildMonth('2026-12', '2026-12-01'), '2026-11')   // the owner on 1 December
  assert.equal(defaultRebuildMonth('2027-03', '2026-11-29'), '2026-11')   // a future month on screen
})

test('a one-punch day is set to the proposal until the person picks something else', () => {
  assert.equal(pickOf(onePunch, {}), '2')
  assert.equal(pickOf(onePunch, { [dayKey(onePunch)]: REST }), REST)
  assert.deepEqual(plannedOf(onePunch, { [dayKey(onePunch)]: REST }), { exists: true, isRestDay: true, shiftId: null })
  assert.deepEqual(plannedOf(onePunch, { [dayKey(onePunch)]: '3' }), { exists: true, isRestDay: false, shiftId: 3 })
  // a day without a one-punch choice keeps the server's plan, whatever is in the picks
  assert.deepEqual(plannedOf(noPunch, { [dayKey(noPunch)]: '1' }), { exists: true, isRestDay: true, shiftId: null })
})

test('the key of a day ignores the time part of its date', () => {
  assert.equal(dayKey({ employeeId: 4, workDate: '2026-11-03T00:00:00' }), dayKey({ employeeId: 4, workDate: '2026-11-03' }))
})

test('whether a day changes follows the picks on one-punch days only', () => {
  assert.equal(changesWith(onePunch, {}), true)                                  // proposal: evening, now morning
  assert.equal(changesWith(onePunch, { [dayKey(onePunch)]: '1' }), false)        // the person keeps the morning
  assert.equal(changesWith(onePunchSame, {}), false)
  assert.equal(changesWith(onePunchSame, { [dayKey(onePunchSame)]: REST }), true)
  assert.equal(changesWith(otherShift, {}), true)
  assert.equal(changesWith(holiday, {}), false)
})

test('only the picks that differ from the proposal travel, a rest day without a shift', () => {
  const picks = {
    [dayKey(onePunch)]: REST,          // changed
    [dayKey(onePunchSame)]: '1',       // the proposal itself: not sent
    [dayKey(otherShift)]: '1',         // not a one-punch day: never sent
  }
  assert.deepEqual(choicesToSend(month, picks), [{ employeeId: 4, workDate: '2026-11-06', shiftId: null, isRestDay: true }])
  assert.deepEqual(choicesToSend(month, { [dayKey(onePunchSame)]: '3' }), [{ employeeId: 4, workDate: '2026-11-07', shiftId: 3, isRestDay: false }])
  assert.deepEqual(choicesToSend(month, {}), [])
})

test('the filters: the days that change (and those to confirm), the days to confirm, every day', () => {
  assert.deepEqual(visibleDays(month, 'changed', {}).map((d) => d.workDate.slice(0, 10)), ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'])
  assert.deepEqual(visibleDays(month, 'confirm', {}).map((d) => d.reason), ['OnePunch', 'OnePunch'])
  assert.equal(visibleDays(month, 'all', {}).length, month.length)
})

test('the counts follow the picks: changes, working and rest days, absences removed', () => {
  const before = countsOf(month, {})
  assert.deepEqual(before, {
    days: 6, changed: 3, toConfirm: 2, workingBefore: 6, restBefore: 0, workingAfter: 5, restAfter: 1, absencesCleared: 1,
  })
  const after = countsOf(month, { [dayKey(onePunch)]: '1', [dayKey(onePunchSame)]: REST })
  assert.equal(after.changed, 3)          // the evening is kept as the morning; the other one-punch day becomes a rest day
  assert.equal(after.restAfter, 2)
  assert.equal(after.workingAfter, 4)
})

test('a day with no row now that gets one counts as a change and as a working day after', () => {
  const added = day({ workDate: '2026-11-09', curExists: false, curShiftId: null, curIsRestDay: null, recStatus: null, reason: 'WorkedNoRow', changed: true })
  const counts = countsOf([added], {})
  assert.equal(counts.changed, 1)
  assert.equal(counts.workingBefore + counts.restBefore, 0)
  assert.equal(counts.workingAfter, 1)
})

test('a person\'s days are those of their branch line', () => {
  const moved = day({ workDate: '2026-11-20', branchId: 2 })
  assert.equal(daysOf([...month, moved], 4, 1).length, month.length)
  assert.deepEqual(daysOf([...month, moved], 4, 2), [moved])
})

test('the picker offers the branch\'s shifts, and the proposal when it is not one of them', () => {
  const shifts: RosterRebuildShift[] = [
    { branchId: 1, shiftId: 1, name: 'Morning', startTime: '08:00:00', endTime: '16:00:00', crossesMidnight: false, source: 'Staffing' },
    { branchId: 2, shiftId: 3, name: 'Night', startTime: '22:00:00', endTime: '06:00:00', crossesMidnight: true, source: 'Roster' },
  ]
  assert.deepEqual(shiftChoices(shifts, 1, 1).map((s) => s.shiftId), [1])
  assert.deepEqual(shiftChoices(shifts, 1, 3).map((s) => [s.shiftId, s.branchId]), [[1, 1], [3, 1]])
  assert.deepEqual(shiftChoices(shifts, 1, null).map((s) => s.shiftId), [1])
})

test('the picker offers the branch\'s shifts first, then every other active shift (any may be chosen)', () => {
  const shifts: RosterRebuildShift[] = [
    { branchId: 1, shiftId: 1, name: 'Morning', startTime: '08:00:00', endTime: '16:00:00', crossesMidnight: false, source: 'Roster' },
    { branchId: 1, shiftId: 3, name: 'Night', startTime: '22:00:00', endTime: '06:00:00', crossesMidnight: true, source: 'Punches' },
    { branchId: 1, shiftId: 2, name: 'Evening', startTime: '15:00:00', endTime: '23:00:00', crossesMidnight: false, source: OTHER },
    { branchId: 2, shiftId: 2, name: 'Evening', startTime: '15:00:00', endTime: '23:00:00', crossesMidnight: false, source: 'Staffing' },
  ]
  assert.deepEqual(branchShifts(shifts, 1).map((s) => s.shiftId), [1, 3])
  assert.deepEqual(shiftChoices(shifts, 1, 1).map((s) => [s.shiftId, s.source]), [[1, 'Roster'], [3, 'Punches'], [2, OTHER]])
  // a shift that is not the branch's, picked for a one-punch day, is a night like any other
  const nightDay = day({ workDate: '2026-11-10', punchCount: 1, newShiftId: 1, reason: 'OnePunch', needsConfirm: true })
  assert.equal(nightPicked(nightDay, { [dayKey(nightDay)]: '3' }, shifts), true)
})

test('a branch whose shifts are not all its staffing requirements has its list named for checking', () => {
  const staffing: RosterRebuildShift[] = [
    { branchId: 1, shiftId: 1, name: 'Morning', startTime: '08:00:00', endTime: '16:00:00', crossesMidnight: false, source: 'Staffing' },
    { branchId: 1, shiftId: 2, name: 'Evening', startTime: '15:00:00', endTime: '23:00:00', crossesMidnight: false, source: OTHER },
  ]
  const fromRoster: RosterRebuildShift[] = [
    { branchId: 1, shiftId: 1, name: 'Morning', startTime: '08:00:00', endTime: '16:00:00', crossesMidnight: false, source: 'Staffing' },
    { branchId: 1, shiftId: 3, name: 'Night', startTime: '22:00:00', endTime: '06:00:00', crossesMidnight: true, source: 'Punches' },
  ]
  assert.equal(shiftListToCheck(staffing, 1), false)       // an 'Other' shift is not one of the branch's
  assert.equal(shiftListToCheck(fromRoster, 1), true)
  assert.equal(shiftListToCheck(fromRoster, 2), false)     // no shift at all for that branch
})

test('somebody with no punch all month is flagged; somebody who punched once is not', () => {
  assert.equal(noPunchAllMonth({ days: 28, punchedDays: 0 }), true)
  assert.equal(noPunchAllMonth({ days: 28, punchedDays: 1 }), false)
  assert.equal(noPunchAllMonth({ days: 0, punchedDays: 0 }), false)
})

test('a rest day picked for a day with a punch is named under the picker (its missing punch is cleared by hand)', () => {
  const key = dayKey(onePunch)
  assert.equal(restPickedWithPunch(onePunch, {}), false)
  assert.equal(restPickedWithPunch(onePunch, { [key]: REST }), true)
  assert.equal(restPickedWithPunch(onePunch, { [key]: '1' }), false)
  assert.equal(restPickedWithPunch(noPunch, { [dayKey(noPunch)]: REST }), false)   // no picker, no punch
})

test('a punch on the next day is told apart, and a day to check links to Daily attendance for that day and person', () => {
  assert.equal(punchOnLaterDay('2026-11-26T00:00:00', '2026-11-27T06:02:00'), true)
  assert.equal(punchOnLaterDay('2026-11-26', '2026-11-26T21:55:00'), false)
  assert.equal(punchOnLaterDay('2026-11-26', null), false)
  assert.equal(dailyAttendanceLink('2026-11-10T00:00:00', 12), '/attendance/daily?from=2026-11-10&to=2026-11-10&view=days&employeeId=12')
})

test('picking a night other than the proposal for a one-punch day is named under the picker, nothing else is', () => {
  const shifts: RosterRebuildShift[] = [
    { branchId: 1, shiftId: 1, name: 'Morning', startTime: '08:00:00', endTime: '16:00:00', crossesMidnight: false, source: 'Staffing' },
    { branchId: 1, shiftId: 2, name: 'Evening', startTime: '15:00:00', endTime: '23:00:00', crossesMidnight: false, source: 'Staffing' },
    { branchId: 1, shiftId: 3, name: 'Night', startTime: '22:00:00', endTime: '06:00:00', crossesMidnight: true, source: 'Staffing' },
    { branchId: 2, shiftId: 4, name: 'Other night', startTime: '23:00:00', endTime: '07:00:00', crossesMidnight: true, source: 'Roster' },
  ]
  const key = dayKey(onePunch)
  assert.equal(nightPicked(onePunch, {}, shifts), false)                       // the proposal (the evening)
  assert.equal(nightPicked(onePunch, { [key]: '3' }, shifts), true)            // a night picked by the person
  assert.equal(nightPicked(onePunch, { [key]: '1' }, shifts), false)           // a day shift
  assert.equal(nightPicked(onePunch, { [key]: REST }, shifts), false)          // a rest day
  assert.equal(nightPicked(onePunch, { [key]: '4' }, shifts), false)           // another branch's night is not offered
  const nightProposed = day({ workDate: '2026-11-09', punchCount: 1, newShiftId: 3, reason: 'OnePunch', needsConfirm: true })
  assert.equal(nightPicked(nightProposed, {}, shifts), false)                  // the proposal itself already counted its morning
  assert.equal(nightPicked(otherShift, { [dayKey(otherShift)]: '3' }, shifts), false)   // only one-punch days have a picker
})

test('a branch whose month waits for approval blocks the rebuild', () => {
  const branches = [
    { branchId: 1, branchName: 'Hamra', monthStatus: 'Draft', openRequestId: null, employees: 9, changedDays: 30, toConfirm: 2 },
    { branchId: 2, branchName: 'Verdun', monthStatus: 'PendingApproval', openRequestId: 88, employees: 7, changedDays: 12, toConfirm: 0 },
  ]
  assert.deepEqual(blockingRequests(branches).map((b) => b.openRequestId), [88])
})

test('times read as the clock', () => {
  assert.equal(clock('2026-11-03T08:05:00'), '08:05')
  assert.equal(clock('22:00:00'), '22:00')
  assert.equal(clock(null), '')
})

test('older months can be chosen too: three years back by default', () => {
  const months = rebuildMonths('2026-12-01')
  assert.equal(months.length, 36)
  assert.equal(months[0], '2026-11')
  assert.equal(months[35], '2023-12')
})

test('a month still running is rebuilt up to yesterday; the days after it are named, a finished month has none', () => {
  assert.equal(notRebuiltFrom('2026-11', '2026-11-28'), '2026-11-29')
  assert.equal(notRebuiltFrom('2026-11', '2026-11-29T00:00:00'), '2026-11-30')
  assert.equal(notRebuiltFrom('2026-11', '2026-11-30'), null)
  assert.equal(notRebuiltFrom('2026-02', '2026-02-28'), null)
  assert.equal(notRebuiltFrom('2028-02', '2028-02-28'), '2028-02-29')
})

test('"approved again" is said only of an approved branch whose roster changes, with the picks', () => {
  const approved = { branchId: 1, branchName: 'Hamra', monthStatus: 'Approved', openRequestId: null, employees: 1, changedDays: 0, toConfirm: 1 }
  const draft = { ...approved, branchId: 2, branchName: 'Verdun', monthStatus: 'Draft' }
  // branch 1 only has a one-punch day kept as proposed: nothing changes, nothing is approved again
  assert.deepEqual(approvedAndChanging([approved, draft], [onePunchSame], {}), [])
  // picking a rest day for it changes the approved branch
  assert.deepEqual(approvedAndChanging([approved, draft], [onePunchSame], { [dayKey(onePunchSame)]: REST }), [approved])
  // a change in a branch that is not approved is not "approved again"
  assert.deepEqual(approvedAndChanging([approved, draft], [{ ...otherShift, branchId: 2 }], {}), [])
})

test('a day shift given to a night whose IN is missing: its one punch goes to the next day', () => {
  const shifts = [
    { branchId: 1, shiftId: 1, name: 'Morning', startTime: '07:00:00', endTime: '15:00:00', crossesMidnight: false, source: 'Staffing' },
    { branchId: 1, shiftId: 3, name: 'Night', startTime: '22:00:00', endTime: '06:00:00', crossesMidnight: true, source: 'Staffing' },
  ]
  const nightNoIn = { employeeId: 12, branchId: 1, workDate: '2026-11-24', needsConfirm: true, reason: 'NightNoIn', newShiftId: 3, newIsRestDay: false }
  const day = nightNoIn as unknown as Parameters<typeof dayPickedForNight>[0]
  assert.equal(dayPickedForNight(day, {}, shifts as never), false)
  assert.equal(dayPickedForNight(day, { [dayKey(day)]: '1' }, shifts as never), true)
  assert.equal(dayPickedForNight(day, { [dayKey(day)]: 'rest' }, shifts as never), false)
  // an ordinary one-punch day given a morning is not this case
  const onePunch = { ...nightNoIn, reason: 'OnePunch', newShiftId: 1 } as unknown as Parameters<typeof dayPickedForNight>[0]
  assert.equal(dayPickedForNight(onePunch, { [dayKey(onePunch)]: '1' }, shifts as never), false)
})

test('the people with no punch all month are named whatever the filter', () => {
  const people = [
    { fullName: 'Sara Nasr', days: 26, punchedDays: 0 },
    { fullName: 'Joe Khoury', days: 26, punchedDays: 24 },
    { fullName: 'New hire', days: 0, punchedDays: 0 },
  ]
  assert.deepEqual(noPunchPeople(people).map((p) => p.fullName), ['Sara Nasr'])
})

test('the days to check may follow a day to confirm: chosen now, or kept from an earlier rebuild', () => {
  assert.equal(choicesMayExplain({ daysChosen: 1, daysToCheckList: [] }), true)
  // ROSTER_REBUILD row 2: DaysChosen 0 (the earlier choice reused), two days to check next to it
  assert.equal(choicesMayExplain({ daysChosen: 0, daysToCheckList: [{ nextToConfirmed: true }, { nextToConfirmed: false }] }), true)
  assert.equal(choicesMayExplain({ daysChosen: 0, daysToCheckList: [{ nextToConfirmed: false }] }), false)
  assert.equal(choicesMayExplain({ daysChosen: 0 }), false)
})

test('a refused commit is said in the page language when it is a conflict', () => {
  assert.equal(commitErrorKey(409), 'attendance.rosterRebuild.conflict')
  assert.equal(commitErrorKey(400), null)
  assert.equal(commitErrorKey(undefined), null)
})

/* The 1st's one punch early in the morning, of a night worker (PrevNightOut): the out of the month before's last night,
   which this month cannot change. A rest day is proposed - the morning starting nearest the punch was never worked - and
   the page says, as for any rest day with a punch, that its missing punch is cleared on Daily attendance. */
test('the 1st\'s lone punch of a night worker proposes a rest day, and another shift can still be chosen', () => {
  const first = day({
    workDate: '2026-11-01T00:00:00', punchCount: 1, firstPunch: '2026-11-01T06:05:00', lastPunch: '2026-11-01T06:05:00',
    suggestedShiftId: 1, newShiftId: null, newIsRestDay: true, reason: 'PrevNightOut', changed: true, needsConfirm: true,
  })
  const key = dayKey(first)
  assert.equal(pickOf(first, {}), REST)
  assert.equal(restPickedWithPunch(first, {}), true)
  assert.deepEqual(choicesToSend([first], {}), [])
  assert.deepEqual(choicesToSend([first], { [key]: '1' }), [{ employeeId: 4, workDate: '2026-11-01', shiftId: 1, isRestDay: false }])
  assert.deepEqual(visibleDays([first, worked], 'confirm', {}).map((d) => d.reason), ['PrevNightOut'])
})
