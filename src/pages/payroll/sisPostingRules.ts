/**
 * WHAT THE SIS CARD OF THE PAYROLL RUN PAGE AND THE SIS LINK SETTINGS OFFER (API script 127), mirrored from the
 * server so a button appears exactly where it would be honoured. The server stays the lock: a run is posted once
 * (the database refuses a second posting), and every refusal arrives as its own sentence.
 *
 *   - Posting (Post to SIS / Retry) needs SIS_LINK_ADMIN or PAYROLL_APPROVE, and a run the server says may be posted
 *     now (approved, not posted, not being sent, the link on).
 *   - While a run is being sent the card asks again every few seconds, for a while, then stops.
 *   - After posting, the card shows the rows that WERE posted (with SIS's numbers); before, the rows that would be.
 *   - The card's fixed sentences are its own words (English or Arabic), from the answer's figures; only SIS's refusals
 *     are shown as the server sends them.
 *   - After a lost answer from SIS there is no Retry until the wait is over (SIS may still be saving the expenses).
 *   - Posting asks first, with the total, the date and the SIS address.
 *
 * No imports but types, and nothing that reads the browser: `npm test` runs this with Node alone.
 */
import type {
  SisBranch,
  SisBranchMapRow,
  SisLinkView,
  SisPostingRowRecord,
  SisPostingState,
  SisRunView,
  SisTestOutcome,
} from '../../types/sis'

/** A sentence of the card: one of its own (an i18n key and its values), or the server's text as it is (SIS's refusals). */
export type SisSentence = { key: string; values?: Record<string, string> } | { text: string }

/** 'yyyy-MM-ddTHH:mm:ss' or 'yyyy-MM-dd' → 'yyyy-MM-dd'. */
function day(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : ''
}

/** The sentence beside the state's tag; null when the card says nothing more (in review, being sent). */
export function sisMessage(view: SisRunView | null, money: (v: number) => string): SisSentence | null {
  if (!view) return null
  const posted = view.attempts.find((a) => a.status === 'Posted')
  const numbers = view.expenseNumbers || posted?.expenseNumbers || '—'
  switch (view.messageCode) {
    case 'posted':
      return posted?.expenseDate
        ? { key: 'sis.run.msg.posted', values: { numbers, total: money(posted.totalUsd ?? 0), date: day(posted.expenseDate) } }
        : { key: 'sis.run.msg.postedNoDate', values: { numbers, total: money(posted?.totalUsd ?? 0) } }
    case 'alreadyInSis':
      return { key: 'sis.run.msg.alreadyInSis', values: { numbers } }
    case 'linkOffAtApproval':
      // the link was off at the approval; once it is on, the sentence says what to do now
      return { key: view.linkEnabled ? 'sis.run.msg.linkOffAtApprovalNowOn' : 'sis.run.msg.linkOffAtApproval' }
    case 'closedDay': {
      // the page's own words (they name its own Retry button and date option), SIS's words quoted as figures
      const sisText = view.messageArgs?.sisText
      const date = view.messageArgs?.date
      if (!sisText) return view.message ? { text: view.message } : null
      return date
        ? { key: 'sis.run.msg.closedDay', values: { sisText, date } }
        : { key: 'sis.run.msg.closedDayNoDate', values: { sisText } }
    }
    case 'notSent':
    case 'linkOff':
    case 'stoppedHalfWay':
      return { key: `sis.run.msg.${view.messageCode}` }
    default:
      return view.message ? { text: view.message } : null
  }
}

/** How long until Retry is offered again after a lost answer (a second more than the wait); null when there is no wait. */
export function sisRetryDelayMs(view: SisRunView | null, nowMs: number): number | null {
  if (!view?.retryAfterUtc) return null
  const v = view.retryAfterUtc
  const until = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(v) ? v : `${v}Z`).getTime()
  if (Number.isNaN(until)) return null
  return Math.max(0, until - nowMs) + 1000
}

/** What the confirmation says before a post: the total, the day, where it goes, and (Post, not Retry) the approval day. */
export interface SisConfirmFacts {
  total: number
  date: string | null
  address: string
  approvedOn: string | null
}

export function sisConfirmFacts(view: SisRunView, action: 'retry' | 'post'): SisConfirmFacts {
  return {
    total: view.preview?.totalUsd ?? 0,
    date: view.preview?.expenseDate ?? null,
    address: view.sisAddress,
    approvedOn: action === 'post' && view.approvedOn ? day(view.approvedOn) : null,
  }
}

export const SIS_LINK_ADMIN = 'SIS_LINK_ADMIN'

/** How often, and how many times, the card asks again while a run is being sent. */
export const SIS_POLL_MS = 3000
export const SIS_POLL_LIMIT = 40

export type SisTone = 'good' | 'warn' | 'bad' | 'plain'

/** The colour of a state's tag. */
export function sisStateTone(state: SisPostingState): SisTone {
  switch (state) {
    case 'posted':
      return 'good'
    case 'failed':
      return 'bad'
    case 'sending':
      return 'warn'
    default:
      return 'plain'
  }
}

export function sisTestTone(outcome: SisTestOutcome): SisTone {
  return outcome === 'ok' ? 'good' : outcome === 'warn' ? 'warn' : 'bad'
}

/** Which button the card offers: Retry after a failure, Post to SIS otherwise, none when it may not be posted now. */
export function sisAction(view: SisRunView | null, holdsSisAdmin: boolean, holdsApprove: boolean): 'retry' | 'post' | null {
  if (!view || !view.canPost || !(holdsSisAdmin || holdsApprove)) return null
  return view.state === 'failed' ? 'retry' : 'post'
}

