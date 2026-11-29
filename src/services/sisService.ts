import { apiRequest } from '../api/client'
import type {
  SisActionResult,
  SisBranch,
  SisLinkSavePayload,
  SisLinkView,
  SisPostResult,
  SisRunView,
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

  saveBranches: (items: { branchId: number; sisBranchId: number | null; sisBranchName: string | null }[]) =>
    apiRequest<SisActionResult>('/api/sis-link/branches', { method: 'PUT', body: JSON.stringify({ items }) }),

  /** SIS's branches as the SIS user sees them (signs in to SIS). */
  sisBranches: () => apiRequest<{ branches: SisBranch[]; company: string | null }>('/api/sis-link/sis-branches'),

  /** Signs in, reads SIS's lists and has SIS check a 1.00 USD sample (no expense is saved in SIS), then signs out. Always answers its steps. */
  test: () => apiRequest<SisTestResult>('/api/sis-link/test', { method: 'POST' }),
}

/** The SIS card of the payroll run page. Reading needs PAYROLL_VIEW; posting SIS_LINK_ADMIN or PAYROLL_APPROVE. */
export const sisPostingService = {
  get: (runId: number) => apiRequest<SisRunView>(`/api/payroll/runs/${runId}/sis`),

  post: (runId: number) => apiRequest<SisPostResult>(`/api/payroll/runs/${runId}/sis/post`, { method: 'POST' }),
}
