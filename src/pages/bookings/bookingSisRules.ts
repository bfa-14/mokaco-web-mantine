/**
 * BOOKINGS TO SIS, AS THE PAGES SHOW THEM (API script 133, part E).
 *
 * A confirmed booking goes to SIS as an invoice (with its first payment), its later payments one by one and its
 * cancellation, behind "Send bookings to SIS" (Settings > SIS link > Bookings, off by default). The server decides
 * everything; these helpers only read its answers the same way everywhere:
 *
 *   - the drawer's SIS block: the state's tag, the payment lines' tags, whether "Send again" and "Check with SIS" are
 *     offered (the server's canSend / canCheck, and SIS_LINK_ADMIN or BOOKING_MANAGE), whether Send again must ask first
 *     (a payment whose answer was lost is never sent again unasked), how often to read again while something moves;
 *   - the Whish transaction number of the payment form and the refund dialog: asked for a Whish payment (once the server
 *     keeps it: script 133), required there, read as the server reads it (spaces out, Arabic digits as 0-9, at most 50,
 *     letters, digits and - _ / . only); a payment line reads "Whish · <number>";
 *   - Settings > SIS link > Bookings: the card's edits over what the server holds, the whole card to save, the branches
 *     a room's bookings would go to and the ones not matched with SIS;
 *   - the bookings list: which bookings are not done in SIS (from the summary).
 *
 * No imports but types, and nothing that reads the browser: `npm test` runs this with Node alone.
 */
import type {
  BookingSisBranchOption,
  BookingSisCheckVerdict,
  BookingSisPayment,
  BookingSisPaymentState,
  BookingSisSettings,
  BookingSisSettingsPayload,
  BookingSisState,
  BookingSisView,
  SisSummary,
} from '../../types/sis'

export type BookingSisTone = 'good' | 'warn' | 'bad' | 'plain'

/* ---- the drawer's SIS block ----------------------------------------------------------------------------------- */

/** The tone of a booking's SIS state. */
export function bookingSisTone(state: BookingSisState): BookingSisTone {
  switch (state) {
    case 'posted':
      return 'good'
    case 'refused':
      return 'bad'
    case 'notReady':
    case 'waiting':
    case 'notAvailable':
      return 'warn'
    default:
      return 'plain'
  }
}

/** The tone of a payment line's SIS state: a lost answer needs a person as much as a refusal does. */
export function bookingSisPaymentTone(state: BookingSisPaymentState): BookingSisTone {
  switch (state) {
    case 'withInvoice':
    case 'posted':
      return 'good'
    case 'refused':
    case 'lost':
      return 'bad'
    case 'waiting':
      return 'warn'
    default:
      return 'plain'
  }
}

export function bookingSisCancelTone(state: string): BookingSisTone {
  return state === 'done' ? 'good' : state === 'refused' ? 'bad' : state === 'waiting' ? 'warn' : 'plain'
}

export function bookingSisCheckTone(verdict: BookingSisCheckVerdict): BookingSisTone {
  switch (verdict) {
    case 'ok':
    case 'alreadyInSis':
      return 'good'
    case 'refused':
    case 'failed':
      return 'bad'
    default:
      return 'warn'
  }
}

/** What the block offers: Send again and Check with SIS where the server allows them, to SIS_LINK_ADMIN or BOOKING_MANAGE;
 *  `askChecked`: a payment's answer was lost, so Send again asks the person to look in SIS first. */
export function bookingSisActions(
  view: Pick<BookingSisView, 'canSend' | 'canCheck' | 'needsCheckedInSis'> | null,
  holdsSisAdmin: boolean,
  holdsManage: boolean,
): { send: boolean; check: boolean; askChecked: boolean } {
  const may = holdsSisAdmin || holdsManage
  return {
    send: !!view?.canSend && may,
    check: !!view?.canCheck && may,
    askChecked: !!view?.needsCheckedInSis,
  }
}