/** Ask again while the run is being sent, up to a limit (a worker that died leaves it "sending" for 15 minutes). */
export function shouldPollSis(state: SisPostingState | undefined, polls: number): boolean {
  return state === 'sending' && polls < SIS_POLL_LIMIT
}

/** The card is shown for an approved run, a run in review while the link is on (what it will post), or any run with a log. */
export function showSisCard(runStatus: string | undefined, view: SisRunView | null): boolean {
  if (!view) return false
  if (view.attempts.length > 0) return true
  if (runStatus === 'Approved') return true
  return runStatus === 'Review' && view.linkEnabled
}

/** A row the card shows: the posted ones once posted (with SIS's numbers), the preview's before. */
export interface SisShownRow {
  key: string
  /** HRMS branches with no SIS branch whose total is 0 or less: shown, never sent. */
  noSisBranch: boolean
  sisBranchName: string
  hrmsBranches: string
  employeeCount: number | null
  amount: number
  sent: boolean
  note: string | null
  expenseNumber: string | null
}

export function sisShownRows(view: SisRunView | null): SisShownRow[] {
  if (!view) return []
  const posted = view.attempts.find((a) => a.status === 'Posted')
  if (posted && posted.rows.length > 0) return posted.rows.map(fromRecord)
  return (view.preview?.rows ?? []).map((r) => ({
    key: `p${r.rowNo}`,
    noSisBranch: r.sisBranchId == null,
    sisBranchName: r.sisBranchName,
    hrmsBranches: r.hrmsBranches.join(', '),
    employeeCount: r.employeeCount,
    amount: r.amount,
    sent: r.sent,
    note: r.note,
    expenseNumber: null,
  }))
}

function fromRecord(r: SisPostingRowRecord): SisShownRow {
  return {
    key: `r${r.sisPostingId}-${r.rowNo}`,
    noSisBranch: r.sisBranchId == null && !r.sisBranchName,
    sisBranchName: r.sisBranchName ?? '',
    hrmsBranches: r.hrmsBranches ?? '',
    employeeCount: r.employeeCount,
    amount: r.amount,
    sent: r.sent,
    note: r.note,
    expenseNumber: r.expenseNumber,
  }
}

/** The total of the rows that are (or were) sent, to the cent. */
export function sisShownTotal(rows: SisShownRow[]): number {
  return Math.round(rows.filter((r) => r.sent).reduce((sum, r) => sum + r.amount * 100, 0)) / 100
}

/* ---- Settings > SIS link ---------------------------------------------------------------------------------- */

/** The problem banner of the settings page: the page's own words where the server's would send the reader to this very
 *  page ("enter them on the SIS link page"); the server's sentence otherwise; null with none. */
export function sisLinkProblem(view: Pick<SisLinkView, 'problem' | 'problemCode'>): SisSentence | null {
  if (!view.problem) return null
  switch (view.problemCode) {
    case 'noUser':
    case 'userUnreadable':
    case 'noCompany':
      return { key: `sis.link.problemHere.${view.problemCode}` }
    default:
      return { text: view.problem }
  }
}

/** What a saved change of the link makes stale (the last connection test's result): a key that changes with it. */
export function sisTestResetKey(view: Pick<SisLinkView, 'modifiedAtUtc' | 'credentialsAtUtc' | 'credentialsSaved' | 'signInRefusedAtUtc'>): string {
  return [view.modifiedAtUtc ?? '', view.credentialsAtUtc ?? '', view.credentialsSaved ? '1' : '0', view.signInRefusedAtUtc ?? ''].join('|')
}

/** The choices of the branch map dropdowns: SIS's branches loaded from SIS, plus any saved one SIS did not list. */
export function sisBranchOptions(loaded: SisBranch[] | null, saved: { id: number | null; name: string | null }[]): { value: string; label: string }[] {
  const options = new Map<string, string>()
  for (const b of loaded ?? []) options.set(String(b.id), branchLabel(b))
  for (const s of saved) if (s.id != null && !options.has(String(s.id))) options.set(String(s.id), s.name ?? `#${s.id}`)
  return [...options.entries()].map(([value, label]) => ({ value, label }))
}

function branchLabel(b: SisBranch): string {
  const name = b.name ?? `#${b.id}`
  return b.code && b.code !== name ? `${name} (${b.code})` : name
}

/** The map as the server takes it: every HRMS branch, its SIS branch or null; the SIS name as SIS shows it. */
export function sisMapItems(
  rows: SisBranchMapRow[],
  chosen: Record<number, string | null>,
  loaded: SisBranch[] | null,
): { branchId: number; sisBranchId: number | null; sisBranchName: string | null }[] {
  return rows.map((row) => {
    const pick = row.branchId in chosen ? chosen[row.branchId] : row.sisBranchId == null ? null : String(row.sisBranchId)
    if (pick == null || pick === '') return { branchId: row.branchId, sisBranchId: null, sisBranchName: null }
    const id = Number(pick)
    const fromSis = loaded?.find((b) => b.id === id)
    return { branchId: row.branchId, sisBranchId: id, sisBranchName: fromSis?.name ?? (row.sisBranchId === id ? row.sisBranchName : null) }
  })
}

/** Has the map changed from what is saved? */
export function sisMapChanged(rows: SisBranchMapRow[], chosen: Record<number, string | null>): boolean {
  return rows.some((row) => {
    if (!(row.branchId in chosen)) return false
    const saved = row.sisBranchId == null ? null : String(row.sisBranchId)
    return (chosen[row.branchId] || null) !== saved
  })
}
