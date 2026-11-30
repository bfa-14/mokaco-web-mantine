/**
 * TABLE FEEDBACK (script 132): what the page asks of GET /api/feedback, its period, and how the summary and the stars are
 * written; and every word the page uses, in English and in Arabic. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  averageText,
  FEEDBACK_VIEW,
  feedbackQuery,
  feedbackText,
  MAX_PERIOD_DAYS,
  monthOf,
  periodDays,
  periodProblem,
  sourceOf,
  spreadQuery,
  starBars,
  starGlyphs,
  starsOf,
  whenText,
} from '../src/pages/bookings/feedbackRules.ts'
import { accessFor } from '../src/auth/routeAccess.ts'
import en from '../src/i18n/en.json' with { type: 'json' }
import ar from '../src/i18n/ar.json' with { type: 'json' }

type Tree = { [key: string]: string | Tree }

function lookup(tree: Tree, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Tree | undefined)?.[part], tree)
}

/** The {{names}} a sentence fills in, sorted, so an English and an Arabic sentence can be compared. */
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort()
}

test('the query names the period always, and the source and the stars only when they narrow the list', () => {
  assert.equal(feedbackQuery({ from: '2026-11-01', to: '2026-11-30', source: null, stars: null }), 'from=2026-11-01&to=2026-11-30')
  assert.equal(
    feedbackQuery({ from: '2026-11-01', to: '2026-11-30', source: 'qr-verdun', stars: 4 }),
    'from=2026-11-01&to=2026-11-30&source=qr-verdun&stars=4',
  )
  // A source in another case is the same source (the server stores it lower case); one it could never store is dropped.
  assert.equal(feedbackQuery({ from: '2026-11-01', to: '2026-11-30', source: ' QR_Verdun ', stars: null }), 'from=2026-11-01&to=2026-11-30&source=qr_verdun')
  assert.equal(feedbackQuery({ from: '2026-11-01', to: '2026-11-30', source: 'a&b=c', stars: 6 }), 'from=2026-11-01&to=2026-11-30')
  assert.equal(feedbackQuery({ from: '2026-11-01', to: '2026-11-30', source: '', stars: 0 }), 'from=2026-11-01&to=2026-11-30')
})

test('the stars bars ask for the period and place, never the stars filter (they are that filter)', () => {
  // November: 5★ 4, 4★ 3, 3★ 4, 2★ 1, 1★ 1. With the stars filter in it, the bars said 0 for every other number of stars.
  const filtered = { from: '2026-11-01', to: '2026-11-30', source: 'qr-verdun', stars: 4 }
  assert.equal(spreadQuery(filtered), 'from=2026-11-01&to=2026-11-30&source=qr-verdun')
  assert.equal(feedbackQuery(filtered), 'from=2026-11-01&to=2026-11-30&source=qr-verdun&stars=4')
  // No stars filter: the bars' question is the list's own, so the page asks once.
  const all = { ...filtered, stars: null }
  assert.equal(spreadQuery(all), feedbackQuery(all))
  assert.equal(spreadQuery({ ...all, source: null }), 'from=2026-11-01&to=2026-11-30')
  // and the page draws the bars from that answer
  const page = readFileSync(new URL('../src/pages/bookings/FeedbackPage.tsx', import.meta.url), 'utf8')
  assert.ok(page.includes('const bars = starBars(spread?.byStars)'))
  assert.ok(!page.includes('starBars(summary'))
})

test('a stars filter is a whole number from 1 to 5, a source the shape the server stores', () => {
  assert.deepEqual(['1', '5', ' 3 ', 2].map(starsOf), [1, 5, 3, 2])
  assert.deepEqual(['0', '6', '4.5', 'x', '', null, undefined, 3.5].map(starsOf), [null, null, null, null, null, null, null, null])
  assert.equal(sourceOf('qr-verdun'), 'qr-verdun')
  assert.equal(sourceOf('unknown'), 'unknown')
  assert.equal(sourceOf('x'.repeat(40)), 'x'.repeat(40))
  assert.equal(sourceOf('x'.repeat(41)), null)
  assert.equal(sourceOf('qr verdun'), null)
  assert.equal(sourceOf('*'), null)
  assert.equal(sourceOf(null), null)
})

