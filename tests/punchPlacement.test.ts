/**
 * Punches on the right day (script 131): the Punches section's lines and menu, the placement preview, "do the same for
 * the following days", the check card, an out-only day, the server's sentences, and the en / ar dictionaries holding
 * the same keys. With the app's real English and Arabic words. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  autoReasonWords,
  checkMayBeExcused,
  followingDaysWords,
  isOutOnly,
  keyWords,
  manualDayOf,
  missingRoute,
  openChecksByDay,
  outOnlyWords,
  overtimeWords,
  pairingOf,
  previewCells,
  previewDayState,
  punchCheckTexts,
  punchDay,
  punchDayShort,
  punchKeysLine,
  punchLine,
  myDecisionType,
  punchMenu,
  punchMenuLabel,
  punchServerText,
  punchTimeWords,
  serverDayWords,
} from '../src/pages/attendance/punchPlacement.ts'
import type { PreviewFormat, PunchWords } from '../src/pages/attendance/punchPlacement.ts'
import { missingSide } from '../src/pages/attendance/missingPunch.ts'
import type { DayPunch, DayPunchesDay, PunchCheck, PunchDayFigures } from '../src/types/attendance.ts'

type Dict = { [key: string]: string | Dict }
const load = (lang: string): Dict => JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), 'utf-8')) as Dict

/** A key as i18next finds it (plural forms by CLDR); a missing key throws, so a sentence absent from a language fails. */
function translator(dict: Dict, lang: string) {
  const plural = new Intl.PluralRules(lang)
  const lookup = (key: string): string | undefined => {
    let node: string | Dict | undefined = dict
    for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined
    return typeof node === 'string' ? node : undefined
  }
  return (key: string, options: Record<string, unknown> = {}): string => {
    let text = lookup(key)
    if (text === undefined && typeof options.count === 'number') text = lookup(`${key}_${plural.select(options.count)}`)
    if (text === undefined) throw new Error(`missing translation: ${key}`)
    return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options[name] ?? `{{${name}}}`))
  }
}

const words = (lang: 'en' | 'ar'): PunchWords => {
  const locale = lang === 'en' ? 'en' : 'ar-u-nu-latn'
  return {
    t: translator(load(lang), lang),
    day: (d) => punchDay(d, locale),
    shortDay: (d) => punchDayShort(d, locale),
    minutes: (m) => `${m} min`,
    locale,
  }
}
const en = words('en')
const ar = words('ar')
/** Without the direction marks, to compare with plain text. */
const plain = (text: string) => text.replace(/[⁨⁩]/g, '')

const punch = (over: Partial<DayPunch>): DayPunch => ({
  rawLogId: 1, punchTimeUtc: '2026-11-10T08:00:00', punchType: 0, source: 'Pull', deviceId: 4, deviceName: 'Verdun front door',
  serialNumber: 'ZK-1', countsOn: '2026-11-10T00:00:00', readAs: 'IN', notCounted: null, forcedBy: null, placement: null, ...over,
})
const auto = (code: 'T1' | 'T2' | 'A' | 'B' | 'R', workDate: string, role: 'IN' | 'OUT' | 'SKIP' | null = 'OUT') => ({
  source: 'Auto' as const, workDate, role, reasonCode: code, reason: `${code}: stored`, byUserId: null, byName: null, atUtc: '2026-11-30T10:12:00',
})

/* the owner's case: Evening roster on 10 Nov, the IN forgotten, the OUT at 00:40 on 11 Nov stored as check-in */
const owner: DayPunch[] = [
  punch({ rawLogId: 11, punchTimeUtc: '2026-11-11T00:40:00', punchType: 0, readAs: 'OUT', forcedBy: 'Placement', placement: auto('B', '2026-11-10T00:00:00') }),
  punch({ rawLogId: 12, punchTimeUtc: '2026-11-11T14:55:00', countsOn: '2026-11-11T00:00:00', readAs: 'IN' }),
  punch({ rawLogId: 13, punchTimeUtc: '2026-11-11T23:05:00', countsOn: '2026-11-11T00:00:00', readAs: 'OUT' }),
]