/** The payments whose answer was lost: the person checks each in SIS before Send again sends it again. */
export function bookingSisLostPayments(view: Pick<BookingSisView, 'payments'> | null): BookingSisPayment[] {
  return (view?.payments ?? []).filter((p) => p.state === 'lost')
}

/** Something is being sent right now (the invoice, a payment or the cancel). */
export function bookingSisBusy(view: Pick<BookingSisView, 'state' | 'payments' | 'cancel'> | null): boolean {
  if (!view) return false
  return view.state === 'sending' || view.cancel.state === 'sending' || view.payments.some((p) => p.state === 'sending')
}

/** Read again while something moves: every 3 s while it is being sent (at most 20 times), every 20 s while the worker is
 *  about to pick it up (at most 9 times: three minutes); null = no need. */
export function bookingSisPollMs(view: BookingSisView | null, polls: number, nowMs: number): number | null {
  if (!view) return null
  if (bookingSisBusy(view)) return polls < 20 ? 3000 : null
  const soon =
    (view.state === 'notSent' && view.featureOn && view.linkOn && view.problems.length === 0 && /^(Confirmed|Completed|NoShow)$/.test(view.bookingStatus)) ||
    (view.state === 'waiting' && view.linkOn && (!view.retryAfterUtc || Date.parse(view.retryAfterUtc) <= nowMs)) ||
    view.payments.some((p) => p.state === 'waiting') ||
    view.cancel.state === 'waiting'
  return soon && polls < 9 ? 20000 : null
}

/** The block is shown whenever the server answered (a database without script 133 answers 503: no block). Nothing more
 *  than one line while "Send bookings to SIS" is off and nothing was ever sent. */
export function bookingSisQuiet(view: BookingSisView): boolean {
  return (view.state === 'off' || view.state === 'notIncluded') && !view.invoiceNumber && view.sends.length === 0
}

/** Where the booking goes in SIS, for the block: none (no branch), unmatched (match it first) or the SIS branch. */
export function bookingSisWhere(view: Pick<BookingSisView, 'sisBranch'>):
  | { kind: 'none' }
  | { kind: 'unmatched'; hrms: string; from: 'room' | 'default' }
  | { kind: 'matched'; hrms: string; from: 'room' | 'default'; sis: string; headOffice: boolean } {
  const b = view.sisBranch
  if (!b) return { kind: 'none' }
  const hrms = b.hrmsBranchName ?? `#${b.hrmsBranchId}`
  if (b.sisBranchId == null) return { kind: 'unmatched', hrms, from: b.from }
  const sis = b.code && b.name && b.code !== b.name ? `${b.name} (${b.code})` : (b.name ?? b.code ?? `#${b.sisBranchId}`)
  return { kind: 'matched', hrms, from: b.from, sis, headOffice: b.isHeadOffice }
}

/* ---- the Whish transaction number ----------------------------------------------------------------------------- */

/** The HRMS payment method that carries a Whish transaction number (the server's PaymentMethods.WhishLineName). */
export function isWhishMethod(name: string | null | undefined): boolean {
  return (name ?? '').trim().toLowerCase() === 'whish'
}

export const WHISH_NUMBER_MAX = 50

/**
 * The number as the server stores it (BookingSisRules.NormalizeWhishNumber): spaces out, Arabic-Indic and Persian digits
 * as 0-9; null when blank. `problem`: too long, or other characters than letters, digits and - _ / .
 */
export function normalizeWhishNumber(value: string | null | undefined): { number: string | null; problem: 'tooLong' | 'chars' | null } {
  if (!value || value.trim() === '') return { number: null, problem: null }
  let number = ''
  for (const ch of value.trim()) {
    if (/\s/.test(ch)) continue
    const code = ch.charCodeAt(0)
    if (code >= 0x0660 && code <= 0x0669) number += String(code - 0x0660)
    else if (code >= 0x06f0 && code <= 0x06f9) number += String(code - 0x06f0)
    else number += ch
  }
  if (number.length > WHISH_NUMBER_MAX) return { number: null, problem: 'tooLong' }
  if (!/^[A-Za-z0-9\-_/.]+$/.test(number)) return { number: null, problem: 'chars' }
  return { number, problem: null }
}

