/**
 * A SEND TO SIS IS NEVER SILENT (API script 133): what the run page's SIS card, the runs list and Settings > SIS link
 * show about each send, mirrored from the server's answers.
 *
 *   - The run page says "Not posted to SIS" for every approved run that is not posted (link off, not sent, failed, not
 *     sent at the approval), with SIS's own words for each row of the last attempt, and "Send again".
 *   - "Check with SIS" asks SIS to check what a send would make (nothing is saved): its verdict and each row's answer.
 *   - Each send (checks included) is a row of the send log: what it was about, its kind, how it ended, SIS's words.
 *   - "Not posted to SIS": the approved runs (and bookings) not posted, each linking to its page.
 *
 * No imports but types, and nothing that reads the browser: `npm test` runs this with Node alone.
 */
import type {
  SisCheckResult,
  SisCheckRow,
  SisCheckVerdict,
  SisFieldError,
  SisRunView,
  SisSendKind,
  SisSendRow,
  SisSummary,
} from '../../types/sis'
import type { SisTone } from './sisPostingRules'

/* ---- the run page ------------------------------------------------------------------------------------------ */

/** The server's sentence when the run's last attempt found nothing to post (every branch's total 0 or less, no lines). */
const NOTHING_TO_POST = 'Nothing to post'

/**
 * The tag of the run's SIS card: "Not posted to SIS" for any state that is not posted (an older server: the state). A
 * run whose last attempt found nothing to post is settled (the server says it is not "not posted"): "Nothing to post".
 */
export function sisCardTag(view: SisRunView): { key: string; tone: SisTone } {
  if (view.notPosted) return { key: 'sis.run.notPosted', tone: view.state === 'failed' ? 'bad' : 'warn' }
  if (view.state === 'skipped' && (view.message ?? '').startsWith(NOTHING_TO_POST)) return { key: 'sis.run.state.nothingToPost', tone: 'plain' }
  switch (view.state) {
    case 'posted':
      return { key: 'sis.run.state.posted', tone: 'good' }
    case 'failed':
      return { key: 'sis.run.state.failed', tone: 'bad' }
    case 'sending':
      return { key: 'sis.run.state.sending', tone: 'warn' }
    default:
      return { key: `sis.run.state.${view.state}`, tone: 'plain' }
  }
}

/**
 * The check's date and total mean something only when the check built the rows it would send: not when the HRMS stopped
 * first (notReady) or SIS could not be asked (lost, failed: no rows, a total of 0 and no date).
 */
export function sisCheckShowsTotals(result: Pick<SisCheckResult, 'verdict' | 'rows'>): boolean {
  if (result.verdict === 'notReady') return false
  return result.rows.length > 0 || result.verdict === 'ok' || result.verdict === 'refused' || result.verdict === 'alreadyInSis'
}

/** "Check with SIS" is offered where the server allows it, to SIS_LINK_ADMIN or PAYROLL_APPROVE (as "Send again"). */
export function sisCanCheck(view: SisRunView | null, holdsSisAdmin: boolean, holdsApprove: boolean): boolean {
  return !!view?.canCheck && (holdsSisAdmin || holdsApprove)
}

/** SIS's "field: message" lines of a row (joined with "\n" by the server) as fields and messages. */
export function parseSisErrors(text: string | null | undefined): SisFieldError[] {
  if (!text) return []
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const m = /^([A-Za-z][\w.[\]]*): (.+)$/s.exec(line)
      return m ? { field: m[1], message: m[2] } : { field: null, message: line }
    })
}

/** One row of SIS's answer to the last attempt. */
export interface SisRowAnswer {
  key: string
  rowNo: number
  sisBranchName: string
  /** SIS's head office (the page says "Head office" in its own words, as on the preview). */
  isHeadOffice: boolean
  amount: number
  action: string | null
  errors: SisFieldError[]
  message: string | null
}

/**
 * What SIS said about each row of the run's last attempt, while the run is not posted: only the rows SIS answered
 * (an attempt stopped before SIS, or refused at sign-in, has none). Null when there is nothing to show.
 */
export function sisLastAnswers(view: SisRunView | null): { attempt: number; at: string; rows: SisRowAnswer[] } | null {
  if (!view || view.state === 'posted') return null
  const latest = view.attempts[0]
  if (!latest || latest.status === 'Posted') return null
  const rows = latest.rows
    .filter((r) => r.sisAction || r.sisErrors || r.sisMessage)
    .map((r) => ({
      key: `a${r.sisPostingId}-${r.rowNo}`,
      rowNo: r.rowNo,
      sisBranchName: r.sisBranchName ?? '',
      isHeadOffice: !!r.sisIsHeadOffice,
      amount: r.amount,
      action: r.sisAction ?? null,
      errors: parseSisErrors(r.sisErrors),
      message: r.sisMessage ?? null,
    }))
  return rows.length > 0 ? { attempt: latest.attempt, at: latest.startedAtUtc, rows } : null
}

/** A row SIS answered with "error" or with errors. */
export function sisRowRefused(row: { action: string | null; errors: SisFieldError[] }): boolean {
  return row.action === 'error' || row.errors.length > 0
}

/* ---- "Check with SIS" ------------------------------------------------------------------------------------- */