/* An evening employee, 23 to 25 Nov: his terminal's check-out keys are followed (rule T1) */
const ali: DayPunch[] = [
  punch({ rawLogId: 21, punchTimeUtc: '2026-11-23T15:45:00', countsOn: '2026-11-23T00:00:00', readAs: 'IN' }),
  punch({ rawLogId: 22, punchTimeUtc: '2026-11-24T00:16:00', punchType: 1, countsOn: '2026-11-23T00:00:00', readAs: 'OUT', forcedBy: 'Placement', placement: auto('T1', '2026-11-23T00:00:00') }),
  punch({ rawLogId: 23, punchTimeUtc: '2026-11-24T06:49:00', countsOn: '2026-11-24T00:00:00', readAs: 'IN' }),
  punch({ rawLogId: 24, punchTimeUtc: '2026-11-25T00:49:00', punchType: 1, countsOn: '2026-11-24T00:00:00', readAs: 'OUT', forcedBy: 'Placement', placement: auto('T1', '2026-11-24T00:00:00') }),
]

/* a double press: 08:00, 08:03 set aside by the rule, 16:00 */
const repeat: DayPunch[] = [
  punch({ rawLogId: 31, punchTimeUtc: '2026-11-10T08:00:00' }),
  punch({ rawLogId: 32, punchTimeUtc: '2026-11-10T08:03:00', readAs: null, notCounted: 'SetAside', placement: auto('R', '2026-11-10T00:00:00', 'SKIP') }),
  punch({ rawLogId: 33, punchTimeUtc: '2026-11-10T16:00:00', punchType: 1, readAs: 'OUT' }),
]

test('days and times are said against the drawer\'s day', () => {
  assert.equal(punchDay('2026-11-10T00:00:00', 'en'), 'Tue 10 Nov')
  assert.equal(punchDayShort('2026-11-10', 'en'), '10 Nov')
  assert.equal(punchTimeWords('2026-11-11T00:40:00', '2026-11-10', en), '00:40 the next day')
  assert.equal(punchTimeWords('2026-11-09T23:10:00', '2026-11-10', en), '23:10 the day before')
  assert.equal(punchTimeWords('2026-11-10T08:00:00', '2026-11-10T00:00:00', en), '08:00')
  assert.equal(punchTimeWords('2026-11-12T09:00:00', '2026-11-10', en), 'Thu 12 Nov 09:00')
  assert.equal(punchTimeWords(null, '2026-11-10', en), '—')
  assert.match(punchDay('2026-11-10', 'ar-u-nu-latn'), /10 نوفمبر/)
})

test('every terminal key has its words', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => keyWords(k, en.t)), [
    'Check-in key', 'Check-out key', 'Break-out key', 'Break-in key', 'Overtime-in key', 'Overtime-out key',
  ])
  assert.equal(keyWords(9, en.t), 'Key 9')
  for (const k of [0, 1, 2, 3, 4, 5, 9]) assert.ok(keyWords(k, ar.t).length > 0)
})

test('the owner\'s case: the 00:40 punch counts on 10 Nov as its time out, placed by rule B', () => {
  const line = punchLine(owner[0], '2026-11-10', owner, en)
  assert.equal(line.time, '00:40 the next day')
  assert.equal(line.key, 'Check-in key')
  assert.equal(line.terminal, 'Verdun front door')
  assert.equal(line.countsOn, 'Counts on Tue 10 Nov')
  assert.equal(line.readAs, 'Read as: time out')
  assert.deepEqual(line.badge, { kind: 'auto', text: 'Placed automatically: 10 Nov had no punch and 11 Nov reads right only without this one.' })
  assert.equal(line.note, 'A time out with no time in before it: enter the time in.')
  assert.equal(line.otherDay, false)
  // the same punch seen from 11 Nov's drawer counts on another day
  const fromNext = punchLine(owner[0], '2026-11-11', owner, en)
  assert.equal(fromNext.time, '00:40')
  assert.equal(fromNext.otherDay, true)
  // its pairing is said on its own day's drawer only (a neighbour's partner punch may be out of the list's window)
  assert.equal(fromNext.note, null)
  // 11 Nov pairs cleanly
  assert.equal(punchLine(owner[1], '2026-11-11', owner, en).note, null)
})

