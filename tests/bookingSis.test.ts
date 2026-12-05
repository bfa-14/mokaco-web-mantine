/**
 * BOOKINGS TO SIS (API script 133, part E), AS THE PAGES SHOW THEM: the drawer's SIS block (the state's tag, what it
 * offers to whom, when Send again asks first, when it reads again), the Whish transaction number of the payment form and
 * the refund dialog (asked once the server keeps it, read as the server reads it, "Whish · <number>" on the line),
 * Settings > SIS link > Bookings (the card's changes, the whole card saved, what stops the bookings), the bookings list
 * (the summary's bookings, ?booking=) and the server's sentences in the reader's words. Run with `npm test`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import i18next from 'i18next'
import {
  bookingParam,
  bookingSisActions,
  bookingSisBusy,
  bookingSisCardProblems,
  bookingSisCheckTone,
  bookingSisLostPayments,
  bookingSisMatchLabel,
  bookingSisMethodText,
  bookingSisNotDone,
  bookingSisPaymentTone,
  bookingSisPollMs,
  bookingSisQuiet,
  bookingSisSettingsChanged,
  bookingSisSettingsPayload,
  bookingSisTone,
  bookingSisWhere,
  defaultSisPaymentName,
  isWhishMethod,
  NO_EDITS,
  normalizeWhishNumber,
  paymentLineText,
  whishNumberAsked,
  whishNumberReady,
  whishNumberToSend,
  whishNumbersById,
} from '../src/pages/bookings/bookingSisRules.ts'
import { serverDayIso } from '../src/pages/bookings/bookingSisWords.ts'
import { sisSay, sisServerText } from '../src/pages/payroll/sisServerWords.ts'
import { sisSendTag } from '../src/pages/payroll/sisSendRules.ts'
import type { BookingSisPayment, BookingSisSettings, BookingSisView, SisSummary } from '../src/types/sis.ts'
import en from '../src/i18n/en.json' with { type: 'json' }
import ar from '../src/i18n/ar.json' with { type: 'json' }

const t = (key: string, options?: Record<string, unknown>) => (options ? `${key}${JSON.stringify(options)}` : key)
const ISO = (v: string) => `⁨${v}⁩`

function payment(over: Partial<BookingSisPayment> = {}): BookingSisPayment {
  return {
    paymentId: 31,
    amount: 30,
    isRefund: false,
    currencyCode: 'USD',
    method: 'Whish',
    sisPayment: 'Whish',
    whishTransactionNo: 'MC-1A2B3C4D-A1',
    paidUtc: '2026-12-02T09:58:00Z',
    state: 'withInvoice',
    sisPaymentNumber: null,
    message: 'Sent with the invoice INV-2026-00012.',
    ...over,
  }
}

function view(over: Partial<BookingSisView> = {}): BookingSisView {
  return {
    bookingId: 12,
    bookingRef: 'MC-1A2B3C4D',
    bookingStatus: 'Confirmed',
    featureOn: true,
    linkOn: true,
    fromDate: '2026-12-02',
    state: 'posted',
    message: 'Posted in SIS: INV-2026-00012.',
    attention: false,
    invoiceNumber: 'INV-2026-00012',
    sisInvoiceId: 55,
    postedUtc: '2026-12-02T10:01:07Z',
    lastTriedUtc: '2026-12-02T10:01:05Z',
    attempts: 1,
    retryAfterUtc: null,
    maybeInSis: false,
    date: '2026-12-02',
    sisBranch: { hrmsBranchId: 3, hrmsBranchName: 'Hamra', from: 'room', sisBranchId: 4, code: 'HAMRA', name: 'Hamra', isHeadOffice: false },
    problems: [],
    cancel: { state: 'none', message: null, doneUtc: null },
    payments: [payment()],
    notes: [],
    canSend: false,
    canCheck: true,
    needsCheckedInSis: false,
    sends: [],
    ...over,
  }
}

function settings(over: Partial<BookingSisSettings> = {}): BookingSisSettings {
  return {
    on: false,
    fromDate: null,
    changedUtc: null,
    changedBy: null,
    linkOn: true,
    defaultBranchId: null,
    defaultBranchName: null,
    rooms: [
      { roomId: 1, code: 'r1', name: 'Mokha', isActive: true, branchId: 3, branchName: 'Hamra' },
      { roomId: 2, code: 'r2', name: "Sana'a", isActive: true, branchId: null, branchName: null },
      { roomId: 3, code: 'r3', name: 'Old room', isActive: false, branchId: null, branchName: null },
    ],
    branches: [
      { branchId: 1, name: 'Main Branch - Beirut', isActive: true, sisMatch: null },
      { branchId: 3, name: 'Hamra', isActive: true, sisMatch: { sisBranchId: 4, code: 'HAMRA', name: 'Hamra', isHeadOffice: false } },
      { branchId: 5, name: 'Office', isActive: true, sisMatch: { sisBranchId: 9, code: 'HO', name: 'Head office', isHeadOffice: true } },
    ],
    paymentMethods: [
      { paymentMethodId: 1, name: 'Cash', isOnline: false, isActive: true, sisName: 'Cash', isDefault: true },
      { paymentMethodId: 3, name: 'Whish', isOnline: false, isActive: true, sisName: 'Whish', isDefault: true },
      { paymentMethodId: 5, name: 'Card (MPGS)', isOnline: true, isActive: true, sisName: 'Card', isDefault: true },
      { paymentMethodId: 6, name: 'OMT', isOnline: false, isActive: true, sisName: 'OMT transfer', isDefault: false },
    ],
    counts: { posted: 0, waiting: 0, notReady: 0, refused: 0, notAvailable: 0, attention: 0 },
    notes: [],
    ...over,
  }
}

/* ---- the drawer's SIS block ---------------------------------------------------------------------------------- */