export function sisCheckTone(verdict: SisCheckVerdict): SisTone {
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

/** What SIS said about one row of a check. */
export type SisCheckAnswer = 'take' | 'skip' | 'refused' | 'notSent' | 'notAsked'

export function sisCheckAnswer(row: SisCheckRow): SisCheckAnswer {
  if (!row.sent) return 'notSent'
  if (row.sisAction === 'error' || (row.sisErrors?.length ?? 0) > 0) return 'refused'
  if (row.sisAction === 'add') return 'take'
  if (row.sisAction === 'skip') return 'skip'
  return 'notAsked'
}

export function sisCheckAnswerTone(answer: SisCheckAnswer): SisTone {
  return answer === 'take' ? 'good' : answer === 'refused' ? 'bad' : answer === 'skip' ? 'warn' : 'plain'
}

/* ---- the send log ----------------------------------------------------------------------------------------- */

const KINDS: SisSendKind[] = ['PayrollCheck', 'Payroll', 'BookingCheck', 'Booking', 'BookingPay', 'BookingCancel']

/** The words of a send's kind (sis.sends.kind.*); a send's own dry run (made before every real send) says so; null for a
 *  kind this page does not know (shown as it came). */
export function sisSendKindKey(kind: string, dryRun = false): string | null {
  if (!(KINDS as string[]).includes(kind)) return null
  return dryRun && (kind === 'Payroll' || kind === 'Booking') ? `sis.sends.kind.${kind}Dry` : `sis.sends.kind.${kind}`
}

/** How a send ended, as a tag. A check that found nothing wrong is good; a check SIS says it SAVED is not. */
export function sisSendTag(row: Pick<SisSendRow, 'outcome' | 'dryRun' | 'stoppedBeforeAnswer' | 'message'>): { key: string; tone: SisTone } {
  if (row.outcome == null)
    return row.stoppedBeforeAnswer ? { key: 'sis.sends.outcome.stopped', tone: 'bad' } : { key: 'sis.sends.outcome.waiting', tone: 'plain' }
  switch (row.outcome) {
    case 'Saved':
      return row.dryRun ? { key: 'sis.sends.outcome.checkSaved', tone: 'bad' } : { key: 'sis.sends.outcome.Saved', tone: 'good' }
    case 'NotSaved':
      return row.dryRun && /^SIS checked (?:\d+ rows?|booking \S+) and found nothing wrong/.test(row.message ?? '')
        ? { key: 'sis.sends.outcome.checked', tone: 'good' }
        : { key: 'sis.sends.outcome.NotSaved', tone: 'warn' }
    case 'Refused':
      return { key: 'sis.sends.outcome.Refused', tone: 'bad' }
    case 'NotAvailable':
      return { key: 'sis.sends.outcome.NotAvailable', tone: 'warn' }
    case 'Lost':
      return { key: 'sis.sends.outcome.Lost', tone: 'warn' }
    case 'Error':
      return { key: 'sis.sends.outcome.Error', tone: 'bad' }
    default:
      return { key: 'sis.sends.outcome.NotSaved', tone: 'plain' }
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** What a send (or a not-posted item) is about, for the page to word: a payroll month, a booking, or the server's words. */
export type SisWhat =
  | { kind: 'payroll'; period: string; supplemental: boolean }
  | { kind: 'run'; runId: number }
  | { kind: 'booking'; ref: string }
  | { kind: 'text'; text: string }
  | null

/** "Payroll November 2026 (supplemental)" -> the run's month (yyyy-MM), as the runs list shows it. */
export function sisWhat(row: Pick<SisSendRow, 'what' | 'runId' | 'bookingId' | 'bookingRef'>): SisWhat {
  if (row.bookingRef) return { kind: 'booking', ref: row.bookingRef }
  const what = row.what?.trim() ?? ''
  const m = /^Payroll ([A-Z][a-z]+) (\d{4})( \(supplemental\))?$/.exec(what)
  if (m && MONTHS.includes(m[1])) {
    const month = String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')
    return { kind: 'payroll', period: `${m[2]}-${month}`, supplemental: !!m[3] }
  }
  if (row.runId != null && (what === '' || /^Payroll run \d+$/.test(what))) return { kind: 'run', runId: row.runId }
  if (what !== '') return { kind: 'text', text: what }
  return null
}

/** Where a send's item opens: its run, or its booking; null for a send about nothing in particular (the test sample). */
export function sisSendPath(row: Pick<SisSendRow, 'runId' | 'bookingId'>): string | null {
  if (row.runId != null) return `/payroll/runs/${row.runId}`
  if (row.bookingId != null) return `/bookings/list?booking=${row.bookingId}`
  return null
}

/* ---- "Not posted to SIS" ------------------------------------------------------------------------------------ */

/** A not-posted run's month, from its own fields. */
export function sisSummaryRunWhat(item: { periodYearMonth: string | null; runType: string | null; what: string }): SisWhat {
  if (item.periodYearMonth) return { kind: 'payroll', period: item.periodYearMonth, supplemental: item.runType === 'Supplemental' }
  return item.what ? { kind: 'text', text: item.what } : null
}

/** The runs the runs list marks "Not posted to SIS" (from the summary; empty without one). */
export function sisNotPostedRunIds(summary: SisSummary | null | undefined): Set<number> {
  return new Set((summary?.payrollRuns.items ?? []).map((r) => r.runId))
}

/** The tone of a not-posted run's state in the summary. */
export function sisSummaryTone(state: string): SisTone {
  return state === 'failed' ? 'bad' : state === 'sending' ? 'plain' : 'warn'
}

/** A body sent to SIS or SIS's answer, laid out to read (two-space indent); as it came when it is not JSON. */
export function prettyJson(text: string | null | undefined): string {
  if (!text) return ''
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** The tone of a not-posted booking's state in the summary (the booking part of script 133). */
export function sisBookingTone(state: string | null): SisTone {
  switch (state) {
    case 'Refused':
    case 'PaymentRefused':
    case 'CancelRefused':
      return 'bad'
    case 'Sending':
      return 'plain'
    default:
      return 'warn'
  }
}