test('the rule\'s reasons from their codes, with the punches around them', () => {
  assert.equal(autoReasonWords(ali[3], ali, en), 'a check-out key; 24 Nov ends on an IN at 06:49 (1080 min before).')
  assert.equal(autoReasonWords(ali[1], ali, en), 'a check-out key; 23 Nov ends on an IN at 15:45 (511 min before).')
  // the open IN outside the list: the short sentence
  assert.equal(autoReasonWords(ali[3], [ali[3]], en), 'a check-out key after an open time in on 24 Nov.')
  const a = punch({ rawLogId: 41, punchTimeUtc: '2026-11-11T00:40:00', readAs: 'OUT', placement: auto('A', '2026-11-10') })
  const aIn = punch({ rawLogId: 40, punchTimeUtc: '2026-11-10T14:57:00' })
  assert.equal(autoReasonWords(a, [aIn, a], en), '10 Nov ends on an IN at 14:57 with no out (583 min before).')
  const t2 = punch({ rawLogId: 42, punchTimeUtc: '2026-11-11T00:40:00', punchType: 1, readAs: 'OUT', placement: auto('T2', '2026-11-10') })
  assert.equal(autoReasonWords(t2, [t2], en), 'a check-out key in the small hours; 10 Nov has no punch.')
  assert.equal(autoReasonWords(repeat[1], repeat, en), 'pressed again 3 min after 08:00; not counted.')
  // a code this page does not know: the stored reason, as written
  const odd = punch({ placement: { ...auto('B', '2026-11-10'), reasonCode: null, reason: 'Z: something new' } })
  assert.equal(plain(autoReasonWords(odd, [odd], en)), 'Z: something new')
  // every reason exists in Arabic too
  for (const p of [ali[3], a, t2, repeat[1], owner[0]]) assert.ok(autoReasonWords(p, [...ali, aIn, ...repeat, ...owner], ar).length > 0)
})

test('the repeat press reads "not counted" with its automatic badge', () => {
  const line = punchLine(repeat[1], '2026-11-10', repeat, en)
  assert.equal(line.readAs, 'Not counted')
  assert.deepEqual(line.badge, { kind: 'auto', text: 'Placed automatically: pressed again 3 min after 08:00; not counted.' })
  // a press the debounce dropped (no placement) says it on the line itself
  const debounced = punch({ rawLogId: 34, punchTimeUtc: '2026-11-10T08:00:40', readAs: null, notCounted: 'Repeat' })
  const list = [repeat[0], debounced, repeat[2]]
  assert.equal(punchLine(debounced, '2026-11-10', list, en).readAs, 'Not counted: pressed again 0 min after 08:00')
})

test('HR\'s placements name who and when, and the note typed', () => {
  const hr = punch({
    rawLogId: 51, punchTimeUtc: '2026-11-25T00:49:00', readAs: 'OUT', countsOn: '2026-11-24',
    placement: { source: 'HR', workDate: '2026-11-24', role: 'OUT', reasonCode: null, reason: 'Forgot to punch out', byUserId: 3, byName: 'Reda', atUtc: '2026-11-30T10:12:00' },
  })
  assert.equal(plain(punchLine(hr, '2026-11-24', [hr], en).badge?.text ?? ''), 'Placed by HR (Reda, 30 Nov 10:12): Forgot to punch out')
  const kept = punch({ placement: { source: 'HR', workDate: '2026-11-10', role: null, reasonCode: null, reason: null, byUserId: 3, byName: null, atUtc: '2026-11-30T10:12:00' } })
  assert.equal(punchLine(kept, '2026-11-10', [kept], en).badge?.text, 'Kept on this day by HR (30 Nov 10:12)')
  assert.ok(punchLine(hr, '2026-11-24', [hr], ar).badge?.text.includes('Reda'))
})

