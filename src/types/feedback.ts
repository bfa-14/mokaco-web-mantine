/**
 * TABLE FEEDBACK (script 132): GET /api/feedback, permission FEEDBACK_VIEW. Guests leave it anonymously on the QR card
 * at their table; nothing here names them, and the API never sends the hash it keeps of their address.
 */

/** One answer, as stored. */
export interface FeedbackItem {
  id: number
  /** 1 to 5. */
  stars: number
  /** What the guest wrote, cleaned and cut at 1000 characters by the API; null when they wrote nothing. */
  text: string | null
  /** The page that sent it, e.g. 'qr-verdun'; 'unknown' when it did not say. */
  source: string
  /** UTC, ISO with a Z. Shown on Beirut's clock. */
  createdUtc: string
}

/** Over the WHOLE filtered period, not only the rows returned. */
export interface FeedbackSummary {
  count: number
  /** The mean of the stars, null when there is no answer. */
  average: number | null
  /** How many answers gave each number of stars, keyed '1' to '5'. */
  byStars: Partial<Record<string, number>>
}

export interface FeedbackList {
  /** Newest first, at most 2000. */
  items: FeedbackItem[]
  summary: FeedbackSummary
  /** Every source ever stored, for the filter. */
  sources: string[]
  /** True when the period holds more answers than were returned. */
  truncated: boolean
}