test('the tones: posted is good, refused is bad, waiting / not available / held are amber, the rest plain', () => {
  assert.equal(bookingSisTone('posted'), 'good')
  assert.equal(bookingSisTone('refused'), 'bad')
  for (const s of ['waiting', 'notAvailable', 'notReady'] as const) assert.equal(bookingSisTone(s), 'warn')
  for (const s of ['off', 'notIncluded', 'notSent', 'sending', 'skipped'] as const) assert.equal(bookingSisTone(s), 'plain')
  assert.equal(bookingSisPaymentTone('withInvoice'), 'good')
  assert.equal(bookingSisPaymentTone('posted'), 'good')
  assert.equal(bookingSisPaymentTone('lost'), 'bad', 'a lost answer needs a person')
  assert.equal(bookingSisPaymentTone('refused'), 'bad')
  assert.equal(bookingSisPaymentTone('waiting'), 'warn')
  assert.equal(bookingSisCheckTone('ok'), 'good')
  assert.equal(bookingSisCheckTone('alreadyInSis'), 'good')
  assert.equal(bookingSisCheckTone('refused'), 'bad')
  assert.equal(bookingSisCheckTone('failed'), 'bad')
  assert.equal(bookingSisCheckTone('notAvailable'), 'warn')
})

test('Send again and Check with SIS: where the server allows them, to SIS_LINK_ADMIN or BOOKING_MANAGE', () => {
  const v = view({ canSend: true, canCheck: true })
  assert.deepEqual(bookingSisActions(v, false, false), { send: false, check: false, askChecked: false })
  assert.deepEqual(bookingSisActions(v, true, false), { send: true, check: true, askChecked: false })
  assert.deepEqual(bookingSisActions(v, false, true), { send: true, check: true, askChecked: false })
  assert.deepEqual(bookingSisActions(view({ canSend: false, canCheck: false }), true, true), { send: false, check: false, askChecked: false })
  assert.deepEqual(bookingSisActions(null, true, true), { send: false, check: false, askChecked: false })
})

test('a payment whose answer was lost makes Send again ask first, and names that payment', () => {
  const lost = payment({ paymentId: 42, amount: 15, method: 'Cash', whishTransactionNo: null, state: 'lost' })
  const v = view({ canSend: true, needsCheckedInSis: true, attention: true, payments: [payment(), lost] })
  assert.equal(bookingSisActions(v, false, true).askChecked, true)
  assert.deepEqual(bookingSisLostPayments(v).map((p) => p.paymentId), [42])
  assert.deepEqual(bookingSisLostPayments(null), [])
})

