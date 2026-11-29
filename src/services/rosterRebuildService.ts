import { apiRequest } from '../api/client'
import type {
  RosterRebuildCommitRequest,
  RosterRebuildPreview,
  RosterRebuildPreviewRequest,
  RosterRebuildResult,
} from '../types/rosterRebuild'

/**
 * Rebuild a past month's roster from attendance — api/roster/rebuild, permission ROSTER_REBUILD (Owner and Admin).
 *
 * PREVIEW WRITES NOTHING. `commit` sends back the preview's `planHash`; a roster or attendance that moved in between
 * is refused with a 409 ("…changed since the preview was opened. Open the preview again.") rather than overwritten.
 * A roster request still waiting on the month is a 409 too: it has to be withdrawn first.
 */
export const rosterRebuildService = {
  preview: (request: RosterRebuildPreviewRequest) =>
    apiRequest<RosterRebuildPreview>('/api/roster/rebuild/preview', {
      method: 'POST',
      body: JSON.stringify(request),
    }),

  commit: (request: RosterRebuildCommitRequest) =>
    apiRequest<RosterRebuildResult>('/api/roster/rebuild/commit', {
      method: 'POST',
      body: JSON.stringify(request),
    }),

  /** "Try again" after a commit whose result said `finished: false`: works the month out again and excuses when asked. */
  finish: (rebuildId: number) =>
    apiRequest<RosterRebuildResult>(`/api/roster/rebuild/${rebuildId}/finish`, { method: 'POST' }),
}
