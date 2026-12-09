import { getInitialReviewQueue } from './eventArrangementsApi'
import { getPendingRevisions } from './eventLifecycleApi'

// Existing contracts have paginated queues, not single actionable-request reads.
// Search server-filtered pages; never manufacture an actionable queue from a
// locally filtered history page. Every mutation still rechecks under DB locks.
export async function findInitialReview(revision: string, signal: AbortSignal) {
  for (let offset = 0; offset <= 1000000; offset += 50) {
    const rows = await getInitialReviewQueue({ limit: 50, offset }, signal)
    const found = rows.find(row => row.revision_id === revision)
    if (found) return found
    if (rows.length < 50) break
  }
  return null
}
export async function findPendingRevision(request: string, signal: AbortSignal) {
  for (let offset = 0; offset <= 1000000; offset += 50) {
    const rows = await getPendingRevisions(null, { limit: 50, offset }, signal)
    const found = rows.find(row => row.request_id === request)
    if (found) return found
    if (rows.length < 50) break
  }
  return null
}
