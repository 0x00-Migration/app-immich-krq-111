import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readExif } from './exif'
import type { Repository } from './repository'
import {
  expiredCookie,
  hashToken,
  newSessionToken,
  parseCookies,
  serializeCookie,
  hashPassword,
  verifyPassword,
} from './security'
import { seedDemoLibrary } from './seed'
import { renderVideoFrames } from './video'
import type { AppRuntime } from './runtime'

const COOKIE = 'immich_session'
const SESSION_TTL = 60 * 60 * 24 * 30

export interface ApiContext {
  repo: Repository
  runtime: AppRuntime
  boot: { mode: string; timings: { wasm: number; cluster: number; migrate: number; total: number } }
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })

const fail = (code: string, message: string, status = 400) => json({ error: { code, message } }, status)

/** `1.0 MB · 1280×720` —— 上传记录里那一行，不带语言，中英文界面都读得通。 */
function describeUpload(kind: string, bytes: number, width: number, height: number): string {
  const size = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
  const box = width && height ? `${width}×${height}` : ''
  return [kind, size, box].filter(Boolean).join(' · ')
}

/** `?from=` takes either an epoch millisecond value or an ISO 8601 date. */
function timeParam(value: string | null): number | undefined {
  if (!value) return undefined
  const asNumber = Number(value)
  if (Number.isFinite(asNumber) && asNumber > 0) return asNumber
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif'])
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv'])

function safeExtension(name: string, mime: string, kind: 'photo' | 'video'): string {
  const ext = extname(name).toLowerCase()
  if (kind === 'video') return VIDEO_EXT.has(ext) ? ext : '.mp4'
  if (IMAGE_EXT.has(ext)) return ext
  if (mime === 'image/png') return '.png'
  if (mime === 'image/webp') return '.webp'
  return '.jpg'
}

export function createApi(context: ApiContext) {
  const { repo, runtime, boot } = context

  async function currentUser(request: Request) {
    const token = parseCookies(request.headers.get('cookie'))[COOKIE]
    if (!token) return null
    return repo.userForToken(hashToken(token))
  }

  async function beginSession(userId: string): Promise<string> {
    const token = newSessionToken()
    await repo.createSession(userId, hashToken(token), SESSION_TTL)
    return serializeCookie(COOKIE, token, { maxAgeSeconds: SESSION_TTL, sameSite: 'Lax' })
  }

  async function publicUser(user: { id: string; email: string; name: string; is_admin: boolean; avatar_color: string }) {
    const stats = await repo.stats(user.id)
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      isAdmin: user.is_admin,
      avatarColor: user.avatar_color,
      quota: { usedBytes: stats.bytes },
    }
  }

  async function settingsPayload(userId: string) {
    const stored = await repo.getSetting<Record<string, unknown>>('library', {})
    return {
      dateGroups: true,
      thumbSize: 248,
      slideInterval: 5,
      trashRetentionDays: 30,
      ...stored,
      userId,
    }
  }

  async function albumBySlug(slug: string): Promise<Record<string, any> | null> {
    const { rows } = await repo.db.query<Record<string, any>>('select * from album where share_slug = $1', [slug])
    return rows[0] ?? null
  }

  /** Writes the bytes of an uploaded part and returns the relative path. */
  /**
   * 只认文件头，不引原生依赖。
   *
   * 页面上传前浏览器已经解过一次码，所以界面上塞不进坏图；但直接调 API 可以。
   * 这里按魔数把明显不是图片的字节挡在落盘之前，免得图库里躺一张永远显示不出来
   * 的图（它还会占着存储体检的名额）。视频不嗅探——没有 ffmpeg，解不出来的格式
   * 留给播放器报错。
   */
  async function sniffImage(file: File, mime: string): Promise<string | null> {
    // JPEG 的 SOF 段可能跟在 EXIF 缩略图后面，读前 4 KB 找
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
    const at = (offset: number, ...values: number[]) => values.every((v, i) => head[offset + i] === v)
    const ascii = (offset: number, text: string) =>
      [...text].every((ch, i) => head[offset + i] === ch.charCodeAt(0))

    // 起点是 SOI（FFD8）之外，还要有一个 SOF 段（FFC0–FFCF，跳过 C4/C8/CC），
    // 否则就是「恰好以 FFD8FF 开头」的垃圾。真 JPEG 的 SOF 一定在 SOS 之前。
    const hasSof = () => {
      for (let i = 2; i < head.length - 1; i += 1) {
        if (head[i] !== 0xff) continue
        const marker = head[i + 1]
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
        if (isSof) return true
      }
      return false
    }

    const type = mime.toLowerCase()
    if (type === 'image/jpeg' || type === 'image/jpg') {
      if (!at(0, 0xff, 0xd8, 0xff)) return '这些字节不是 JPEG（文件头不对）'
      return hasSof() ? null : '这些字节不是 JPEG（找不到帧头，可能是截断的文件）'
    }
    if (type === 'image/png') {
      if (!at(0, 0x89, 0x50, 0x4e, 0x47)) return '这些字节不是 PNG（文件头不对）'
      return ascii(12, 'IHDR') ? null : '这些字节不是 PNG（缺 IHDR，可能是截断的文件）'
    }
    if (type === 'image/webp') {
      return ascii(0, 'RIFF') && ascii(8, 'WEBP') ? null : '这些字节不是 WebP（文件头不对）'
    }
    if (type === 'image/gif') {
      return ascii(0, 'GIF8') ? null : '这些字节不是 GIF（文件头不对）'
    }
    if (type === 'image/heic' || type === 'image/heif') {
      return 'HEIC/HEIF 不在这里解码：请先转成 JPEG 或 PNG 再上传'
    }
    return `不支持的图片类型：${type || '未声明'}`
  }

  // 缩略图与封面帧是页面用 canvas 画的。桌面 Chrome 给的是 JPEG，acde 的内嵌
  // webview 只有 PNG 编码器（toBlob 请求 image/jpeg 也返回 PNG），所以这里按
  // 部件自报的类型定扩展名，不让「.jpg 里装 PNG 字节」这种事发生（内容类型
  // 也要跟着文件走，见 mimeOf）。
  const EXT_MIME: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
  }

  function mimeOf(path: string, fallback: string): string {
    return EXT_MIME[extname(path).toLowerCase()] ?? fallback
  }

  function imageExtension(part: File, fallback = '.jpg'): string {
    const type = (part.type || '').split(';')[0].trim().toLowerCase()
    if (type === 'image/png') return '.png'
    if (type === 'image/webp') return '.webp'
    if (type === 'image/jpeg') return '.jpg'
    return fallback
  }

  async function storeFile(part: File, directory: string, name: string, extension: string): Promise<string> {
    const relative = join(directory, `${name}${extension}`)
    const absolute = join(runtime.dataRoot, relative)
    await mkdir(dirname(absolute), { recursive: true })
    await writeFile(absolute, new Uint8Array(await part.arrayBuffer()))
    return relative
  }

  async function serveFile(path: string, request: Request, contentType: string, downloadName?: string) {
    const absolute = join(runtime.dataRoot, path)
    if (!existsSync(absolute)) return fail('not_found', '文件不存在', 404)

    const info = await stat(absolute)
    const range = request.headers.get('range')
    const headers: Record<string, string> = {
      'content-type': contentType,
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=3600',
    }
    if (downloadName) headers['content-disposition'] = `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`

    // 用 node:fs 读字节，不碰 Bun.file：后端进程可能是 Node（acdev CLI 的 PATH 里
    // 没有 bun 时就是），那里没有 Bun 全局；只有 dev-server（真 Bun）才认它。
    // 视频拖动依赖下面的 206 分支。
    const bytes = await readFile(absolute)

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      if (match) {
        const size = bytes.byteLength
        const suffix = !match[1] && match[2] ? Number(match[2]) : null
        // RFC 9110: `bytes=-N` means the LAST N bytes; `bytes=N-` means N to the end.
        const start = suffix !== null ? Math.max(0, size - suffix) : match[1] ? Number(match[1]) : 0
        const end = match[2] && suffix === null ? Math.min(Number(match[2]), size - 1) : size - 1
        if (start < size && start <= end) {
          const chunk = bytes.subarray(start, end + 1)
          return new Response(chunk, {
            status: 206,
            headers: {
              ...headers,
              'content-range': `bytes ${start}-${end}/${bytes.byteLength}`,
              'content-length': String(chunk.byteLength),
            },
          })
        }
      }
    }

    return new Response(bytes, {
      headers: { ...headers, 'content-length': String(bytes.byteLength) },
    })
  }

  async function handleUpload(request: Request, user: { id: string }) {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return fail('bad_request', '需要 multipart/form-data 上传')
    }

    const file = form.get('file')
    if (!(file instanceof File)) return fail('bad_request', '缺少文件')
    if (file.size === 0) return fail('bad_request', '文件为空')

    const metaRaw = form.get('meta')
    let meta: Record<string, any> = {}
    if (typeof metaRaw === 'string' && metaRaw.trim()) {
      try {
        meta = JSON.parse(metaRaw)
      } catch {
        return fail('bad_request', 'meta 不是合法 JSON')
      }
    }

    const declaredKind = meta.kind === 'video' || file.type.startsWith('video/') ? 'video' : 'photo'
    const id = randomUUID()
    const extension = safeExtension(file.name, file.type, declaredKind)
    const datePart = new Date()
    const folder = join('library', String(datePart.getFullYear()), String(datePart.getMonth() + 1).padStart(2, '0'))

    if (declaredKind === 'photo') {
      const rejection = await sniffImage(file, file.type)
      if (rejection) {
        await repo.db.query(
          `insert into import_job (user_id, file_name, status, detail) values ($1, $2, 'failed', $3)`,
          [user.id, file.name || id, rejection],
        )
        return fail('bad_media', rejection, 415)
      }
    }

    const originalPath = await storeFile(file, folder, id, extension)

    const thumbPart = form.get('thumb')
    let thumbPath: string | null = null
    if (thumbPart instanceof File && thumbPart.size > 0) {
      thumbPath = await storeFile(thumbPart, 'thumbs', id, imageExtension(thumbPart))
    }

    const posterPart = form.get('poster')
    let posterPath: string | null = null
    if (posterPart instanceof File && posterPart.size > 0) {
      posterPath = await storeFile(posterPart, 'posters', id, imageExtension(posterPart))
    }

    // 视频的封面帧由后端 ffmpeg 抽（页面截不出来：见 src/backend/video.ts 的说明）。
    // 抽不出来不是错误——没有封面帧的视频在网格与查看器里走中性占位，不假装有画面。
    if (declaredKind === 'video' && !posterPath) {
      const generated = await renderVideoFrames({
        source: join(runtime.dataRoot, originalPath),
        poster: join(runtime.dataRoot, 'posters', `${id}.jpg`),
        thumb: join(runtime.dataRoot, 'thumbs', `${id}.jpg`),
        durationMs: Number(meta.durationMs) || null,
      })
      if (generated.poster) {
        posterPath = join('posters', `${id}.jpg`)
        if (!thumbPath) thumbPath = generated.thumb ? join('thumbs', `${id}.jpg`) : posterPath
      }
    }

    // EXIF comes off the bytes the server received, not from what the page claims.
    let exif: Record<string, any> = {}
    if (declaredKind === 'photo' && (extension === '.jpg' || extension === '.jpeg')) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        exif = readExif(bytes)
      } catch (error) {
        console.warn('[immich] could not read EXIF', (error as Error).message)
      }
    }

    const takenAt = exif.takenAt instanceof Date
      ? exif.takenAt
      : meta.takenAt
        ? new Date(meta.takenAt)
        : new Date(file.lastModified || Date.now())

    try {
      const asset = await repo.createAsset(user.id, {
        kind: declaredKind,
        source: 'upload',
        originalPath,
        thumbPath,
        posterPath,
        fileName: file.name || `${id}${extension}`,
        mimeType: file.type || (declaredKind === 'video' ? 'video/mp4' : 'image/jpeg'),
        byteSize: file.size,
        width: Number(meta.width) || 0,
        height: Number(meta.height) || 0,
        takenAt,
        checksum: typeof meta.checksum === 'string' ? meta.checksum : null,
        make: exif.make ?? meta.make ?? null,
        model: exif.model ?? meta.model ?? null,
        lens: exif.lens ?? meta.lens ?? null,
        iso: exif.iso ?? null,
        fNumber: exif.fNumber ?? null,
        exposure: exif.exposure ?? null,
        focal: exif.focal ?? null,
        latitude: exif.latitude ?? (typeof meta.latitude === 'number' ? meta.latitude : null),
        longitude: exif.longitude ?? (typeof meta.longitude === 'number' ? meta.longitude : null),
        city: typeof meta.city === 'string' ? meta.city : null,
        durationMs: Number(meta.durationMs) || null,
        tags: Array.isArray(meta.tags) ? meta.tags.filter((tag: unknown) => typeof tag === 'string') : [],
        people: Array.isArray(meta.people) ? meta.people.filter((person: unknown) => typeof person === 'string') : [],
      })

      await repo.db.query(
        `insert into import_job (user_id, file_name, status, detail, asset_id)
         values ($1, $2, 'done', $3, $4)`,
        [user.id, file.name || id, describeUpload(declaredKind, file.size, Number(meta.width) || 0, Number(meta.height) || 0), asset.id],
      )

      if (Array.isArray(meta.albumIds) && meta.albumIds.length) {
        for (const albumId of meta.albumIds) {
          if (typeof albumId !== 'string') continue
          const album = await repo.albumForUser(user.id, albumId)
          if (album && album.isOwner) await repo.addToAlbum(user.id, albumId, [asset.id])
        }
      }

      return json({ asset }, 201)
    } catch (error) {
      await repo.db.query(
        `insert into import_job (user_id, file_name, status, detail) values ($1, $2, 'failed', $3)`,
        [user.id, file.name || id, (error as Error).message],
      )
      await Promise.all([
        rm(join(runtime.dataRoot, originalPath), { force: true }),
        thumbPath ? rm(join(runtime.dataRoot, thumbPath), { force: true }) : null,
        posterPath ? rm(join(runtime.dataRoot, posterPath), { force: true }) : null,
      ])
      throw error
    }
  }

  /**
   * 公开链接（无登录）的全部路由。访问者没有会话，凭 slug 授权；
   * 设了访问码的相册还要带 ?code=。返回 null 表示不是公开路由。
   */
  async function servePublic(request: Request, url: URL, path: string, method: string): Promise<Response | null> {
    if (method !== 'GET') return null

    const publicMedia =
      /^\/api\/public\/album\/([A-Za-z0-9]{10,32})\/asset\/([0-9a-f-]{36})\/(original|poster|thumbnail)$/.exec(path)
    if (publicMedia) {
      const [, slug, assetId, kind] = publicMedia
      const album = await albumBySlug(slug)
      if (!album) return fail('not_found', '链接不存在或已失效', 404)
      if (album.share_expires_at && new Date(album.share_expires_at).getTime() < Date.now()) {
        return fail('expired', '链接已过期', 410)
      }
      if (album.share_password_hash) {
        const code = url.searchParams.get('code') ?? ''
        if (!code) return fail('bad_code', '需要访问码', 401)
        if (!(await verifyPassword(code, album.share_password_hash))) return fail('bad_code', '访问码不正确', 401)
      }
      const member = await repo.db.query('select 1 from album_asset where album_id = $1 and asset_id = $2', [
        album.id,
        assetId,
      ])
      if (!member.rows.length) return fail('not_found', '这张照片不在这个相册里', 404)

      const row = await repo.assetRow(album.owner_id, assetId)
      if (!row) return fail('not_found', '资产不存在', 404)
      if (kind === 'thumbnail') {
        if (!row.thumb_path) return fail('not_found', '没有缩略图', 404)
        return serveFile(row.thumb_path, request, mimeOf(row.thumb_path, 'image/jpeg'))
      }
      if (kind === 'poster') {
        if (!row.poster_path) return fail('not_found', '没有封面帧', 404)
        return serveFile(row.poster_path, request, mimeOf(row.poster_path, 'image/jpeg'))
      }
      if (!row.original_path) return fail('not_found', '没有原始文件', 404)
      return serveFile(row.original_path, request, row.mime_type ?? 'application/octet-stream', row.file_name)
    }

    const publicAlbum = /^\/api\/public\/album\/([A-Za-z0-9]{10,32})$/.exec(path)
    if (publicAlbum) {
      const slug = publicAlbum[1]
      const row = await albumBySlug(slug)
      if (!row) return fail('not_found', '链接不存在或已失效', 404)
      if (row.share_expires_at && new Date(row.share_expires_at).getTime() < Date.now()) {
        return fail('expired', '链接已过期', 410)
      }
      const code = url.searchParams.get('code') ?? ''
      if (row.share_password_hash) {
        if (!code) return json({ requiresCode: true, name: row.name }, 200)
        if (!(await verifyPassword(code, row.share_password_hash))) return fail('bad_code', '访问码不正确', 401)
      }

      const owner = await repo.userById(row.owner_id)
      const assets = await repo.albumAssets(row.owner_id, row.id)
      const suffix = code ? `?code=${encodeURIComponent(code)}` : ''
      return json({
        album: { id: row.id, name: row.name, description: row.description, ownerName: owner?.name ?? '' },
        assets: assets.map((asset) => ({
          ...asset,
          originalUrl: asset.originalUrl ? `/api/public/album/${slug}/asset/${asset.id}/original${suffix}` : null,
          posterUrl: asset.posterUrl ? `/api/public/album/${slug}/asset/${asset.id}/poster${suffix}` : null,
          thumbUrl: asset.thumbUrl ? `/api/public/album/${slug}/asset/${asset.id}/thumbnail${suffix}` : null,
        })),
      })
    }

    return null
  }

  async function route(request: Request, url: URL): Promise<Response> {
    const path = url.pathname
    const method = request.method

    // 公开链接必须在鉴权之前处理：访问者本来就没有会话。
    if (path.startsWith('/api/public/')) {
      const handled = await servePublic(request, url, path, method)
      if (handled) return handled
    }

    if (path === '/api/health') {
      return json({ status: 'ok', app: 'immich', boot })
    }

    if (path === '/api/bootstrap' && method === 'GET') {
      const setupRequired = !(await repo.hasUsers())
      if (setupRequired) return json({ setupRequired: true, boot })
      const user = await currentUser(request)
      if (!user) return json({ setupRequired: false, authenticated: false, boot })

      const [me, users, assets, albums, people, tags, stats, settings, cities, userCounts] = await Promise.all([
        publicUser(user),
        repo.listUsers(),
        repo.listAssets(user.id, { view: 'timeline', limit: 5000 }),
        repo.listAlbums(user.id),
        repo.listPeople(user.id),
        repo.listTags(user.id),
        repo.stats(user.id),
        settingsPayload(user.id),
        repo.cityCounts(user.id),
        repo.db.query<Record<string, any>>(
          `select owner_id, count(*)::int as assets, coalesce(sum(byte_size), 0)::float as bytes
             from asset where deleted_at is null group by owner_id`,
        ),
      ])

      const countsByOwner = new Map((userCounts.rows ?? []).map((row) => [row.owner_id, row]))

      // Albums shared with this user hold the owner's assets, which are not in
      // this user's library. Send them along so the album can be opened, marked
      // so the timeline never mixes them into "my" photos.
      const ownIds = new Set((assets as any[]).map((asset) => asset.id))
      const extra: any[] = []
      for (const album of albums as any[]) {
        if (album.ownerId === user.id) continue
        for (const asset of await repo.albumAssets(album.ownerId, album.id)) {
          if (ownIds.has(asset.id)) continue
          ownIds.add(asset.id)
          extra.push({ ...asset, sharedOnly: true })
        }
      }

      return json({
        setupRequired: false,
        authenticated: true,
        boot,
        user: me,
        users: users.map((row) => ({
          id: row.id,
          email: row.email,
          name: row.name,
          isAdmin: row.is_admin,
          avatarColor: row.avatar_color,
          assets: Number(countsByOwner.get(row.id)?.assets ?? 0),
          bytes: Number(countsByOwner.get(row.id)?.bytes ?? 0),
        })),
        assets: [...(assets as any[]), ...extra],
        albums,
        people,
        tags,
        stats,
        settings,
        cities,
      })
    }

    /* ------------------------------- auth ------------------------------- */

    if (path === '/api/auth/setup' && method === 'POST') {
      if (await repo.hasUsers()) return fail('already_setup', '管理员已存在', 409)

      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const password = typeof body.password === 'string' ? body.password : ''

      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('bad_email', '邮箱格式不正确')
      if (name.length < 1 || name.length > 60) return fail('bad_name', '名字长度为 1–60 个字符')
      if (password.length < 8) return fail('bad_password', '密码至少 8 位')

      const user = await repo.createUser({ email, name, password, isAdmin: true })
      const seeded = await seedDemoLibrary(repo, user.id)
      const cookie = await beginSession(user.id)

      return json(
        { user: await publicUser(user), seeded, setupRequired: false },
        201,
        { 'set-cookie': cookie },
      )
    }

    if (path === '/api/auth/login' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const email = typeof body.email === 'string' ? body.email : ''
      const password = typeof body.password === 'string' ? body.password : ''
      const user = await repo.authenticate(email, password)
      if (!user) return fail('bad_credentials', '邮箱或密码不正确', 401)
      const cookie = await beginSession(user.id)
      return json({ user: await publicUser(user) }, 200, { 'set-cookie': cookie })
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      const token = parseCookies(request.headers.get('cookie'))[COOKIE]
      if (token) await repo.deleteSession(hashToken(token))
      return json({ ok: true }, 200, { 'set-cookie': expiredCookie(COOKIE) })
    }

    if (path === '/api/auth/me' && method === 'GET') {
      const user = await currentUser(request)
      if (!user) return fail('unauthorized', '未登录', 401)
      return json({ user: await publicUser(user) })
    }

    const user = await currentUser(request)
    if (!user) return fail('unauthorized', '未登录', 401)

    /* ------------------------- remote media fetch ------------------------ */

    // 总管的 upload_asset 可以给一个地址，而不是把字节塞进参数：页面拿不到
    // 跨域的字节，后端可以（出站走系统代理）。只带图片和视频，限时限量。
    if (path === '/api/fetch-remote' && method === 'GET') {
      const target = url.searchParams.get('url') ?? ''
      if (!/^https?:\/\//i.test(target)) return fail('bad_url', '只支持 http 与 https 地址')

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 20000)
      try {
        const remote = await fetch(target, { signal: controller.signal, redirect: 'follow' })
        if (!remote.ok) return fail('fetch_failed', `对方返回 ${remote.status}`, 502)
        const type = (remote.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
        if (!type.startsWith('image/') && !type.startsWith('video/')) {
          return fail('bad_type', `这个地址给的不是图片或视频（${type || '未知类型'}）`, 415)
        }
        const bytes = await remote.arrayBuffer()
        if (bytes.byteLength > 64 * 1024 * 1024) return fail('too_large', '超过 64 MB', 413)
        return new Response(bytes, {
          headers: { 'content-type': type, 'cache-control': 'no-store', 'content-length': String(bytes.byteLength) },
        })
      } catch (error) {
        return fail('fetch_failed', error instanceof Error ? error.message : '取不到这个地址', 502)
      } finally {
        clearTimeout(timer)
      }
    }

    /* ------------------------------- users ------------------------------ */

    if (path === '/api/users' && method === 'GET') {
      const rows = await repo.listUsers()
      const { rows: counts } = await repo.db.query<Record<string, any>>(
        `select owner_id, count(*)::int as assets, coalesce(sum(byte_size), 0)::float as bytes
           from asset where deleted_at is null group by owner_id`,
      )
      const byOwner = new Map(counts.map((row) => [row.owner_id, row]))
      return json({
        users: rows.map((row) => ({
          id: row.id,
          email: row.email,
          name: row.name,
          isAdmin: row.is_admin,
          assets: Number(byOwner.get(row.id)?.assets ?? 0),
          bytes: Number(byOwner.get(row.id)?.bytes ?? 0),
        })),
      })
    }

    if (path === '/api/users' && method === 'POST') {
      if (!user.is_admin) return fail('forbidden', '只有管理员能创建用户', 403)
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const password = typeof body.password === 'string' ? body.password : ''
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('bad_email', '邮箱格式不正确')
      if (!name) return fail('bad_name', '需要名字')
      if (password.length < 8) return fail('bad_password', '密码至少 8 位')
      if (await repo.findUserByEmail(email)) return fail('email_taken', '邮箱已被占用', 409)

      const created = await repo.createUser({ email, name, password, isAdmin: Boolean(body.isAdmin) })
      return json({ user: { id: created.id, email: created.email, name: created.name, isAdmin: created.is_admin } }, 201)
    }

    /* ------------------------------ assets ------------------------------ */

    if (path === '/api/assets' && method === 'GET') {
      const view = (url.searchParams.get('view') ?? 'timeline') as 'timeline' | 'favorites' | 'archive' | 'trash'
      const assets = await repo.listAssets(user.id, {
        view,
        query: url.searchParams.get('query') ?? undefined,
        city: url.searchParams.get('city') ?? undefined,
        tagName: url.searchParams.get('tag') ?? undefined,
        personId: url.searchParams.get('personId') ?? undefined,
        albumId: url.searchParams.get('albumId') ?? undefined,
        kind: (url.searchParams.get('kind') as 'photo' | 'video') ?? undefined,
        from: timeParam(url.searchParams.get('from')),
        to: timeParam(url.searchParams.get('to')),
        limit: Number(url.searchParams.get('limit')) || 2000,
        offset: Number(url.searchParams.get('offset')) || 0,
      })
      return json({ assets })
    }

    if (path === '/api/assets' && method === 'POST') {
      return handleUpload(request, user)
    }

    const assetMatch = /^\/api\/assets\/([0-9a-f-]{36})(?:\/(thumbnail|original|poster))?$/.exec(path)
    if (assetMatch) {
      const [, assetId, kind] = assetMatch
      const row = await repo.assetRow(user.id, assetId)
      if (!row) return fail('not_found', '资产不存在', 404)

      if (kind === 'thumbnail') {
        if (!row.thumb_path) return fail('not_found', '该资产没有缩略图', 404)
        return serveFile(row.thumb_path, request, mimeOf(row.thumb_path, 'image/jpeg'))
      }
      if (kind === 'poster') {
        if (!row.poster_path) return fail('not_found', '该资产没有封面帧', 404)
        return serveFile(row.poster_path, request, mimeOf(row.poster_path, 'image/jpeg'))
      }
      if (kind === 'original') {
        if (!row.original_path) return fail('not_found', '演示资产没有原始文件', 404)
        return serveFile(row.original_path, request, row.mime_type ?? 'application/octet-stream', row.file_name)
      }

      if (method === 'GET') {
        const asset = await repo.assetById(user.id, assetId)
        return asset ? json({ asset }) : fail('not_found', '资产不存在', 404)
      }

      if (method === 'PATCH') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        const asset = await repo.patchAsset(user.id, assetId, {
          isFavorite: typeof body.isFavorite === 'boolean' ? body.isFavorite : undefined,
          archived: typeof body.archived === 'boolean' ? body.archived : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          takenAt: typeof body.takenAt === 'number' ? body.takenAt : undefined,
          city: typeof body.city === 'string' ? body.city : undefined,
        })
        return asset ? json({ asset }) : fail('not_found', '资产不存在', 404)
      }
    }

    if (path === '/api/assets/trash' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { ids?: string[] }
      const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : []
      if (!ids.length) return fail('bad_request', '缺少 ids')
      return json({ count: await repo.trashAssets(user.id, ids) })
    }

    if (path === '/api/assets/restore' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { ids?: string[] }
      const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : []
      if (!ids.length) return fail('bad_request', '缺少 ids')
      return json({ count: await repo.restoreAssets(user.id, ids) })
    }

    if (path === '/api/assets/delete' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { ids?: string[] }
      const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : []
      if (!ids.length) return fail('bad_request', '缺少 ids')
      const { count, paths } = await repo.deleteForever(user.id, ids)
      await Promise.all(paths.map((filePath) => rm(join(runtime.dataRoot, filePath), { force: true })))
      return json({ count })
    }

    if (path === '/api/trash/empty' && method === 'POST') {
      const { count, paths } = await repo.emptyTrash(user.id)
      await Promise.all(paths.map((filePath) => rm(join(runtime.dataRoot, filePath), { force: true })))
      return json({ count })
    }

    /* ------------------------------ albums ------------------------------ */

    if (path === '/api/albums' && method === 'GET') {
      return json({ albums: await repo.listAlbums(user.id) })
    }

    if (path === '/api/albums' && method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return fail('bad_name', '相册需要名字')
      const album = await repo.createAlbum(user.id, name, typeof body.description === 'string' ? body.description : '')
      if (Array.isArray(body.assetIds) && body.assetIds.length) {
        await repo.addToAlbum(user.id, album.id, body.assetIds.filter((id): id is string => typeof id === 'string'))
      }
      return json({ album: await repo.albumForUser(user.id, album.id) }, 201)
    }

    const albumMatch = /^\/api\/albums\/([0-9a-f-]{36})(?:\/(assets|share|share-link))?$/.exec(path)
    if (albumMatch) {
      const [, albumId, action] = albumMatch
      const album = await repo.albumForUser(user.id, albumId)
      if (!album) return fail('not_found', '相册不存在', 404)

      if (!action && method === 'GET') {
        return json({ album, assets: await repo.albumAssets(user.id, albumId) })
      }
      if (!action && method === 'PATCH') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能修改相册', 403)
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        const updated = await repo.patchAlbum(user.id, albumId, {
          name: typeof body.name === 'string' ? body.name.trim() : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          coverAssetId: typeof body.coverAssetId === 'string' ? body.coverAssetId : undefined,
        })
        return json({ album: updated })
      }
      if (!action && method === 'DELETE') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能删除相册', 403)
        await repo.deleteAlbum(user.id, albumId)
        return json({ ok: true })
      }

      if (action === 'assets' && method === 'POST') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能加图', 403)
        const body = (await request.json().catch(() => ({}))) as { assetIds?: string[] }
        const ids = Array.isArray(body.assetIds) ? body.assetIds.filter((id) => typeof id === 'string') : []
        if (!ids.length) return fail('bad_request', '缺少 assetIds')
        return json({ added: await repo.addToAlbum(user.id, albumId, ids) })
      }

      if (action === 'assets' && method === 'DELETE') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能移出照片', 403)
        const body = (await request.json().catch(() => ({}))) as { assetIds?: string[] }
        const ids = Array.isArray(body.assetIds) ? body.assetIds.filter((id) => typeof id === 'string') : []
        return json({ removed: await repo.removeFromAlbum(albumId, ids) })
      }

      // 核心功能 4：分享给站内另一个用户
      if (action === 'share' && method === 'POST') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能分享', 403)
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        const targetId = typeof body.userId === 'string' ? body.userId : ''
        if (!targetId) return fail('bad_request', '缺少 userId')
        if (targetId === user.id) return fail('bad_request', '不能分享给自己')
        const target = await repo.userById(targetId)
        if (!target) return fail('not_found', '用户不存在', 404)
        await repo.shareAlbumWithUser(albumId, targetId, body.role === 'editor' ? 'editor' : 'viewer')
        return json({ album: await repo.albumForUser(user.id, albumId) })
      }

      if (action === 'share' && method === 'DELETE') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能取消分享', 403)
        const targetId = url.searchParams.get('userId') ?? ''
        if (!targetId) return fail('bad_request', '缺少 userId')
        await repo.unshareAlbum(albumId, targetId)
        return json({ album: await repo.albumForUser(user.id, albumId) })
      }

      // 新功能：带访问码与有效期的公开链接
      if (action === 'share-link' && method === 'POST') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能创建公开链接', 403)
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        // 有效期按整小时算；小数或负数不是界面会发的值，但不能让它变成 500。
        const hoursRaw = Number(body.expiresInHours)
        const hours = Number.isFinite(hoursRaw) && hoursRaw > 0 ? Math.max(1, Math.ceil(hoursRaw)) : 0
        const password = typeof body.password === 'string' ? body.password : ''
        const slug = randomUUID().replace(/-/g, '').slice(0, 22)
        await repo.db.query(
          `update album set share_slug = $2,
                share_password_hash = $3,
                share_expires_at = case when $4 > 0 then now() + ($4 || ' hours')::interval else null end
            where id = $1`,
          [albumId, slug, password ? await hashPassword(password) : null, String(hours)],
        )
        return json({ album: await repo.albumForUser(user.id, albumId), slug })
      }

      if (action === 'share-link' && method === 'DELETE') {
        if (!album.isOwner) return fail('forbidden', '只有所有者能取消公开链接', 403)
        await repo.db.query(
          'update album set share_slug = null, share_password_hash = null, share_expires_at = null where id = $1',
          [albumId],
        )
        return json({ album: await repo.albumForUser(user.id, albumId) })
      }
    }

    /* ------------------------------- meta ------------------------------- */

    if (path === '/api/tags' && method === 'GET') return json({ tags: await repo.listTags(user.id) })
    if (path === '/api/people' && method === 'GET') return json({ people: await repo.listPeople(user.id) })
    if (path === '/api/stats' && method === 'GET') {
      return json({ stats: await repo.stats(user.id), cities: await repo.cityCounts(user.id) })
    }

    const personMatch = /^\/api\/people\/([0-9a-f-]{36})(?:\/(merge|hide))?$/.exec(path)
    if (personMatch && method === 'PATCH') {
      const [, personId, action] = personMatch
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      if (action === 'merge') {
        const target = typeof body.mergeInto === 'string' ? body.mergeInto : ''
        if (!target) return fail('bad_request', '缺少 mergeInto')
        await repo.mergePeople(target, personId)
      } else if (action === 'hide') {
        await repo.hidePerson(personId, Boolean(body.hidden))
      } else if (typeof body.name === 'string') {
        await repo.renamePerson(personId, body.name.trim())
      }
      return json({ people: await repo.listPeople(user.id) })
    }

    if (path === '/api/settings' && method === 'GET') {
      return json({ settings: await settingsPayload(user.id) })
    }
    if (path === '/api/settings' && method === 'PATCH') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const stored = await repo.getSetting<Record<string, unknown>>('library', {})
      const next = { ...stored, ...body }
      delete (next as any).userId
      await repo.setSetting('library', next)
      return json({ settings: await settingsPayload(user.id) })
    }

    // 新功能：上传记录。每次导入都写一行 import_job，这里把它读出来给人看，
    // 失败的那次也留着（连同原因），排查「为什么这张图没进来」时用得上。
    if (path === '/api/import/jobs' && method === 'GET') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 30, 1), 200)
      const { rows } = await repo.db.query<Record<string, any>>(
        `select id, file_name, status, detail, asset_id, created_at
           from import_job where user_id = $1
          order by created_at desc, id desc limit $2`,
        [user.id, limit],
      )
      const { rows: totals } = await repo.db.query<Record<string, any>>(
        `select count(*) filter (where status = 'done')::int as done,
                count(*) filter (where status = 'failed')::int as failed
           from import_job where user_id = $1`,
        [user.id],
      )
      return json({
        jobs: rows.map((row) => ({
          id: row.id,
          fileName: row.file_name,
          status: row.status,
          detail: row.detail ?? '',
          assetId: row.asset_id ?? null,
          createdAt: new Date(row.created_at).getTime(),
        })),
        totals: { done: totals[0]?.done ?? 0, failed: totals[0]?.failed ?? 0 },
      })
    }

    if (path === '/api/migration/status' && method === 'GET') {
      return json({
        upstream: runtime.upstream,
        boot,
        dataRoot: runtime.dataRoot,
        // 这一组是「上游要三个服务，这里各是什么」的机器可读回答。写实测，
        // 不写设想：valkey 没有队列（上传同步写）；ffmpeg 只用系统自带的那个，
        // 而且只抽视频封面帧、不转码；播放靠运行时自己的解码器（Dopame OS 客户机
        // 有，Windows 的 acdev dev 窗口没有）。
        services: {
          postgresql: 'pglite (PostgreSQL 19, WebAssembly, in-process)',
          valkey: 'not used: uploads are written synchronously, import_job records the result',
          ffmpeg: 'only for video poster frames (src/backend/video.ts), no transcode; uses the ffmpeg the OS ships',
          machineLearning: 'disabled (out of the checklist)',
        },
      })
    }

    return fail('not_found', `没有这个接口：${method} ${path}`, 404)
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    try {
      return await route(request, url)
    } catch (error) {
      console.error('[immich] request failed', url.pathname, error)
      const message = error instanceof Error ? error.message : String(error)
      return fail('internal_error', message, 500)
    }
  }
}
