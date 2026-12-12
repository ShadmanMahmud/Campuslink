import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

// Read the reviewed files from Git blobs so a Windows checkout cannot change
// the checksums. This command never connects to the hosted project.
const reviewedCommit = '5b788af754ebadf5a2f6f4eb43cb2665bb58bdce'
const gitFile = path => execFileSync('git', ['show', `${reviewedCommit}:${path}`])
const versions = ['20261212001200', '20261205000000', '20261211000100', '20261212000100',
  '20261212001000', '20261212001100', '20261212000200', '20261212000300',
  '20261212000400', '20261212000500', '20261212000600', '20261212000700',
  '20261212000800', '20261212000900']
const lines = gitFile('docs/prototype-installation-ledger.csv').toString('utf8').trim().split(/\r?\n/).slice(1)
const ordered = lines.map(line => line.split(',').slice(0, 2))
if (ordered.map(([version]) => version).join(',') !== versions.join(',')) {
  throw new Error('The reviewed installation ledger does not match the approved order.')
}
const manifest = ordered.map(([version, filename]) => {
  if (!filename.startsWith(version + '_') || !/^\d{14}_[a-z_0-9]+\.sql$/.test(filename)) {
    throw new Error('Unexpected migration filename.')
  }
  const path = 'supabase/migrations/' + filename
  const body = gitFile(path)
  if (!body.equals(execFileSync('git', ['show', 'HEAD:' + path]))) {
    throw new Error(`The current commit changed reviewed migration ${filename}.`)
  }
  return { version, filename, source_commit: reviewedCommit,
    sha256: createHash('sha256').update(body).digest('hex') }
})
console.log(JSON.stringify(manifest, null, 2))