test('pairing: a time out after a pair is somebody who came back without punching (Ali\'s 20th)', () => {
  const on20 = { countsOn: '2026-11-20T00:00:00' }
  const day20 = [
    punch({ ...on20, rawLogId: 61, punchTimeUtc: '2026-11-20T10:19:00' }),
    punch({ ...on20, rawLogId: 62, punchTimeUtc: '2026-11-20T14:41:00', punchType: 1, readAs: 'OUT' }),
    punch({ ...on20, rawLogId: 63, punchTimeUtc: '2026-11-20T18:34:00', punchType: 1, readAs: 'OUT', forcedBy: 'Key' }),
  ]
  const pairs = pairingOf(day20)
  assert.equal(pairs.get(61), 'paired')
  assert.equal(pairs.get(62), 'paired')
  assert.equal(pairs.get(63), 'outAfterPair')
  assert.equal(
    punchLine(day20[2], '2026-11-20', day20, en).note,
    'Read as a time out: a check-out key on a terminal whose keys are followed. A time out with no time in before it (came back without punching): use Edit day with the time away.',
  )
  // a lone IN
  assert.equal(pairingOf([punch({ rawLogId: 64 })]).get(64), 'inNoOut')
  // not counted punches are left out
  assert.equal(pairingOf(repeat).has(32), false)
})

const days: DayPunchesDay[] = ['2026-11-09', '2026-11-10', '2026-11-11'].map((d) => ({
  workDate: `${d}T00:00:00`, attendanceId: 1, status: 'Present', firstInUtc: null, lastOutUtc: null, isManual: false,
  manualAtUtc: null, manualBy: null, hrNote: null, isPaid: false, pendingCorrection: false,
}))

test('the menu of a punch: only what would change something, in order', () => {
  // the next morning's first punch, still on its own day: every choice
  const first = punch({ rawLogId: 71, punchTimeUtc: '2026-11-11T00:40:00', countsOn: '2026-11-11' })
  const menu = punchMenu(first, [first], days)
  assert.deepEqual(menu.map((m) => [m.action, m.workDate, m.role]), [
    ['dayBefore', '2026-11-10', 'OUT'],
    ['keep', '2026-11-11', null],
    ['readOut', '2026-11-11', 'OUT'],
    ['skip', '2026-11-11', 'SKIP'],
  ])
  assert.equal(punchMenuLabel(menu[0], en), 'Make it the time out of Tue 10 Nov')
  assert.equal(punchMenuLabel(menu[1], en), 'Keep it on Wed 11 Nov')
  // already placed on the day before as its time out: no "make it", a "keep" and a take-back
  const placed = punchMenu(owner[0], owner, days)
  assert.deepEqual(placed.map((m) => m.action), ['keep', 'readIn', 'skip', 'takeBack'])
  // an ordinary afternoon punch is not offered "keep it" (nothing to keep it from)
  assert.deepEqual(punchMenu(owner[2], owner, days).map((m) => m.action), ['dayBefore', 'readIn', 'skip'])
  // a punch set aside can be read again
  assert.deepEqual(punchMenu(repeat[1], repeat, days).map((m) => m.action), ['dayBefore', 'keep', 'readIn', 'readOut', 'takeBack'])
})

test('a punch on a paid day cannot be taken off it; placing onto a paid day is allowed', () => {
  const paid = days.map((d) => (d.workDate.startsWith('2026-11-11') ? { ...d, isPaid: true } : d))
  const onPaid = punch({ rawLogId: 72, punchTimeUtc: '2026-11-11T00:40:00', countsOn: '2026-11-11' })
  assert.ok(punchMenu(onPaid, [onPaid], paid).filter((m) => m.action !== 'keep').every((m) => m.blocked === 'paid'))
  const paidBefore = days.map((d) => (d.workDate.startsWith('2026-11-10') ? { ...d, isPaid: true } : d))
  assert.ok(punchMenu(onPaid, [onPaid], paidBefore).every((m) => m.blocked === null))
})

test('a placement cannot be taken back off a day entered by hand (the server refuses it); the other choices stay', () => {
  // owner[0]: 00:40 placed on the 10th as its time out; the 10th then entered by hand
  const manual = days.map((d) => (d.workDate.startsWith('2026-11-10') ? { ...d, isManual: true } : d))
  const menu = punchMenu(owner[0], owner, manual)
  assert.deepEqual(menu.map((m) => [m.action, m.blocked]), [['keep', null], ['readIn', null], ['skip', null], ['takeBack', 'manual']])
  assert.ok(punchMenu(owner[0], owner, days).every((m) => m.blocked === null))
})

