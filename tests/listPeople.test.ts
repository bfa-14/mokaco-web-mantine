/**
 * WHO A LIST OFFERS (script 134): people who have left and people set to "No salary, attendance or roster" are left out
 * of the roster, Daily attendance and the employee dropdowns unless the settings show them again. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { employedBetween, peopleIn, peopleNow } from '../src/hr/listPeople.ts'

const OFF = { showLeavers: false, showExempt: false }

/** December 2026: a worker, one who left in November, one who leaves on the 10th, one who starts in January, the owner. */
const people = [
  { employeeId: 1, hireDate: '2020-01-01T00:00:00', terminationDate: null },
  { employeeId: 2, hireDate: '2021-03-01T00:00:00', terminationDate: '2026-11-20T00:00:00' },
  { employeeId: 3, hireDate: '2022-05-01T00:00:00', terminationDate: '2026-12-10T00:00:00' },
  { employeeId: 4, hireDate: '2027-01-04T00:00:00', terminationDate: null },
  { employeeId: 5, hireDate: '2019-01-01T00:00:00', terminationDate: null, isExempt: true },
]
const ids = (list: { employeeId: number }[]) => list.map((p) => p.employeeId)

test('a month lists the people employed on one of its days, never the owner', () => {
  assert.deepEqual(ids(peopleIn(people, OFF, '2026-12-01', '2026-12-31')), [1, 3])
  // November: the November leaver is still there, the December one too
  assert.deepEqual(ids(peopleIn(people, OFF, '2026-11-01', '2026-11-30')), [1, 2, 3])
  // January: the new hire, not the leaver of the 10th
  assert.deepEqual(ids(peopleIn(people, OFF, '2027-01-01', '2027-01-31')), [1, 4])
})

test('the first and the last day count: hired on the last day, gone on the first', () => {
  assert.equal(employedBetween({ employeeId: 1, hireDate: '2026-12-31', terminationDate: null }, '2026-12-01', '2026-12-31'), true)
  assert.equal(employedBetween({ employeeId: 1, hireDate: '2020-01-01', terminationDate: '2026-12-01' }, '2026-12-01', '2026-12-31'), true)
  assert.equal(employedBetween({ employeeId: 1, hireDate: '2020-01-01', terminationDate: '2026-11-30' }, '2026-12-01', '2026-12-31'), false)
  assert.equal(employedBetween({ employeeId: 1, hireDate: '2027-01-01', terminationDate: null }, '2026-12-01', '2026-12-31'), false)
  assert.equal(employedBetween({ employeeId: 1 }, '2026-12-01', '2026-12-31'), true)
})

test('somebody kept (on the roster, chosen, the current manager) is listed whatever the rules say', () => {
  assert.deepEqual(ids(peopleIn(people, OFF, '2026-12-01', '2026-12-31', { keep: [2, null, undefined, 5] })), [1, 2, 3, 5])
  assert.deepEqual(ids(peopleNow(people, OFF, '2026-12-08', { keep: [2] })), [1, 2, 3, 4])
})

test('the settings show leavers and the owner again', () => {
  assert.deepEqual(ids(peopleIn(people, { showLeavers: true, showExempt: false }, '2026-12-01', '2026-12-31')), [1, 2, 3, 4])
  assert.deepEqual(ids(peopleIn(people, { showLeavers: false, showExempt: true }, '2026-12-01', '2026-12-31')), [1, 3, 5])
  assert.deepEqual(ids(peopleIn(people, { showLeavers: true, showExempt: true }, '2026-12-01', '2026-12-31')), [1, 2, 3, 4, 5])
})

test('today lists whoever has not left before today; a starter later is set up ahead; the last day is still here', () => {
  assert.deepEqual(ids(peopleNow(people, OFF, '2026-12-08')), [1, 3, 4])
  assert.deepEqual(ids(peopleNow(people, OFF, '2026-12-10')), [1, 3, 4])
  assert.deepEqual(ids(peopleNow(people, OFF, '2026-12-11')), [1, 4])
})

test('where the owner takes part (a branch manager, a device PIN) he stays listed', () => {
  assert.deepEqual(ids(peopleNow(people, OFF, '2026-12-08', { keepExempt: true })), [1, 3, 4, 5])
  assert.deepEqual(ids(peopleIn(people, OFF, '2026-12-01', '2026-12-31', { keepExempt: true })), [1, 3, 5])
})

test('a list from an API without the scripts (no isExempt, no dates) is left whole', () => {
  const old = [{ employeeId: 7 }, { employeeId: 8 }]
  assert.deepEqual(ids(peopleIn(old, OFF, '2026-12-01', '2026-12-31')), [7, 8])
  assert.deepEqual(ids(peopleNow(old, OFF, '2026-12-08')), [7, 8])
})
