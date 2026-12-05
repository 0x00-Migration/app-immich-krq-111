/**
 * 崩溃留下的孤儿文件隔离。
 *
 * 上传的写入顺序是「先落盘、再入库」，所以进程在中间被杀，最多留下一个没人
 * 引用的文件，绝不会出现「库里有记录、文件却没了」的破图。代价是磁盘上可能
 * 攒下这种文件。
 *
 * 这里在启动后（不阻塞首屏）把「磁盘上有、数据库里没人引用」的文件移到
 * `orphan/`，保留原来的相对路径。**只移不删**——万一判断错了，文件还在原地
 * 附近，能手动捞回来。刚写下的文件留 10 分钟宽限期，不去碰它。
 */
import { mkdir, readdir, rename, stat } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { Repository } from './repository'
import type { AppRuntime } from './runtime'

const SWEPT_DIRS = ['library', 'thumbs', 'posters'] as const
const GRACE_MS = 10 * 60 * 1000

/**
 * 数据库里存的是 `join()` 出来的路径，Windows 上是反斜杠；磁盘上遍历出来的是
 * 正斜杠。两边都归一成 `/` 再比，否则在 Windows 上会把所有真实文件都当成孤儿
 * （这个坑差点没被 10 分钟宽限期挡住）。
 */
function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '')
}

export interface SweepResult {
  scanned: number
  moved: number
  bytes: number
  files: string[]
}

async function walk(directory: string, base = ''): Promise<string[]> {
  let entries
  try {
    entries = await readdir(join(directory, base), { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const entry of entries) {
    const path = base ? `${base}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await walk(directory, path)))
    else if (entry.isFile()) out.push(path)
  }
  return out
}

export async function sweepOrphanFiles(repo: Repository, runtime: AppRuntime): Promise<SweepResult> {
  const result: SweepResult = { scanned: 0, moved: 0, bytes: 0, files: [] }

  const referenced = new Set((await repo.referencedFiles()).map(normalizePath))
  const cutoff = Date.now() - GRACE_MS

  for (const dir of SWEPT_DIRS) {
    const files = await walk(join(runtime.dataRoot, dir))
    for (const file of files) {
      const relativePath = normalizePath([dir, file].join(sep))
      result.scanned += 1
      if (referenced.has(relativePath)) continue

      const absolute = join(runtime.dataRoot, ...relativePath.split('/'))
      const info = await stat(absolute).catch(() => null)
      if (!info || info.mtimeMs > cutoff) continue

      const target = join(runtime.dataRoot, 'orphan', ...relativePath.split('/'))
      await mkdir(dirname(target), { recursive: true })
      await rename(absolute, target).catch(() => null)

      result.moved += 1
      result.bytes += info.size
      result.files.push(relativePath)
    }
  }

  return result
}

export function describeSweep(result: SweepResult): string {
  if (!result.moved) return `[immich] 未发现孤儿文件（扫了 ${result.scanned} 个）`
  const mb = (result.bytes / 1048576).toFixed(1)
  return `[immich] 隔离 ${result.moved} 个孤儿文件（${mb}MB）到 orphan/（只移不删），扫描 ${result.scanned} 个`
}