test('the page opens on the month of the day it is given', () => {
  assert.deepEqual(monthOf('2026-11-30'), { from: '2026-11-01', to: '2026-11-30' })
  assert.deepEqual(monthOf('2026-12-01'), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(monthOf('2028-02-10'), { from: '2028-02-01', to: '2028-02-29' })
  assert.deepEqual(monthOf('2027-02-10'), { from: '2027-02-01', to: '2027-02-28' })
})

test('a period of at most 366 days, both ends counted, is asked; a longer one is not', () => {
  assert.equal(MAX_PERIOD_DAYS, 366)
  assert.equal(periodDays('2026-11-01', '2026-11-30'), 30)
  assert.equal(periodDays('2026-11-26', '2026-11-26'), 1)
  // Across the change to summer time: calendar days, not hours.
  assert.equal(periodDays('2027-03-01', '2027-04-30'), 61)
  assert.equal(periodProblem('2028-01-01', '2028-12-31'), null) // a leap year: 366 days
  assert.equal(periodProblem('2026-01-01', '2027-01-01'), null) // 366 days
  assert.equal(periodProblem('2026-01-01', '2027-01-02'), 'tooLong')
  assert.equal(periodProblem('2026-11-30', '2026-11-01'), 'invalid')
  assert.equal(periodProblem(null, '2026-11-01'), 'invalid')
  assert.equal(periodProblem('2026-11', '2026-11-30'), 'invalid')
})

test('the average reads to one decimal, rounded half up', () => {
  assert.equal(averageText(4.25), '4.3')
  assert.equal(averageText(4.35), '4.4')
  assert.equal(averageText(4), '4.0')
  assert.equal(averageText(3.04), '3.0')
  assert.equal(averageText(4.95), '5.0')
  assert.equal(averageText(1), '1.0')
  assert.equal(averageText(null), null)
  assert.equal(averageText(undefined), null)
  assert.equal(averageText(Number.NaN), null)
})

test('the distribution: five bars, five stars first, each with its share of the whole', () => {
  const bars = starBars({ '1': 0, '2': 1, '3': 1, '4': 4, '5': 6 })
  assert.deepEqual(bars.map((bar) => bar.stars), [5, 4, 3, 2, 1])
  assert.deepEqual(bars.map((bar) => bar.count), [6, 4, 1, 1, 0])
  assert.deepEqual(bars.map((bar) => bar.percent), [50, 33, 8, 8, 0])
  // Nothing yet: five empty bars, never a division by zero.
  assert.deepEqual(starBars({}).map((bar) => [bar.count, bar.percent]), [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]])
  assert.deepEqual(starBars(null).map((bar) => bar.count), [0, 0, 0, 0, 0])
  // A count that is not a number is none.
  assert.deepEqual(starBars({ '5': 2, '4': -1, '3': Number.NaN }).map((bar) => bar.percent), [100, 0, 0, 0, 0])
})

test('stars are drawn as five glyphs, the given number filled', () => {
  assert.equal(starGlyphs(4), '★★★★☆')
  assert.equal(starGlyphs(5), '★★★★★')
  assert.equal(starGlyphs(1), '★☆☆☆☆')
  assert.equal(starGlyphs(0), '☆☆☆☆☆')
  assert.equal(starGlyphs(9), '★★★★★')
  assert.equal(starGlyphs(Number.NaN), '☆☆☆☆☆')
})

test('a stored moment is shown on Beirut\'s clock, and an empty text is no text', () => {
  assert.equal(whenText('2026-11-26T12:32:00Z'), '26/11/2026 14:32')
  assert.equal(whenText('2026-11-30T22:15:00Z'), '01/12/2026 00:15')
  assert.equal(whenText('2027-07-01T08:00:00Z'), '01/07/2027 11:00')
  assert.equal(whenText(null), null)
  assert.equal(whenText('soon'), null)
  assert.equal(feedbackText('  Lovely coffee  '), 'Lovely coffee')
  assert.equal(feedbackText('   '), null)
  assert.equal(feedbackText(null), null)
})

test('the page opens for FEEDBACK_VIEW only', () => {
  assert.equal(FEEDBACK_VIEW, 'FEEDBACK_VIEW')
  assert.deepEqual(accessFor('/bookings/feedback')?.anyOf, [FEEDBACK_VIEW])
})

test('every word of the page is in both languages, with the same blanks to fill', () => {
  const page = readFileSync(new URL('../src/pages/bookings/FeedbackPage.tsx', import.meta.url), 'utf8')
  const used = [...new Set([...page.matchAll(/\bt\(\s*'([\w.]+)'/g)].map((match) => match[1]))]
  assert.ok(used.filter((key) => key.startsWith('feedback.')).length >= 20, `only ${used.length} keys found`)
  const keys = [
    ...used,
    'nav.bookings.feedback',
    `security.permissions.${FEEDBACK_VIEW}`,
    'security.modules.Bookings',
    'settings.rowTitles.FeedbackEmailTo',
    'settings.rowHints.FeedbackEmailTo',
  ]
  for (const key of keys) {
    const english = lookup(en as Tree, key)
    const arabic = lookup(ar as Tree, key)
    assert.equal(typeof english, 'string', `en ${key}`)
    assert.equal(typeof arabic, 'string', `ar ${key}`)
    assert.deepEqual(placeholders(arabic as string), placeholders(english as string), key)
    if (!['common.dash'].includes(key)) assert.ok(/[؀-ۿ]/.test(arabic as string), `ar ${key} is not Arabic: ${arabic}`)
  }
  // The hint says what an empty value and several addresses mean.
  assert.match(lookup(en as Tree, 'settings.rowHints.FeedbackEmailTo') as string, /;/)
  assert.match(lookup(en as Tree, 'settings.rowHints.FeedbackEmailTo') as string, /Empty: feedback is only stored/)
})
