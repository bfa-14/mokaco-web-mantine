/**
 * A SERVER TIMESTAMP IS UTC, EVEN WITHOUT A ZONE ON THE WIRE (QA3 WEB-11).
 * '2026-10-19T21:30:00' was shown as 21:30 Beirut time; it is 00:30 on the 20th. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fmtDateTime, fmtDay, fmtDayTime, fmtLocalDate, parseUtcStamp } from '../src/pages/hr/hrFormat.ts'

// Beirut, so a zoneless string read as LOCAL time (the bug) cannot pass for UTC by accident on a UTC
// machine. node --test runs every test file in its own process: this does not leak.
process.env.TZ = 'Asia/Beirut'

test('this process really is on Beirut time (the premise of the tests below)', () => {
  assert.notEqual(new Date('2026-10-19T21:30:00').getTime(), Date.UTC(2026, 9, 19, 21, 30, 0))
})

test('a zoneless date-time is read as UTC', () => {
  assert.equal(parseUtcStamp('2026-10-19T21:30:00')?.getTime(), Date.UTC(2026, 9, 19, 21, 30, 0))
  assert.equal(parseUtcStamp('2026-10-19T21:30:00.1234567')?.getTime(), Date.UTC(2026, 9, 19, 21, 30, 0, 123))
})

test('a value that carries its zone is taken as it is', () => {
  assert.equal(parseUtcStamp('2026-10-19T21:30:00Z')?.getTime(), Date.UTC(2026, 9, 19, 21, 30, 0))
  assert.equal(parseUtcStamp('2026-10-20T00:30:00+03:00')?.getTime(), Date.UTC(2026, 9, 19, 21, 30, 0))
})

test('missing or unreadable is empty, never Invalid Date', () => {
  assert.equal(parseUtcStamp(null), null)
  assert.equal(parseUtcStamp(''), null)
  assert.equal(parseUtcStamp('not a date'), null)
  assert.equal(fmtDateTime(undefined), '')
  assert.equal(fmtLocalDate('garbage'), '')
})

test('the local date of a late-evening UTC stamp is already the next day in Beirut', () => {
  assert.equal(fmtLocalDate('2026-10-19T21:30:00', 'en-GB'), '20/10/2026')
  assert.equal(fmtDateTime('2026-10-19T21:30:00', 'en-GB'), '20/10/2026, 00:30:00')
})

test('a timestamp in the app\'s day-first shape, on the local clock, in every language', () => {
  // 10:41 UTC on 29 November is 12:41 in Beirut (winter, UTC+2)
  assert.equal(fmtDayTime('2026-11-29T10:41:00'), '29/11/2026 12:41')
  assert.equal(fmtDayTime('2026-11-29T22:30:00Z'), '30/11/2026 00:30')
  assert.equal(fmtDayTime(null), '')
  assert.equal(fmtDayTime('not a date'), '')
})

test('a calendar day (a hire date) reads day-first, with no time zone shift', () => {
  assert.equal(fmtDay('2020-01-01T00:00:00'), '01/01/2020')
  assert.equal(fmtDay('2026-11-24'), '24/11/2026')
  assert.equal(fmtDay(null), '')
  assert.equal(fmtDay(undefined), '')
})
