import i18next from 'i18next'
import { ApiError } from './client'

/**
 * The one sentence a refused action gets, wherever it is refused (English: the fallback before the app's translations
 * are loaded). {@link getErrorMessage} gives it in the app's language (`access.forbiddenAction`) through the i18next
 * instance itself, which needs no hook: an Arabic screen used to show this English sentence on every 403.
 */
export const FORBIDDEN_MESSAGE = "You don't have permission for this action"

/** {@link FORBIDDEN_MESSAGE} in the app's language, or as it is when no translation is loaded (a plain test, the start). */
export function forbiddenMessage(): string {
  if (!i18next.isInitialized) return FORBIDDEN_MESSAGE
  const text = i18next.t('access.forbiddenAction', { defaultValue: FORBIDDEN_MESSAGE })
  return typeof text === 'string' && text.length > 0 ? text : FORBIDDEN_MESSAGE
}

/** Is this the API refusing on permission grounds, rather than any other failure? */
export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403
}

/**
 * Extracts a user-facing message from any thrown error.
 *
 * A 403 IS COLLAPSED TO ONE SENTENCE, whatever the server said. The API's own 403 bodies vary — a
 * bare "Forbidden", an empty body that falls through to "Request failed with status 403", sometimes
 * an ASP.NET ProblemDetails title — and none of those tell the reader anything except that the app
 * looks broken. One consistent sentence is both truer and more useful, and it means every page that
 * already renders getErrorMessage() into its error or empty state gained coherent 403 handling
 * without changing a line.
 *
 * Every other status keeps the server's message verbatim, which matters: the RAISERROR text from a
 * stored procedure ("Tier must be 1, 2 or 3", "System reset is not armed") is the whole value of a
 * 400, and flattening those would be a real loss.
 */
export function getErrorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return forbiddenMessage()
    return error.message || fallback
  }
  if (error instanceof Error) {
    return error.message || fallback
  }
  return fallback
}