test('the block reads again while something moves, and stops', () => {
  const now = Date.parse('2026-12-02T10:00:00Z')
  assert.equal(bookingSisPollMs(view({ state: 'sending' }), 0, now), 3000)
  assert.equal(bookingSisPollMs(view({ state: 'sending' }), 20, now), null, 'not forever')
  assert.equal(bookingSisBusy(view({ cancel: { state: 'sending', message: null, doneUtc: null } })), true)
  assert.equal(bookingSisPollMs(view({ payments: [payment({ state: 'sending' })] }), 0, now), 3000)
  // confirmed, not picked up yet: the worker sends it within a minute
  const fresh = view({ state: 'notSent', invoiceNumber: null, message: 'Not sent yet: the HRMS sends it within a minute.' })
  assert.equal(bookingSisPollMs(fresh, 0, now), 20000)
  assert.equal(bookingSisPollMs(fresh, 9, now), null)
  // a pending booking: nothing is coming
  assert.equal(bookingSisPollMs(view({ state: 'notSent', bookingStatus: 'Pending', invoiceNumber: null }), 0, now), null)
  // waiting after a lost answer: not before the wait is over
  assert.equal(bookingSisPollMs(view({ state: 'waiting', retryAfterUtc: '2026-12-02T10:03:00Z', payments: [] }), 0, now), null)
  assert.equal(bookingSisPollMs(view({ state: 'waiting', retryAfterUtc: null, payments: [] }), 0, now), 20000)
  // SIS without bookings: an hour, not polled
  assert.equal(bookingSisPollMs(view({ state: 'notAvailable', payments: [] }), 0, now), null)
  assert.equal(bookingSisPollMs(view(), 0, now), null, 'posted with every payment')
})

test('the block is one line while "Send bookings to SIS" is off and nothing was sent', () => {
  assert.equal(bookingSisQuiet(view({ state: 'off', invoiceNumber: null, sends: [] })), true)
  assert.equal(bookingSisQuiet(view({ state: 'notIncluded', invoiceNumber: null })), true)
  assert.equal(bookingSisQuiet(view({ state: 'off', invoiceNumber: 'INV-1' })), false, 'switched off after it was posted')
  assert.equal(bookingSisQuiet(view({ state: 'waiting' })), false)
})

test('where the booking goes: no branch, not matched, a SIS branch or the head office', () => {
  assert.deepEqual(bookingSisWhere(view({ sisBranch: null })), { kind: 'none' })
  assert.deepEqual(
    bookingSisWhere(view({ sisBranch: { hrmsBranchId: 1, hrmsBranchName: 'Main Branch - Beirut', from: 'default', sisBranchId: null, code: null, name: null, isHeadOffice: false } })),
    { kind: 'unmatched', hrms: 'Main Branch - Beirut', from: 'default' },
  )
  assert.deepEqual(bookingSisWhere(view()), { kind: 'matched', hrms: 'Hamra', from: 'room', sis: 'Hamra (HAMRA)', headOffice: false })
  const ho = bookingSisWhere(view({ sisBranch: { hrmsBranchId: 5, hrmsBranchName: 'Office', from: 'room', sisBranchId: 9, code: 'HO', name: 'Head office', isHeadOffice: true } }))
  assert.equal(ho.kind === 'matched' && ho.headOffice, true)
})

/* ---- the Whish transaction number ----------------------------------------------------------------------------- */

test('the Whish number is read as the server reads it', () => {
  assert.deepEqual(normalizeWhishNumber(' 7788 9901 '), { number: '77889901', problem: null })
  assert.deepEqual(normalizeWhishNumber('٧٧٨٨٩٩٠١'), { number: '77889901', problem: null }, 'Arabic-Indic digits')
  assert.deepEqual(normalizeWhishNumber('۱۲۳'), { number: '123', problem: null }, 'Persian digits')
  assert.deepEqual(normalizeWhishNumber('MC-1A2B3C4D-A1'), { number: 'MC-1A2B3C4D-A1', problem: null })
  assert.deepEqual(normalizeWhishNumber('a/b_c.d'), { number: 'a/b_c.d', problem: null })
  assert.deepEqual(normalizeWhishNumber(''), { number: null, problem: null })
  assert.deepEqual(normalizeWhishNumber('   '), { number: null, problem: null })
  assert.deepEqual(normalizeWhishNumber('x'.repeat(51)), { number: null, problem: 'tooLong' })
  assert.deepEqual(normalizeWhishNumber('1'.repeat(50)), { number: '1'.repeat(50), problem: null })
  assert.deepEqual(normalizeWhishNumber('12#34'), { number: null, problem: 'chars' })
  assert.deepEqual(normalizeWhishNumber('رقم'), { number: null, problem: 'chars' })
})

