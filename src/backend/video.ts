/**
 * 视频封面帧：交给后端的 ffmpeg 做，不在页面里截。
 *
 * 为什么不是在页面里 `<video>` + canvas：Dopame 的 webview 能播 H.264，但把视频帧
 * 拷进 canvas 得到的是全黑（`drawImage` 不报错、`createImageBitmap` 报 NotSupported，
 * 实测于 Dopame OS 客户机，2026-12-06）。全黑的封面帧比没有封面帧更糟——它看起来
 * 像「视频坏了」。
 *
 * Dopame OS 自带 `/usr/bin/ffmpeg`（实测同一镜像，2026-12-06），所以这里直接调它，
 * 和上游 Immich 用 ffmpeg 出缩略图的做法一致。找不到 ffmpeg 的机器（例如只装了
 * Node 的裸环境）不是错误：返回 false，调用方保留「没有封面帧」的中性占位。
 */

import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

/** 一次抽帧的上限。运行时对迟迟不回的请求有 8–10 秒硬切断，这里必须更短。 */
const TIMEOUT_MS = 5000

let lookup: Promise<boolean> | null = null

/** ffmpeg 在不在 PATH 上。只问一次，结果缓存住（含「没有」这个结果）。 */
export function hasFfmpeg(): Promise<boolean> {
  if (!lookup) {
    lookup = new Promise<boolean>((resolve) => {
      execFile('ffmpeg', ['-hide_banner', '-version'], { timeout: 4000, windowsHide: true }, (error) =>
        resolve(!error),
      )
    })
  }
  return lookup
}

function run(args: string[]): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    execFile(
      'ffmpeg',
      ['-hide_banner', '-v', 'error', ...args],
      { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 1 << 20 },
      (error) => resolve(!error),
    )
  })
}

/** 抽哪一帧：默认 25% 处，夹在 0.4–3 秒之间；时长为 0 或未知就从开头取。 */
function seekSeconds(durationMs?: number | null): number {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) return 0.4
  const seconds = durationMs / 1000
  if (seconds <= 1.2) return 0
  return Math.min(Math.max(seconds * 0.25, 0.4), 3)
}

async function frame(source: string, target: string, width: number, at: number): Promise<boolean> {
  await mkdir(dirname(target), { recursive: true })
  // 只缩不放：`min(width, iw)` 让小视频保持原尺寸，不把一个 640 宽的片子拉成 900 宽
  // 再存下来（那只是更大的文件，不是更清楚的画面）。逗号在引号里，ffmpeg 才不把它
  // 当成滤波器的分隔符。
  const scale = `scale=w='min(${width},iw)':h=-2:flags=lanczos`
  // -ss 放在 -i 前面是「快进」语义：只解到关键帧附近，不把整个文件读完。
  const ok = await run(['-ss', String(at), '-i', source, '-frames:v', '1', '-vf', scale, '-y', target])
  if (ok) return true
  // 有些容器/编码在 seek 后拿不到帧（时长信息不准时尤其常见）：回退到第一帧。
  if (at > 0) return run(['-i', source, '-frames:v', '1', '-vf', scale, '-y', target])
  return false
}

export interface VideoFrames {
  poster: string | null
  thumb: string | null
}

/**
 * 从视频里抽一帧，写出「查看器用的封面」和「网格用的缩略图」两张（都是 JPEG）。
 * 成功返回写出的绝对路径；任何一步失败都返回 null，不留半个文件在磁盘上。
 */
export async function renderVideoFrames(options: {
  source: string
  poster: string
  thumb: string
  durationMs?: number | null
}): Promise<VideoFrames> {
  if (!(await hasFfmpeg())) return { poster: null, thumb: null }

  const at = seekSeconds(options.durationMs)
  const poster = await frame(options.source, options.poster, 900, at)
  if (!poster) return { poster: null, thumb: null }

  const thumb = await frame(options.source, options.thumb, 460, at)
  // 缩略图抽不出来不算失败：拿封面当缩略图，网格只是稍微大一点。
  return { poster: options.poster, thumb: thumb ? options.thumb : options.poster }
}