const fig = (over: Partial<PunchDayFigures>): PunchDayFigures => ({
  workDate: '2026-11-10T00:00:00', attendanceId: 9, status: 'Absent', firstInUtc: null, lastOutUtc: null, workedMinutes: 0,
  overtimeMinutes: 0, heldMinutes: 0, anomalies: [], checkReasons: [], isManual: false, isPaid: false, ...over,
})
const fmt: PreviewFormat = { ...en, status: (s) => s, anomaly: (a) => a }

test('the preview says every field before and after, and what changed', () => {
  const change = {
    employeeId: 5, fullName: 'Owner case', workDate: '2026-11-10T00:00:00',
    before: fig({}),
    after: fig({ status: 'Present', lastOutUtc: '2026-11-11T00:40:00', workedMinutes: 450, anomalies: ['MissingPunch'] }),
  }
  assert.deepEqual(previewCells(change, fmt), [
    { field: 'status', before: 'Absent', after: 'Present', changed: true },
    { field: 'in', before: '—', after: '—', changed: false },
    { field: 'out', before: '—', after: '00:40 the next day', changed: true },
    { field: 'worked', before: '0 min', after: '450 min', changed: true },
    { field: 'overtime', before: '0 min', after: '0 min', changed: false },
    { field: 'anomalies', before: '—', after: 'MissingPunch', changed: true },
  ])
  assert.equal(previewDayState(change), 'changed')
  assert.equal(previewDayState({ ...change, before: null }), 'created')
  assert.equal(previewDayState({ ...change, after: null }), 'removed')
  assert.equal(previewDayState({ ...change, before: fig({ isPaid: true }), after: fig({ isPaid: true }) }), 'paid')
  assert.equal(previewDayState({ ...change, after: change.before }), 'same')
  // a held long day says "held"
  assert.equal(overtimeWords(fig({ heldMinutes: 397 }), en), 'held 397 min')
  assert.equal(previewCells({ ...change, before: null }, fmt)[0].before, 'No record')
})

test('"do the same for the following days" names the punches\' own dates', () => {
  const f = (d: string) => ({ rawLogId: 1, punchTimeUtc: `${d}T00:30:00`, workDate: d })
  assert.equal(followingDaysWords(['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'].map(f), 'en'), '26, 27, 28, 29, 30 Nov')
  assert.equal(followingDaysWords(['2026-11-30', '2026-12-01', '2026-12-02'].map(f), 'en'), '30 Nov, 1, 2 Dec')
  assert.equal(followingDaysWords([], 'en'), '')
  assert.match(followingDaysWords(['2026-11-26', '2026-11-27'].map(f), 'ar-u-nu-latn'), /^26، 27 نوفمبر$/)
})

