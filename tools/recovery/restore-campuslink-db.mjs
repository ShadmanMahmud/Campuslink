// Replay reviewed archive entries into disposable Docker PostgreSQL only.
import { spawn, execFileSync } from 'node:child_process'
import { open, realpath, access, readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

const [backupDirectory, workspace, stack, phase = 'application'] = process.argv.slice(2)
const protectedRoot = /^[a-z]:[\\/]CampusLink-Recovery[\\/]/i
const postgresBin = 'C:/Program Files/PostgreSQL/17/bin'
const network = 'campuslink-recovery-drill-20261212'

async function write(stream, chunk) {
  if (!stream.write(chunk)) await once(stream, 'drain')
}

async function replay() {
  if (!backupDirectory || !workspace || !/^drill-[0-9]{8}-[0-9]{2}$/.test(stack ?? '')) {
    throw new Error('Invalid disposable restore target.')
  }
  const root = await realpath(resolve(backupDirectory))
  const target = await realpath(resolve(workspace))
  if (!protectedRoot.test(root) || !protectedRoot.test(target) ||
    await access(join(target,'supabase','.temp','project-ref')).then(() => true, () => false)) {
    throw new Error('Refusing a linked target or unprotected archive.')
  }
  const container = 'supabase_db_' + stack
  const networks = JSON.parse(execFileSync('docker.exe', [
    'inspect', '--format', '{{json .NetworkSettings.Networks}}', container,
  ], { encoding: 'utf8', windowsHide: true }))
  const networkIsInternal = execFileSync('docker.exe', [
    'network', 'inspect', '--format', '{{.Internal}}', network,
  ], { encoding: 'utf8', windowsHide: true }).trim() === 'true'
  if (!networkIsInternal || Object.keys(networks).length !== 1 || !networks[network]) {
    throw new Error('Connect the disposable database only to the internal recovery network.')
  }
  const plans = {
    application: [
    { list: 'reviewed-application.list', option: '--section=pre-data' },
    { list: 'reviewed-auth-data.list', option: '--data-only' },
    { list: 'reviewed-application.list', option: '--section=data' },
    { list: 'reviewed-application.list', option: '--section=post-data' },
    ],
    'auth-sequences': [{ list: 'reviewed-auth-sequences.list', option: '--data-only' }],
    'storage-policies': [{ list: 'reviewed-managed-policies.list', option: '--section=post-data' }],
    'application-acl': [{ list: 'reviewed-application-acl.list', option: '--schema-only' }],
  }
  if (!Object.hasOwn(plans,phase)) throw new Error('Invalid recovery phase.')
  const parts = plans[phase]
  await Promise.all(parts.map(({ list }) => access(join(target, list))))
  const archive = join(root, 'database.dump')
  const log = await open(join(target, 'restore-' + phase + '-' + randomUUID() + '.log'), 'ax')
  const psql = spawn('docker.exe', ['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-q',
    '-v','ON_ERROR_STOP=1','-v','VERBOSITY=terse','-f','-'], {
    windowsHide: true, stdio: ['pipe','ignore',log.fd],
  })
  const sqlExit = once(psql, 'close')
  try {
    await write(psql.stdin, 'begin;\n')
    if (phase === 'application') await write(psql.stdin, 'set local session_replication_role=replica;\n')
    if (phase === 'application-acl') {
      await write(psql.stdin, await readFile(new URL('./Reset-DisposableApplicationAcl.sql', import.meta.url)))
      await write(psql.stdin, '\n')
    }
    for (const part of parts) {
      const dump = spawn(join(postgresBin,'pg_restore.exe'), [
        '--use-list=' + join(target,part.list),part.option,'--file=-',archive,
      ], { windowsHide: true, stdio: ['ignore','pipe',log.fd] })
      const exit = once(dump,'close')
      for await (const chunk of dump.stdout) {
        if (psql.exitCode !== null) throw new Error('Replay stopped on a local PostgreSQL error.')
        await write(psql.stdin,chunk)
      }
      if ((await exit)[0] !== 0) throw new Error('The native archive stream could not be replayed.')
    }
    psql.stdin.end('\ncommit;\n')
    if ((await sqlExit)[0] !== 0) throw new Error('The local restore failed and was rolled back.')
    console.log('Disposable PostgreSQL replay passed for ' + phase + '.')
  } finally {
    if (!psql.stdin.destroyed && !psql.stdin.writableEnded) psql.stdin.end()
    if (psql.exitCode === null) await sqlExit.catch(() => {})
    await log.close()
  }
}

replay().catch(() => {
  console.error('Disposable database replay failed. Review the protected local restore log.')
  process.exitCode = 1
})
