import { apiRequest } from '../api/client'
import type {
  BookingSisCheckResult,
  BookingSisSendResult,
  BookingSisSettings,
  BookingSisSettingsPayload,
  BookingSisView,
  SisActionResult,
  SisBranchesSavePayload,
  SisBranchesView,
  SisBringResult,
  SisCheckResult,
  SisLinkSavePayload,
  SisLinkView,
  SisPostResult,
  SisRunView,
  SisSendRow,
  SisSummary,
  SisTestResult,
} from '../types/sis'

/**
 * Settings > SIS link (API script 127) - SIS_LINK_ADMIN only. The SIS user's password is sent once, when it is typed,
 * and never comes back: the answers say only whether one is saved.
 */
export const sisLinkService = {
  get: () => apiRequest<SisLinkView>('/api/sis-link'),

  save: (payload: SisLinkSavePayload) =>
    apiRequest<SisActionResult>('/api/sis-link', { method: 'PUT', body: JSON.stringify(payload) }),

  saveCredentials: (email: string, password: string) =>
    apiRequest<SisActionResult>('/api/sis-link/credentials', { method: 'PUT', body: JSON.stringify({ email, password }) }),

  deleteCredentials: () => apiRequest<SisActionResult>('/api/sis-link/credentials', { method: 'DELETE' }),

  /** Signs in, reads SIS's lists and has SIS check a 1.00 USD sample (no expense is saved in SIS), then signs out. Always answers its steps. */
  test: () => apiRequest<SisTestResult>('/api/sis-link/test', { method: 'POST' }),
}

/**
 * Settings > SIS link, script 133 (SIS_LINK_ADMIN): every send to SIS (sis.SEND_LOG), what is not posted to SIS, and the
 * branches matched with SIS. Each answers 503 with what to apply while docs/133 is missing.
 */
export const sisSendsService = {
  /** The last sends, newest first (take 1..100). */
  recent: (take = 20) => apiRequest<{ items: SisSendRow[] }>(`/api/sis/sends?take=${take}`),

  /** One send with the body sent (never a header or token) and SIS's answer (at most 64 000 characters). */
  one: (sendId: number) => apiRequest<SisSendRow>(`/api/sis/sends/${sendId}`),

  /** Approved payroll runs (approved after the link existed) and bookings not posted to SIS, each with a link. */
  summary: () => apiRequest<SisSummary>('/api/sis/summary'),
}

export const sisBranchesService = {
  /** HRMS branches beside SIS's (signs in to SIS; the HRMS side is answered even when SIS cannot be read). */
  get: () => apiRequest<SisBranchesView>('/api/sis/branches'),

  /** The WHOLE map (a branch left out is not matched) and "Employees with no branch go to". */
  save: (payload: SisBranchesSavePayload) =>
    apiRequest<SisActionResult>('/api/sis/branches', { method: 'PUT', body: JSON.stringify(payload) }),

  /** "Bring the branches from SIS": creates the missing HRMS branches and matches them. */
  bring: () => apiRequest<SisBringResult>('/api/sis/branches/bring', { method: 'POST' }),
}

/** The SIS card of the payroll run page. Reading needs PAYROLL_VIEW; posting SIS_LINK_ADMIN or PAYROLL_APPROVE. */
export const sisPostingService = {
  get: (runId: number) => apiRequest<SisRunView>(`/api/payroll/runs/${runId}/sis`),

  /** "Send again": the dry run first, then the real send; the reference never changes between tries. */
  post: (runId: number) => apiRequest<SisPostResult>(`/api/payroll/runs/${runId}/sis/post`, { method: 'POST' }),

  /** "Check with SIS" (script 133): SIS's dry run of what a send would make. Saves nothing, changes no attempt. */
  check: (runId: number) => apiRequest<SisCheckResult>(`/api/payroll/runs/${runId}/sis/check`, { method: 'POST' }),
}

/**
 * BOOKINGS TO SIS (script 133, part E). A booking's SIS state is read with BOOKING_VIEW; "Send again" and "Check with SIS"
 * need SIS_LINK_ADMIN or BOOKING_MANAGE; Settings > SIS link > Bookings needs SIS_LINK_ADMIN. Each answers 503 with what
 * to apply while docs/133 is missing.
 */
export const bookingSisService = {
  /** The booking's SIS state, its payments' states, SIS's words, the last sends. */
  get: (bookingId: number) => apiRequest<BookingSisView>(`/api/bookings/${bookingId}/sis`),

  /**
   * "Send again": puts back what waits for a person and sends this booking's due parts now. `checkedInSis` is REQUIRED
   * after a payment's answer was lost (the person looked in SIS: the payment is not there). 200 even when SIS refused
   * again (ok false); the 409s are refusals before anything is sent.
   */
  send: (bookingId: number, checkedInSis = false) =>
    apiRequest<BookingSisSendResult>(`/api/bookings/${bookingId}/sis/send`, {
      method: 'POST',
      body: JSON.stringify(checkedInSis ? { checkedInSis: true } : {}),
    }),

  /** "Check with SIS": SIS's dry run of the invoice as it would be sent now. Saves nothing, changes nothing. */
  check: (bookingId: number) => apiRequest<BookingSisCheckResult>(`/api/bookings/${bookingId}/sis/check`, { method: 'POST' }),

  /** Settings > SIS link > Bookings. */
  settings: () => apiRequest<BookingSisSettings>('/api/sis/bookings'),

  /** The whole card at once. */
  saveSettings: (payload: BookingSisSettingsPayload) =>
    apiRequest<SisActionResult>('/api/sis/bookings', { method: 'PUT', body: JSON.stringify(payload) }),
}
