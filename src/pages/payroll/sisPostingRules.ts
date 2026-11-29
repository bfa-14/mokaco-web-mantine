/**
 * WHAT THE SIS CARD OF THE PAYROLL RUN PAGE AND THE SIS LINK SETTINGS OFFER (API script 127), mirrored from the
 * server so a button appears exactly where it would be honoured. The server stays the lock: a run is posted once
 * (the database refuses a second posting), and every refusal arrives as its own sentence.
 *
 *   - Posting (Post to SIS / Retry) needs SIS_LINK_ADMIN or PAYROLL_APPROVE, and a run the server says may be posted
 *     now (approved, not posted, not being sent, the link on).
 *   - While a run is being sent the card asks again every few seconds, for a while, then stops.
 *   - After posting, the card shows the rows that WERE posted (with SIS's numbers); before, the rows that would be.
 *
 * No imports but types, and nothing that reads the browser: `npm test` runs this with Node alone.
 */
import type {
  SisBranch,
  SisBranchMapRow,
  SisPostingRowRecord,
  SisPostingState,
  SisRunView,
  SisTestOutcome,
} from '../../types/sis'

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