test('the form asks for the Whish number for Whish, once the server keeps it', () => {
  assert.equal(isWhishMethod(' WHISH '), true)
  assert.equal(isWhishMethod('Whish Money'), false)
  assert.equal(whishNumberAsked('Whish', { sis: { state: 'off' } }), true)
  assert.equal(whishNumberAsked('Whish', null), true, 'the detail not read: asked, the server decides')
  assert.equal(whishNumberAsked('Whish', { sis: null }), false, 'a database without script 133')
  assert.equal(whishNumberAsked('Whish', {}), false, 'an older API')
  assert.equal(whishNumberAsked('Cash', { sis: { state: 'off' } }), false)
  assert.equal(whishNumberAsked(null, null), false)
  assert.equal(whishNumberReady(true, ''), false)
  assert.equal(whishNumberReady(true, '12#'), false)
  assert.equal(whishNumberReady(true, ' 123 '), true)
  assert.equal(whishNumberReady(false, ''), true)
  assert.equal(whishNumberToSend(true, ' 123 '), '123')
  assert.equal(whishNumberToSend(false, '123'), null, 'never sent with another method')
  assert.equal(whishNumberToSend(true, '  '), null)
})

test('a payment line reads "Whish · <number>", then a reference that says something else', () => {
  assert.equal(paymentLineText('Whish', '77889901', null), 'Whish · 77889901')
  assert.equal(paymentLineText('Whish', '77889901', 'deposit'), 'Whish · 77889901 · deposit')
  assert.equal(paymentLineText('Whish', 'MC-1-A1', 'MC-1-A1'), 'Whish · MC-1-A1', 'not said twice')
  assert.equal(paymentLineText('Cash', null, 'till 2'), 'Cash · till 2')
  assert.equal(paymentLineText('Cash', null, '  '), 'Cash')
  const byId = whishNumbersById([{ paymentId: 1, whishTransactionNo: '9' }, { paymentId: 2, whishTransactionNo: null }, { paymentId: 3 }])
  assert.deepEqual([...byId.entries()], [[1, '9']])
  assert.equal(whishNumbersById(undefined).size, 0)
})

/* ---- Settings > SIS link > Bookings ---------------------------------------------------------------------------- */

test('the card saves all of itself: the switch, "Bookings belong to", every room, every method (blank = default)', () => {
  const v = settings()
  assert.equal(bookingSisSettingsChanged(v, NO_EDITS), false)
  assert.deepEqual(bookingSisSettingsPayload(v, NO_EDITS), {
    on: false,
    defaultBranchId: null,
    rooms: [
      { roomId: 1, branchId: 3 },
      { roomId: 2, branchId: null },
      { roomId: 3, branchId: null },
    ],
    paymentMethods: [
      { paymentMethodId: 1, sisName: null },
      { paymentMethodId: 3, sisName: null },
      { paymentMethodId: 5, sisName: null },
      { paymentMethodId: 6, sisName: 'OMT transfer' },
    ],
  })
  const edits = { on: true, defaultBranchId: 3, rooms: { 1: null, 2: 5 }, methods: { 3: ' Whish wallet ', 6: '', 1: 'Cash' } }
  const payload = bookingSisSettingsPayload(v, edits)
  assert.equal(payload.on, true)
  assert.equal(payload.defaultBranchId, 3)
  assert.deepEqual(payload.rooms, [
    { roomId: 1, branchId: null },
    { roomId: 2, branchId: 5 },
    { roomId: 3, branchId: null },
  ])
  assert.deepEqual(payload.paymentMethods, [
    { paymentMethodId: 1, sisName: null },          // typed as the default: kept the default
    { paymentMethodId: 3, sisName: 'Whish wallet' },
    { paymentMethodId: 5, sisName: null },
    { paymentMethodId: 6, sisName: null },          // cleared: back to the default
  ])
  assert.equal(bookingSisSettingsChanged(v, edits), true)
  // a change typed back to what is held is no change
  assert.equal(bookingSisSettingsChanged(v, { rooms: { 1: 3 }, methods: { 6: 'OMT transfer' } }), false)
})