/**
 * The form asks for the Whish number when the method is Whish, unless the server is known not to keep it yet: the
 * booking's detail answered without its SIS state (`sis` null or absent = a database without script 133, where the
 * number is neither required nor stored). Unknown (the detail not read) = asked: the server decides.
 */
export function whishNumberAsked(methodName: string | null | undefined, detail: { sis?: unknown } | null | undefined): boolean {
  if (!isWhishMethod(methodName)) return false
  return detail == null || detail.sis != null
}

/** The form may be saved as far as the number goes: not asked, or a number the server would take. */
export function whishNumberReady(asked: boolean, value: string): boolean {
  if (!asked) return true
  const { number, problem } = normalizeWhishNumber(value)
  return number != null && problem == null
}

/** The body's whishTransactionNo: the typed number when asked (the server normalises it), else none. */
export function whishNumberToSend(asked: boolean, value: string): string | null {
  return asked && value.trim() !== '' ? value.trim() : null
}

/** paymentId -> Whish number, from the booking's detail (GET /api/bookings/{id}). */
export function whishNumbersById(payments: { paymentId: number; whishTransactionNo?: string | null }[] | null | undefined): Map<number, string> {
  const out = new Map<number, string>()
  for (const p of payments ?? []) if (p.whishTransactionNo) out.set(p.paymentId, p.whishTransactionNo)
  return out
}

/** A payment line: "Whish · <number>", then its reference when it says something else. */
export function paymentLineText(method: string | null | undefined, whishNo: string | null | undefined, reference: string | null | undefined): string {
  const parts = [method ?? '']
  if (whishNo) parts.push(whishNo)
  if (reference && reference.trim() !== '' && reference.trim() !== whishNo) parts.push(reference.trim())
  return parts.filter((p) => p !== '').join(' · ')
}

/* ---- Settings > SIS link > Bookings ---------------------------------------------------------------------------- */

/** What the card has changed over what the server holds (kept when the card reads again). */
export interface BookingSisEdits {
  on?: boolean
  /** undefined = as held; null = not chosen. */
  defaultBranchId?: number | null
  rooms: Record<number, number | null>
  /** The typed SIS name ('' = the default). */
  methods: Record<number, string>
}

export const NO_EDITS: BookingSisEdits = { rooms: {}, methods: {} }

/** The SIS name an HRMS method goes as when none is saved (the server's DefaultSisPayment). */
export function defaultSisPaymentName(hrmsName: string | null | undefined): string {
  const name = (hrmsName ?? '').trim()
  return name.toLowerCase() === 'card (mpgs)' ? 'Card' : name
}

export function bookingSisOn(view: BookingSisSettings, edits: BookingSisEdits): boolean {
  return edits.on ?? view.on
}

export function bookingSisDefaultBranch(view: BookingSisSettings, edits: BookingSisEdits): number | null {
  return edits.defaultBranchId !== undefined ? edits.defaultBranchId : view.defaultBranchId
}

export function bookingSisRoomBranch(view: BookingSisSettings, edits: BookingSisEdits, roomId: number): number | null {
  if (roomId in edits.rooms) return edits.rooms[roomId]
  return view.rooms.find((r) => r.roomId === roomId)?.branchId ?? null
}

/** The SIS name box of a method: what was typed, else the saved name ('' while it is the default). */
export function bookingSisMethodText(view: BookingSisSettings, edits: BookingSisEdits, paymentMethodId: number): string {
  if (paymentMethodId in edits.methods) return edits.methods[paymentMethodId]
  const m = view.paymentMethods.find((x) => x.paymentMethodId === paymentMethodId)
  return !m || m.isDefault ? '' : m.sisName
}

