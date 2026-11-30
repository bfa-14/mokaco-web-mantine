import { apiRequest } from '../api/client'
import type { FeedbackList } from '../types/feedback'

/**
 * Table feedback (Bookings > Table feedback). Reading needs FEEDBACK_VIEW, enforced by the server; routeAccess.ts holds
 * the courtesy copy. The guests' side is the public POST /api/public/feedback, which this app never calls.
 */
export const feedbackService = {
  /** `query` is feedbackQuery()'s answer (src/pages/bookings/feedbackRules.ts): the period, and the source and stars. */
  list: (query: string) => apiRequest<FeedbackList>(`/api/feedback?${query}`),
}