test('the SIS name box: blank while it is the default, the saved name otherwise; Card (MPGS) goes as Card', () => {
  const v = settings()
  assert.equal(bookingSisMethodText(v, NO_EDITS, 5), '')
  assert.equal(bookingSisMethodText(v, NO_EDITS, 6), 'OMT transfer')
  assert.equal(bookingSisMethodText(v, { rooms: {}, methods: { 5: 'Visa' } }, 5), 'Visa')
  assert.equal(defaultSisPaymentName('Card (MPGS)'), 'Card')
  assert.equal(defaultSisPaymentName(' Whish '), 'Whish')
})

test('what stops the bookings: a branch not matched with SIS, active rooms with no branch and no "Bookings belong to"', () => {
  const v = settings()
  let p = bookingSisCardProblems(v, NO_EDITS)
  assert.deepEqual(p.unmatched, [])
  assert.deepEqual(p.roomsWithoutBranch, ["Sana'a"], 'the inactive room does not count')
  p = bookingSisCardProblems(v, { defaultBranchId: 1, rooms: {}, methods: {} })
  assert.deepEqual(p.roomsWithoutBranch, [])
  assert.deepEqual(p.unmatched.map((b) => b.name), ['Main Branch - Beirut'])
  p = bookingSisCardProblems(v, { defaultBranchId: 5, rooms: { 1: 1 }, methods: {} })
  assert.deepEqual(p.unmatched.map((b) => b.name), ['Main Branch - Beirut'])
  assert.equal(bookingSisMatchLabel(v.branches[1], 'Head office'), 'Hamra (HAMRA)')
  assert.equal(bookingSisMatchLabel(v.branches[2], 'HEAD'), 'HEAD')
  assert.equal(bookingSisMatchLabel(v.branches[0], 'Head office'), null)
})

/* ---- the bookings list ---------------------------------------------------------------------------------------- */

test('the list marks the bookings the summary lists, and ?booking= names one', () => {
  const summary: SisSummary = {
    payrollRuns: { count: 0, items: [] },
    bookings: {
      count: 2,
      items: [
        { bookingId: 1037, bookingRef: 'MC-86838C6F', state: 'Waiting', message: 'Match the branch Main Branch - Beirut with SIS first.', path: '/bookings/list?booking=1037' },
        { bookingId: 1039, bookingRef: 'MC-A661A41D', state: 'PaymentLost', message: 'x', path: '/bookings/list?booking=1039' },
      ],
    },
    since: null,
  }
  assert.deepEqual([...bookingSisNotDone(summary).entries()], [
    [1037, { state: 'Waiting', message: 'Match the branch Main Branch - Beirut with SIS first.' }],
    [1039, { state: 'PaymentLost', message: 'x' }],
  ])
  assert.equal(bookingSisNotDone(null).size, 0)
  assert.equal(bookingParam('1037'), 1037)
  for (const bad of [null, '', '0', '-1', 'abc', '12.5', '1'.repeat(12)]) assert.equal(bookingParam(bad), null, String(bad))
})

/* ---- the server's sentences ----------------------------------------------------------------------------------- */

test('the server days read as ISO days for the Arabic', () => {
  assert.equal(serverDayIso('2 Dec 2026'), '2026-12-02')
  assert.equal(serverDayIso('12 Jan 2027'), '2027-01-12')
  assert.equal(serverDayIso('someday'), 'someday')
})