/** The whole card for PUT /api/sis/bookings. A SIS name left blank, or typed as the default, is the default (null). */
export function bookingSisSettingsPayload(view: BookingSisSettings, edits: BookingSisEdits): BookingSisSettingsPayload {
  return {
    on: bookingSisOn(view, edits),
    defaultBranchId: bookingSisDefaultBranch(view, edits),
    rooms: view.rooms.map((r) => ({ roomId: r.roomId, branchId: bookingSisRoomBranch(view, edits, r.roomId) })),
    paymentMethods: view.paymentMethods.map((m) => {
      const typed = bookingSisMethodText(view, edits, m.paymentMethodId).trim()
      return { paymentMethodId: m.paymentMethodId, sisName: typed === '' || typed === defaultSisPaymentName(m.name) ? null : typed }
    }),
  }
}

/** Anything to save: the card differs from what the server holds. */
export function bookingSisSettingsChanged(view: BookingSisSettings, edits: BookingSisEdits): boolean {
  return JSON.stringify(bookingSisSettingsPayload(view, edits)) !== JSON.stringify(bookingSisSettingsPayload(view, NO_EDITS))
}

/** The HRMS branch option of an id (null for none or an unknown id). */
export function bookingSisBranchOf(view: BookingSisSettings, branchId: number | null): BookingSisBranchOption | null {
  return branchId == null ? null : (view.branches.find((b) => b.branchId === branchId) ?? null)
}

/**
 * What stops the bookings on the HRMS side, as the card will save it: the HRMS branches bookings go to that are not
 * matched with SIS ("Match the branch <name> with SIS first."), and the active rooms with no branch while "Bookings
 * belong to" is not chosen ("Choose the branch of bookings on the SIS link page.").
 */
export function bookingSisCardProblems(
  view: BookingSisSettings,
  edits: BookingSisEdits,
): { unmatched: BookingSisBranchOption[]; roomsWithoutBranch: string[] } {
  const fallback = bookingSisDefaultBranch(view, edits)
  const used = new Map<number, BookingSisBranchOption>()
  const roomsWithoutBranch: string[] = []
  for (const room of view.rooms) {
    if (!room.isActive) continue
    const id = bookingSisRoomBranch(view, edits, room.roomId) ?? fallback
    if (id == null) {
      roomsWithoutBranch.push(room.name ?? room.code ?? `#${room.roomId}`)
      continue
    }
    const branch = bookingSisBranchOf(view, id)
    if (branch && !branch.sisMatch) used.set(branch.branchId, branch)
  }
  if (fallback != null && view.rooms.length === 0) {
    const branch = bookingSisBranchOf(view, fallback)
    if (branch && !branch.sisMatch) used.set(branch.branchId, branch)
  }
  return { unmatched: [...used.values()], roomsWithoutBranch }
}

/** The SIS branch of an HRMS branch, as the card says it: "Head office", "Hamra (HAMRA)", or null (not matched). */
export function bookingSisMatchLabel(branch: BookingSisBranchOption | null, headOffice: string): string | null {
  const m = branch?.sisMatch
  if (!m) return null
  if (m.isHeadOffice) return headOffice
  if (m.code && m.name && m.code !== m.name) return `${m.name} (${m.code})`
  return m.name ?? m.code ?? `#${m.sisBranchId}`
}

/* ---- the bookings list --------------------------------------------------------------------------------------- */

/** bookingId -> its state in the summary (Waiting, Refused, NotAvailable ...) and the server's sentence for it: the
 *  bookings not done in SIS. */
export function bookingSisNotDone(summary: SisSummary | null | undefined): Map<number, { state: string; message: string | null }> {
  const out = new Map<number, { state: string; message: string | null }>()
  for (const b of summary?.bookings.items ?? []) out.set(b.bookingId, { state: b.state ?? 'Waiting', message: b.message })
  return out
}

/** "?booking=<id>" (the links of Settings > SIS link) as a booking id; null when there is none. */
export function bookingParam(value: string | null | undefined): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null
  const id = Number(value)
  return id > 0 ? id : null
}
