import assert from 'node:assert/strict'
import { frontendLoader } from './frontendLoader.mjs'

// Called by the disposable SQL harness with REAL local SQL return values,
// not invented API fixtures. No authenticated hosted requests are made.
export async function validateOfficialAdminContracts(wire, planId) {
  globalThis.__officialSqlContractClient = { rpc(name) {
    assert.ok(Object.hasOwn(wire, name), name)
    return { abortSignal() { return this }, then(a, b) { return Promise.resolve({data: wire[name], error: null}).then(a, b) } }
  } }
  try {
    const compile = frontendLoader({'/lib/supabase.ts': 'export const supabase=globalThis.__officialSqlContractClient'})
    const api = await import(await compile('src/clubs/events/moderationApi.ts'))
    const official = await import(await compile('src/clubs/events/officialAdminApi.ts'))
    const plan = await api.getModerationPlan(planId)
    assert.equal(plan.event.plan_id, planId)
    assert.equal(plan.draft, null)
    const detail = await official.getOfficialEvent(planId)
    assert.equal(detail.plan.title, wire.get_admin_published_club_event.effective_arrangements.title)
    const revisions = await api.getModerationRevisions(planId)
    assert.ok(revisions.some(row => row.is_effective && row.revision.id === detail.event.effective_revision_id))
    await api.getModerationEventAudit(planId)
    await official.getOfficialEvents('all', null, '')
    await official.getOfficialReviewCases('responses')
    assert.equal(await official.getOfficialAdministrationVersion(), 1)
  } finally { delete globalThis.__officialSqlContractClient }
}
