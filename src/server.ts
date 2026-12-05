import { createApi } from './backend/api'
import { openDatabase } from './backend/db'
import { Repository } from './backend/repository'
import { ensureRuntime } from './backend/runtime'
import { describeSweep, sweepOrphanFiles } from './backend/sweep'

/**
 * Boot order: data directories first, then PostgreSQL (migrations run inside
 * `openDatabase`), then the HTTP layer. The promise is created once, so
 * concurrent requests share one boot instead of racing the cluster.
 */
async function boot() {
  const runtime = await ensureRuntime()
  const { database, boot, timings } = await openDatabase(runtime.dataRoot)
  const repo = new Repository(database)

  const route = createApi({ repo, runtime, boot: { mode: boot, timings } })

  const shutdown = async (): Promise<void> => {
    await database.close().catch(() => {})
    process.exit(0)
  }

  process.once('SIGTERM', () => void shutdown())
  process.once('SIGINT', () => void shutdown())

  console.log(`[immich] backend ready, data at ${runtime.dataRoot}`)

  // 不阻塞首屏：把崩溃留下的、没人引用的文件挪到 orphan/（只移不删）。
  sweepOrphanFiles(repo, runtime)
    .then((result) => console.log(describeSweep(result)))
    .catch((error) => console.warn('[immich] orphan sweep skipped:', (error as Error).message))

  return { route, runtime, repo }
}

/**
 * `ready` is created once, so concurrent requests share one boot instead of
 * racing the cluster. A failed boot is retried instead of being final: the
 * runtime can start this process a moment before every bundled file (the PGlite
 * engine, the cluster template) is in place next to it, and the first boot then
 * fails with "cannot find backend/vendor/pglite". Without the retry that one
 * failure would answer 503 to every request for the life of the process.
 */
const BOOT_ATTEMPTS = 12
const BOOT_RETRY_MS = 500

const ready = (async () => {
  let lastError: unknown
  for (let attempt = 1; attempt <= BOOT_ATTEMPTS; attempt += 1) {
    try {
      return await boot()
    } catch (error) {
      lastError = error
      console.error(`[immich] backend failed to start (attempt ${attempt}/${BOOT_ATTEMPTS})`, error)
      await new Promise((resolve) => setTimeout(resolve, BOOT_RETRY_MS))
    }
  }
  throw lastError
})()

ready.catch((error) => {
  console.error('[immich] backend failed to start', error)
  // In-flight requests get their 503 from the handler below; after that the
  // process exits so the runtime starts a fresh one instead of keeping a
  // backend alive that can never answer.
  setTimeout(() => process.exit(1), 1500)
})

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const { route } = await ready
      return await route(request)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return Response.json({ error: { code: 'not_ready', message } }, { status: 503 })
    }
  },
}
