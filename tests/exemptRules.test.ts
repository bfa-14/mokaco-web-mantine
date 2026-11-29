/**
 * "NO SALARY, ATTENDANCE OR ROSTER" (script 124): the roster and the attendance pickers never offer somebody exempt, and
 * the message after turning the setting on names only what was really removed. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exemptCardMode, exemptCountLines, withoutExempt } from '../src/pages/hr/exemptRules.ts'

test('somebody exempt is left out of a list, everybody else keeps their place', () => {
  const people = [
    { employeeId: 3, isExempt: false },
    { employeeId: 1, isExempt: true },
    { employeeId: 2 },
    { employeeId: 9, isExempt: false },
  ]
  assert.deepEqual(withoutExempt(people).map((p) => p.employeeId), [3, 2, 9])
  assert.deepEqual(withoutExempt([]), [])
})

test('a list from an API without the setting (no isExempt at all) is left whole', () => {
  assert.deepEqual(withoutExempt([{ employeeId: 4 }, { employeeId: 5 }]).map((p) => p.employeeId), [4, 5])
})

test('the message lists only the counts that are not zero, roster first and payslips last', () => {
  assert.deepEqual(
    exemptCountLines({ rosterDaysRemoved: 12, attendanceDaysRemoved: 20, requestsClosed: 0, payslipsRemoved: 1 }),
    [
      { key: 'removedRoster', count: 12 },
      { key: 'removedDays', count: 20 },
      { key: 'removedPayslips', count: 1 },
    ],
  )
  assert.deepEqual(
    exemptCountLines({ rosterDaysRemoved: 3, attendanceDaysRemoved: 3, requestsClosed: 2, payslipsRemoved: 0 }),
    [
      { key: 'removedRoster', count: 3 },
      { key: 'removedDays', count: 3 },
      { key: 'requestsClosed', count: 2 },
    ],
  )
  assert.deepEqual(exemptCountLines({ rosterDaysRemoved: 0, attendanceDaysRemoved: 0, requestsClosed: 0, payslipsRemoved: 0 }), [])
})

test('the card: the permission holder edits it; anybody else sees it read-only while it is on, and not at all while it is off', () => {
  assert.equal(exemptCardMode(true, false), 'edit')
  assert.equal(exemptCardMode(true, true), 'edit')
  assert.equal(exemptCardMode(false, true), 'readOnly')
  assert.equal(exemptCardMode(false, false), 'hidden')
})