test('the states, refusals, checks and Whish refusals of the server are worded by the page', () => {
  const K = 'sis.booking.server.'
  const cases: [string, string][] = [
    ['Not sent: "Send bookings to SIS" is off (Settings > SIS link).', `${K}off`],
    ['Not sent: a booking goes to SIS once it is confirmed.', `${K}notConfirmed`],
    ['Not sent yet: the HRMS sends it within a minute.', `${K}notPickedUp`],
    ['Waiting: the SIS link is off.', `${K}linkOff`],
    ['Waiting to be sent to SIS.', `${K}waiting`],
    ['Being sent to SIS right now.', `${K}sending`],
    ['Cancelled before it was sent to SIS: nothing was sent.', `${K}cancelledBefore`],
    ["Nothing to invoice: the booking's total is 0.", `${K}zeroTotal`],
    ['Choose the branch of bookings on the SIS link page.', `${K}noBranch`],
    ['Answer lost: check the payment in SIS before sending it again.', `${K}lostPayment`],
    ['Refunds are not sent to SIS: SIS has no way to receive them yet. Record them in SIS by hand.', `${K}refundsNote`],
    ['A no-show keeps its invoice in SIS: nothing more is sent for it.', `${K}noShowNote`],
    ['Goes to SIS with the invoice.', `${K}goesWithInvoice`],
    ['Sent to SIS once the invoice is there.', `${K}afterInvoice`],
    ['Refunds are not sent to SIS.', `${K}refundNotSent`],
    ['"Send bookings to SIS" is off. Turn it on in Settings > SIS link first.', `${K}sendOff`],
    ['The SIS link is off. Turn it on in Settings > SIS link first.', `${K}sendLinkOff`],
    ['This booking is not confirmed: a booking goes to SIS once it is confirmed.', `${K}sendNotConfirmed`],
    ['This booking was cancelled before it was sent to SIS: nothing is sent.', `${K}sendCancelledBefore`],
    ['This booking is being sent to SIS right now. Wait a moment and look again.', `${K}sendBusy`],
    ['Sending a booking to SIS needs the SIS link permission or the booking management permission.', `${K}sendForbidden`],
    ['Enter the Whish transaction number.', `${K}whishRequired`],
    ['The Whish transaction number can be at most 50 characters.', `${K}whishTooLong`],
    ['The Whish transaction number can hold only letters, digits and - _ / .', `${K}whishChars`],
    ['A Whish transaction number goes only with a Whish payment.', `${K}whishOnlyWhish`],
    ['Saved. Bookings are not sent to SIS.', `${K}savedOff`],
    ['A SIS payment method name can be at most 100 characters.', `${K}sisNameTooLong`],
    // the review's fixes: a no-show never confirmed (E-1), cancelled while it waited after a lost answer (E-4)
    ['Not sent: it was marked a no-show without being confirmed, so there is nothing to invoice.', `${K}noShowNotConfirmed`],
    ['This booking was marked a no-show without being confirmed: nothing is sent to SIS.', `${K}sendNoShowNotConfirmed`],
    ['Cancelled before it reached SIS (SIS does not have it): nothing more is sent.', `${K}cancelledBeforeSis`],
  ]
  for (const [text, key] of cases) assert.equal(sisServerText(text, t), key, text)
})