const check = (over: Partial<PunchCheck>): PunchCheck => ({
  anomalyId: 1, attendanceId: 9, employeeId: 5, fullName: 'Test Employee', workDate: '2026-11-19T00:00:00', branchId: 3, branchName: 'Verdun',
  reasons: ['LongDay'], heldMinutes: 409, decision: null, decidedBy: null, decidedAt: null, note: null,
  pairInUtc: '2026-11-19T07:22:00', pairOutUtc: '2026-11-19T22:11:00', pairMinutes: 889, shiftMinutes: 480,
  shiftName: 'Morning', shiftStartUtc: '2026-11-19T08:00:00', shiftEndUtc: '2026-11-19T16:00:00',
  suggestRawLogId: null, suggestPunchUtc: null, suggestWorkDate: null, dayBeforeWhy: null, dayBeforeInUtc: null, ...over,
})
const hm = { ...en, minutes: (m: number) => (m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m / 60} h`) }

test('the check card\'s words, one per reason (DESIGN 6.3)', () => {
  assert.deepEqual(punchCheckTexts(check({}), hm), [{
    reason: 'LongDay',
    text: '07:22 → 22:11 (14 h 49), 6 h 49 longer than the shift, no punch in between. Overtime is not counted until you decide.',
  }])
  const dayBefore = check({
    workDate: '2026-11-25T00:00:00', reasons: ['DayBefore'], suggestRawLogId: 8, suggestPunchUtc: '2026-11-25T00:49:00',
    suggestWorkDate: '2026-11-24T00:00:00', dayBeforeWhy: 'OpenIn', dayBeforeInUtc: '2026-11-24T06:49:00',
  })
  assert.equal(punchCheckTexts(dayBefore, hm)[0].text, '00:49 on Wed 25 Nov may be the time out of Tue 24 Nov (24 Nov ends on an IN at 06:49 with no out).')
  assert.equal(
    punchCheckTexts({ ...dayBefore, dayBeforeWhy: 'NoShiftNear', dayBeforeInUtc: null }, hm)[0].text,
    '00:49 on Wed 25 Nov may be the time out of Tue 24 Nov (nobody starts work at 00:49).',
  )
  assert.equal(punchCheckTexts({ ...dayBefore, dayBeforeWhy: null }, hm)[0].text, '00:49 on Wed 25 Nov may be the time out of Tue 24 Nov.')
  const off = check({ workDate: '2026-11-11T00:00:00', reasons: ['OffShift'], pairInUtc: '2026-11-11T21:55:00', pairOutUtc: '2026-11-12T06:02:00' })
  assert.equal(plain(punchCheckTexts(off, hm)[0].text), '21:55 → 06:02 the next day, outside the rostered Morning 08:00–16:00. Overtime is not counted.')
  assert.equal(checkMayBeExcused(off), false)
  assert.equal(checkMayBeExcused(check({})), true)
  // a long day with no shift to compare with, and the 29th's two reasons at once
  assert.equal(punchCheckTexts(check({ shiftMinutes: null }), hm)[0].text, '07:22 → 22:11 (14 h 49), no punch in between. Overtime is not counted until you decide.')
  assert.equal(punchCheckTexts({ ...dayBefore, reasons: ['LongDay', 'DayBefore'] }, hm).length, 2)
  for (const c of [check({}), dayBefore, off]) assert.ok(punchCheckTexts(c, { ...ar, minutes: hm.minutes })[0].text.length > 0)
})

test('the row\'s missing-punch button opens the check card while a check is open', () => {
  const open = check({ attendanceId: 9 })
  const decided = check({ attendanceId: 10, anomalyId: 2, decision: 'Excused' })
  const map = openChecksByDay([open, decided])
  assert.equal(map.get(9), open)
  assert.equal(map.has(10), false)
  assert.equal(missingRoute('in', map.get(9)), 'check')
  assert.equal(missingRoute('in', map.get(10)), 'in')
  assert.equal(missingRoute(null, undefined), null)
})

test('an out-only day: Present, no time in, a time out the next morning', () => {
  const day = { workDate: '2026-11-10T00:00:00', firstInUtc: null, lastOutUtc: '2026-11-11T00:40:00', hasAnomaly: true, status: 'Present' }
  assert.equal(missingSide(day), 'in')
  assert.equal(isOutOnly(day), true)
  assert.equal(isOutOnly({ firstIn: '2026-11-10T08:00:00', lastOut: null }), false)
  assert.equal(outOnlyWords(day.workDate, day.lastOutUtc, en.t), 'Time in missing · time out 00:40 the next morning')
  assert.equal(outOnlyWords('2026-11-20', '2026-11-20T18:34:00', en.t), 'Time in missing · time out 18:34')
  assert.ok(outOnlyWords(day.workDate, day.lastOutUtc, ar.t).includes('00:40'))
})

test('the server\'s refusals and notes in the reader\'s words; anything else is left as written', () => {
  const cases: [string, string][] = [
    ['This punch can count only on its own day or the day before.', 'This punch can count only on its own day or the day before.'],
    ["Tue 10 Nov was entered by hand. Give it back to the machine first — or choose 'Give 10 Nov back and make 00:40 its time out'.",
      "Tue 10 Nov was entered by hand. Give it back to the machine first — or choose 'Give 10 Nov back and make 00:40 its time out'."],
    ['Fri 31 Oct is paid: a punch cannot be taken off a paid day. Raise a payroll adjustment instead.',
      'Fri 31 Oct is paid: a punch cannot be taken off a paid day. Raise a payroll adjustment instead.'],
    ['30 Nov is paid: its figures stay as they were paid. 1 Dec stops counting this punch.', '30 Nov is paid: its figures stay as they were paid. 1 Dec stops counting this punch.'],
    ['Attendance is being processed; try again in a moment.', 'Attendance is being processed; try again in a moment.'],
    ["This punch is not this person's.", "This punch is not this person's."],
    ['00:40 on 11 Nov is counted on 11 Nov: make that punch the time out of 10 Nov instead (Daily attendance, the day, Punches).',
      '00:40 on 11 Nov is counted on 11 Nov: make that punch the time out of 10 Nov instead (Daily attendance, the day, Punches).'],
    ['6 following days were placed the same way.', '6 following days were placed the same way.'],
    ['1 following days were placed the same way.', '1 following day was placed the same way.'],
    ['This punch has no placement to take back.', 'This punch has no placement to take back.'],
    ['This check was answered when the day was entered by hand.', 'This check was answered when the day was entered by hand.'],
    ['This period is paid — raise a payroll adjustment instead.', 'This period is paid — raise a payroll adjustment instead.'],
    ['Sun 1 Nov is paid: a punch cannot be put back on a paid day. Raise a payroll adjustment instead.',
      'Sun 1 Nov is paid: a punch cannot be put back on a paid day. Raise a payroll adjustment instead.'],
  ]
  for (const [server, said] of cases) assert.equal(plain(punchServerText(server, en) ?? '(null)'), said, server)
  assert.equal(punchServerText('Something nobody wrote here.', en), null)
  assert.equal(punchServerText(null, en), null)
  // Arabic: every one is translated, its dates said again in Arabic
  for (const [server] of cases) {
    const said = punchServerText(server, ar)
    assert.ok(said && /[؀-ۿ]/.test(said), server)
  }
  assert.match(punchServerText('Tue 10 Nov was entered by hand. Give it back to the machine first.', ar) ?? '', /10 نوفمبر/)
  assert.equal(serverDayWords('Tue 10 Nov', 'en'), 'Tue 10 Nov')
  assert.match(serverDayWords('Tue 10 Nov', 'ar-u-nu-latn'), /^الثلاثاء 10 نوفمبر$/)
  assert.equal(serverDayWords('not a day', 'ar-u-nu-latn'), 'not a day')
})

/** Every key of a dictionary, its plural forms folded into the base key. */
function keysOf(dict: Dict, prefix = ''): Set<string> {
  const out = new Set<string>()
  for (const [k, v] of Object.entries(dict)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out.add(key.replace(/_(zero|one|two|few|many|other)$/, ''))
    else for (const inner of keysOf(v, key)) out.add(inner)
  }
  return out
}

test('English and Arabic hold the same keys (plural forms folded)', () => {
  const e = keysOf(load('en'))
  const a = keysOf(load('ar'))
  assert.deepEqual([...e].filter((k) => !a.has(k)), [], 'missing in Arabic')
  assert.deepEqual([...a].filter((k) => !e.has(k)), [], 'missing in English')
  // and the words of this feature are really there
  for (const k of ['attendance.punches.title', 'attendance.punchCheck.longDay', 'attendance.punchDryRun.title', 'attendance.devicesKeys.column',
    'attendance.daily.quick.check', 'attendance.anomalies.type.PunchCheck', 'settings.rowTitles.PunchAutoFrom']) {
    assert.ok(e.has(k) && a.has(k), k)
  }
})

test('a terminal\'s keys in words (DESIGN 6.6)', () => {
  const k = { deviceId: 4, keyUse: 'Auto' as const, cleanDays: 23, outOnLastPct: 100, outOnFirstPct: 0, trusted: true, followed: true, measuredUtc: '2026-11-30T01:00:00', setBy: null, setUtc: null }
  assert.equal(punchKeysLine(k, en.t), '23 clean days · check-out key on 100 % of time outs, 0 % of time ins — followed')
  // a clock-switched terminal: its check-out key shows up on arrivals
  assert.equal(punchKeysLine({ ...k, outOnFirstPct: 38.5, trusted: false, followed: false }, en.t), 'set by the clock — not used')
  assert.equal(punchKeysLine({ ...k, cleanDays: 13, trusted: false, followed: false }, en.t), '13 clean days — too few to decide, not used')
  // a terminal that always sends 0: measured, never trusted
  assert.equal(punchKeysLine({ ...k, outOnLastPct: 0, trusted: false, followed: false }, en.t), '23 clean days · check-out key on 0 % of time outs, 0 % of time ins — not used')
  // the owner's choice wins over the measure
  assert.equal(punchKeysLine({ ...k, keyUse: 'Ignore', followed: false }, en.t), '23 clean days · check-out key on 100 % of time outs, 0 % of time ins — not used')
  assert.equal(punchKeysLine(null, en.t), 'Not measured yet')
  assert.ok(punchKeysLine(k, ar.t).includes('23'))
})

test('a refusal about a day entered by hand says which day it is about (the give-back box is for the target only)', () => {
  // The day the punch would join: the one-step way out is offered.
  assert.equal(
    manualDayOf(
      "Tue 10 Nov was entered by hand. Give it back to the machine first — or choose 'Give 10 Nov back and make 00:40 its time out'.",
      '2026-11-10',
      '2026-11-11',
    ),
    'target',
  )
  // The day the punch counts on now: that day goes back first, on its own.
  assert.equal(manualDayOf('Wed 11 Nov was entered by hand. Give it back to the machine first.', '2026-11-10', '2026-11-11T00:00:00'), 'current')
  // "Keep it on Wed 11 Nov" for a punch the rule put on the 10th, the 11th entered by hand: the plain sentence names the
  // day it would join - the box gives the 11th back, no button offers the 10th (which was never entered by hand).
  assert.equal(manualDayOf('Wed 11 Nov was entered by hand. Give it back to the machine first.', '2026-11-11', '2026-11-10'), 'target')
  // A day that is neither (a take-back's day it would go back to): no way out offered here.
  assert.equal(manualDayOf('Thu 12 Nov was entered by hand. Give it back to the machine first.', '2026-11-11', '2026-11-10'), null)
  assert.equal(manualDayOf('Attendance is being processed; try again in a moment.', '2026-11-10'), null)
})

test('the API sentences added by the review are translated', () => {
  const words = { t: (key: string) => key, locale: 'en' }
  assert.equal(
    punchServerText('Placing punches on their day is not available yet: the database update for it has not been applied.', words),
    'attendance.punches.server.notAvailable',
  )
  assert.equal(punchServerText('The note can be at most 300 characters.', words), 'attendance.punches.server.noteTooLong')
  assert.equal(punchServerText('Device not found.', words), 'attendance.punches.server.deviceNotFound')
})

test('My attendance: a punch check that holds nothing does not say "overtime held 0m"', () => {
  assert.equal(myDecisionType({ type: 'PunchCheck', minutes: 0 }), 'PunchCheckNothingHeld')
  assert.equal(myDecisionType({ type: 'PunchCheck', minutes: null }), 'PunchCheckNothingHeld')
  assert.equal(myDecisionType({ type: 'PunchCheck', minutes: 123 }), 'PunchCheck')
  assert.equal(myDecisionType({ type: 'LateArrival', minutes: 0 }), 'LateArrival')
  assert.equal(en.t('attendance.my.type.PunchCheckNothingHeld'), 'Punches being checked')
  assert.ok(/[؀-ۿ]/.test(ar.t('attendance.my.type.PunchCheckNothingHeld')))
  assert.ok(!ar.t('attendance.my.type.PunchCheckNothingHeld').includes('0'))
})

test('a month\'s run that takes a placement away says where the punch counts again', () => {
  assert.equal(en.t('attendance.punches.reason.removed', { day: 'Sun 1 Nov' }), 'No longer placed by the rule: it counts on Sun 1 Nov again')
  assert.ok(/[؀-ۿ]/.test(ar.t('attendance.punches.reason.removed', { day: 'Sun 1 Nov' })))
})
