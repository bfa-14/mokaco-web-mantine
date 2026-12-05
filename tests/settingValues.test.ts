/**
 * A SWITCH ON THE SETTINGS PAGE IS STORED IN THE DIALECT ITS ROW ALREADY USES (QA3). Rows hold '1'/'0' or
 * 'true'/'false'; a row with no value yet gets '1'/'0', the value every reader understands (several
 * procedures test `= '1'` only). Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { boolValue, isOn, MAX_SETTING_LENGTH, punchAutoFromOf, settingRefusalWords } from '../src/pages/settings/settingValues.ts'

test('either dialect reads as on or off', () => {
  for (const v of ['1', 'true', 'TRUE', ' yes ', 'on']) assert.equal(isOn(v), true, v)
  for (const v of ['0', 'false', '', 'no', 'off', 'maybe']) assert.equal(isOn(v), false, v)
})

test('a row keeps the dialect it already has', () => {
  assert.equal(boolValue('1', false), '0')
  assert.equal(boolValue('0', true), '1')
  assert.equal(boolValue('true', false), 'false')
  assert.equal(boolValue('False', true), 'true')
})

test('a row with no value yet is written as 1 or 0', () => {
  assert.equal(boolValue('', true), '1')
  assert.equal(boolValue('  ', false), '0')
})

/* The server's refusals of a value (SettingValueRules) in the reader's language: each has its words in both dictionaries. */
type Dict = { [key: string]: string | Dict }
const load = (lang: string): Dict => JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), 'utf-8')) as Dict
const tOf = (dict: Dict) => (key: string) => {
  let node: string | Dict | undefined = dict
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined
  if (typeof node !== 'string') throw new Error(`missing key ${key}`)
  return node
}

test('a refused value is said in the reader\'s language; an unknown sentence is shown as written', () => {
  const sentences = [
    'The carry-over expiry date must be MM-DD, for example 03-31 (empty means carried days never expire).',
    'The month must be yyyy-MM, for example 2026-12 (empty means such days never block payroll).',
    'The date must be yyyy-MM-dd, for example 2026-12-01 (empty means punches are not placed or checked automatically).',
    'The time must be HH:mm, for example 04:00.',
    'The number of hours must be a whole number from 1 to 12.',
    'The number of minutes must be a whole number from 0 to 60 (0 counts every press).',
    'This value is too long: a setting holds at most 200 characters.',
  ]
  const en = tOf(load('en'))
  const ar = tOf(load('ar'))
  for (const sentence of sentences) {
    assert.equal(settingRefusalWords(sentence, en), sentence)
    assert.ok(/[\u0600-\u06FF]/.test(settingRefusalWords(sentence, ar)), sentence)
  }
  assert.equal(settingRefusalWords('That is not a setting key.', ar), '\u2068That is not a setting key.\u2069')
})

test('script 132: the refusal of FeedbackEmailTo names the entry it could not read, in either language', () => {
  const sentence =
    '"owner@mokanco" is not an e-mail address. Write one or more addresses, separated by ; or , (empty means the feedback is kept in HRMS only).'
  const en = tOf(load('en'))
  const ar = tOf(load('ar'))
  assert.equal(settingRefusalWords(sentence, en), sentence.replace('owner@mokanco', '\u2068owner@mokanco\u2069'))
  const arabic = settingRefusalWords(sentence, ar)
  assert.ok(/[\u0600-\u06FF]/.test(arabic), arabic)
  assert.ok(arabic.includes('\u2068owner@mokanco\u2069'), arabic)
  assert.ok(!arabic.includes('{{'), arabic)
})

test('a setting holds 200 characters: a longer draft is said on its row and not saved, never cut', () => {
  assert.equal(MAX_SETTING_LENGTH, 200)   // SettingValueRules.MaxValueLength
  const row = readFileSync(new URL('../src/pages/settings/SystemSettingRow.tsx', import.meta.url), 'utf-8')
  // a maxLength would cut a pasted list of addresses as silently as SQL Server did
  assert.ok(!row.includes('maxLength='), 'no maxLength on a setting box')
  // the text box and the masked one say it; the pickers and switches write short values of their own
  assert.equal(row.match(/error=\{tooLong \? t\('settings\.server\.tooLong'\) : undefined\}/g)?.length, 2)
  assert.ok(row.includes('disabled={saving || !dirty || tooLong}'))
})

test('PunchAutoFrom as the server reads it: a date, or off', () => {
  assert.equal(punchAutoFromOf(' 2026-11-01 '), '2026-11-01')
  assert.equal(punchAutoFromOf(''), '')
  assert.equal(punchAutoFromOf(null), '')
  assert.equal(punchAutoFromOf('1 Nov'), '')
})