test('the sentences with a reference, a number, a day, a time or SIS\'s words keep them isolated', () => {
  const K = 'sis.booking.server.'
  assert.equal(sisSay('Posted in SIS: INV-2026-00012.', t), `${K}posted${JSON.stringify({ number: ISO('INV-2026-00012') })}`)
  assert.equal(sisSay('Already in SIS: INV-2026-00015.', t), `${K}already${JSON.stringify({ number: ISO('INV-2026-00015') })}`)
  assert.equal(sisSay('Sent with the invoice INV-2026-00012.', t), `${K}withInvoice${JSON.stringify({ number: ISO('INV-2026-00012') })}`)
  assert.equal(sisSay('Posted in SIS: RCT-2026-00033.', t), `${K}posted${JSON.stringify({ number: ISO('RCT-2026-00033') })}`)
  assert.equal(sisSay('Cancelled in SIS: INV-2026-00013.', t), `${K}cancelled${JSON.stringify({ number: ISO('INV-2026-00013') })}`)
  assert.equal(
    sisSay('Not sent: made before bookings were sent to SIS (from 2 Dec 2026).', t),
    `${K}notIncluded${JSON.stringify({ day: ISO('2 Dec 2026'), dayIso: ISO('2026-12-02') })}`,
  )
  assert.equal(
    sisSay('Saved. Bookings created from 2 Dec 2026 are sent to SIS.', t),
    `${K}savedOn${JSON.stringify({ day: ISO('2 Dec 2026'), dayIso: ISO('2026-12-02') })}`,
  )
  assert.equal(
    sisSay('SIS refused: date: You can only enter transactions for today (Wed 2 Dec 2026).', t),
    `${K}refused${JSON.stringify({ sisText: ISO('date: You can only enter transactions for today (Wed 2 Dec 2026).') })}`,
  )
  assert.equal(
    sisSay('SIS checked booking MC-DB9D6530 and found nothing wrong (a check: nothing was saved).', t),
    `${K}checkOk${JSON.stringify({ ref: ISO('MC-DB9D6530') })}`,
  )
  assert.equal(
    sisSay('SIS already has booking MC-1 (INV-9) (a check: nothing was saved).', t),
    `${K}checkAlready${JSON.stringify({ ref: ISO('MC-1'), number: ISO('INV-9') })}`,
  )
  assert.equal(
    sisSay('This Whish transaction number is already recorded on booking MC-DB9D6530 (payment of 12.00 USD on 2 Dec 2026).', t),
    `${K}whishTaken${JSON.stringify({ ref: ISO('MC-DB9D6530'), amount: ISO('12.00 USD'), day: ISO('2 Dec 2026'), dayIso: ISO('2026-12-02') })}`,
  )
  assert.match(sisSay('This Whish transaction number is already recorded on booking MC-1 (refund of 5.00 USD on 2 Dec 2026).', t), /^sis\.booking\.server\.whishTakenRefund/)
  assert.equal(
    sisSay('Answer lost: check the payment of 30.00 USD (Whish · MC-1A2B3C4D-A1) in SIS before sending it again.', t),
    `${K}sendLostWhish${JSON.stringify({ amount: ISO('30.00 USD'), number: ISO('MC-1A2B3C4D-A1') })}`,
  )
  assert.equal(sisSay('Answer lost: check the payment of 15.00 USD in SIS before sending it again.', t), `${K}sendLost${JSON.stringify({ amount: ISO('15.00 USD') })}`)
  assert.equal(
    sisSay('SIS may still be saving the last attempt. Send again after 10:04 (UTC): SIS never takes a booking twice.', t),
    `${K}sendWait${JSON.stringify({ time: ISO('10:04') })}`,
  )
  assert.equal(sisSay('Nothing to send: booking MC-1A2B3C4D is in SIS with every payment.', t), `${K}sendNothing${JSON.stringify({ ref: ISO('MC-1A2B3C4D') })}`)
  assert.equal(
    sisSay('This booking was made before bookings were sent to SIS (from 2 Dec 2026): it is not sent.', t),
    `${K}sendNotIncluded${JSON.stringify({ day: ISO('2 Dec 2026'), dayIso: ISO('2026-12-02') })}`,
  )
  assert.equal(sisSay('This room does not exist: 9. Reload the page.', t), `${K}unknownRoom${JSON.stringify({ id: ISO('9') })}`)
  assert.equal(sisSay('This HRMS branch does not exist: 9. Reload the page.', t), `${K}unknownBranch${JSON.stringify({ id: ISO('9') })}`)
})

test('a sentence inside a sentence is worded too: SIS without bookings, the module off, a lost answer, a retry', () => {
  const K = 'sis.booking.server.'
  assert.equal(
    sisSay('Waiting: SIS does not have bookings yet (it answered "not found" to the bookings import). The HRMS tries again every hour.', t),
    `${K}notAvailable${JSON.stringify({ why: `${K}notYet` })}`,
  )
  const moduleOff = sisSay(
    'Waiting: This part of SIS is switched off for the company (SIS says: "This feature is not switched on for your company."). It must be switched on in SIS first. The HRMS tries again every hour.',
    t,
  )
  assert.equal(moduleOff, `${K}notAvailable${JSON.stringify({ why: `${K}moduleOff${JSON.stringify({ sisText: ISO('This feature is not switched on for your company.') })}` })}`)
  // the lost import with SIS's error in brackets: the error is the client's sentence, worded too
  assert.equal(
    sisSay("SIS's answer was lost. The HRMS asks again after 07:31 (UTC); SIS never takes a booking twice. (SIS is not working right now (error 502). Try again later.)", t),
    `${K}lostImportWhy${JSON.stringify({ time: ISO('07:31'), why: `sis.server.serverError${JSON.stringify({ status: ISO('502') })}` })}`,
  )
  assert.equal(sisSay("SIS's answer was lost. The HRMS asks again after 07:31 (UTC); SIS never takes a booking twice.", t), `${K}lostImport${JSON.stringify({ time: ISO('07:31') })}`)
  assert.equal(
    sisSay('SIS (localhost) did not answer in time. Try again later. The HRMS tries again in a minute.', t),
    `${K}retryMinute${JSON.stringify({ why: `sis.server.timeout${JSON.stringify({ host: ISO('localhost') })}` })}`,
  )
  // an unknown reason inside stays as the server wrote it, isolated
  assert.equal(sisSay('Waiting: Something new happened.', t), `${K}waitingFor${JSON.stringify({ why: ISO('Something new happened.') })}`)
  // Send again's answer: the invoice, then the payment that is not done
  assert.equal(
    sisSay('Posted in SIS: INV-2026-00014. Payment of 15.00: Answer lost: check the payment in SIS before sending it again.', t),
    `${K}posted${JSON.stringify({ number: ISO('INV-2026-00014') })} ${K}paymentOf${JSON.stringify({ amount: ISO('15.00'), said: `${K}lostPayment` })}`,
  )
  assert.equal(
    sisSay('Posted in SIS: INV-2026-00013. Waiting to be cancelled in SIS.', t),
    `${K}posted${JSON.stringify({ number: ISO('INV-2026-00013') })} ${K}cancelWaiting`,
  )
  // SIS does not know a booking's payment, with SIS's words
  assert.equal(
    sisSay('SIS does not know the payment of booking MC-1 (it answered "not found": No such booking.). Check the booking in SIS.', t),
    `${K}unknownSisSays${JSON.stringify({ what: `${K}what.payment${JSON.stringify({ ref: ISO('MC-1') })}`, sisText: ISO('No such booking.') })}`,
  )
})

