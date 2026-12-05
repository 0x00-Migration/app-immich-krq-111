import { createApi } from './backend/api'
import { openDatabase } from './backend/db'
import { Repository } from './backend/repository'
import { ensureRuntime } from './backend/runtime'
import { describeSweep, sweepOrphanFiles } from './backend/sweep'

/**
 * Boot order: data directory and secret first, then PostgreSQL (migrations run
 * inside `openDatabase`), then the HTTP layer. The promise is created once, so
 * concurrent requests share one boot instead of racing the cluster.
 */
const ready = (async () => {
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
})()

ready.catch((error) => {
  console.error('[immich] backend failed to start', error)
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