test('anything else is left to the server\'s words, and the payroll sentences keep their own', () => {
  assert.equal(sisServerText('A sentence this page does not know.', t), null)
  assert.equal(sisSay('A sentence this page does not know.', t), 'A sentence this page does not know.')
  assert.match(sisSay('SIS refused: Row 1 - date: closed. Nothing was saved.', t), /^sis\.server\.sendRefused/, 'the payroll log sentence first')
  assert.match(sisSay('Match the branch Verdun with SIS first.', t), /^sis\.run\.problem\.matchFirst/)
})

test('a booking check that found nothing wrong is a good tag in the send log', () => {
  const row = { outcome: 'NotSaved' as const, dryRun: true, stoppedBeforeAnswer: false }
  assert.deepEqual(sisSendTag({ ...row, message: 'SIS checked booking MC-1 and found nothing wrong (a check: nothing was saved).' }), {
    key: 'sis.sends.outcome.checked',
    tone: 'good',
  })
  assert.equal(sisSendTag({ ...row, message: 'SIS already has booking MC-1 (a check: nothing was saved).' }).tone, 'warn')
})

/* ---- every word in both languages ------------------------------------------------------------------------------ */

type Dict = { [key: string]: string | Dict }

function leaves(dict: Dict, prefix = ''): string[] {
  return Object.entries(dict).flatMap(([k, v]) => (typeof v === 'string' ? [`${prefix}${k}`] : leaves(v, `${prefix}${k}.`)))
}

function at(dict: Dict, path: string): Dict {
  let d: string | Dict = dict
  for (const p of path.split('.')) d = (d as Dict)[p]
  return d as Dict
}

test('every bookings-to-SIS word is in English and in Arabic, and the Arabic is Arabic', async () => {
  for (const area of ['sis.booking', 'sis.bookings', 'booking.whish']) {
    const enKeys = leaves(at(en as Dict, area)).filter((k) => !/_(zero|two|few|many)$/.test(k))
    const arKeys = new Set(leaves(at(ar as Dict, area)))
    for (const k of enKeys) assert.ok(arKeys.has(k), `ar ${area}.${k}`)
  }
  const i18n = i18next.createInstance()
  await i18n.init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: 'ar', fallbackLng: 'en', interpolation: { escapeValue: false } })
  const arT = i18n.getFixedT('ar')
  // a whole refusal and a state, as the drawer and the payment form show them
  const said = sisSay('Enter the Whish transaction number.', arT)
  assert.ok(/[؀-ۿ]/.test(said), said)
  const taken = sisSay('This Whish transaction number is already recorded on booking MC-DB9D6530 (payment of 12.00 USD on 2 Dec 2026).', arT)
  assert.match(taken, /2026-12-02/)
  assert.match(taken, /MC-DB9D6530/)
  assert.ok(/[؀-ۿ]/.test(taken))
  const hourly = sisSay('Waiting: SIS does not have bookings yet (it answered "not found" to the bookings import). The HRMS tries again every hour.', arT)
  assert.ok(/[؀-ۿ]/.test(hourly) && !/does not have/.test(hourly), hourly)
})
