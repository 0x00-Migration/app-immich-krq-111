import type { PGlite } from '@electric-sql/pglite'
import { hashPassword, verifyPassword } from './security'

export type Database = PGlite

export interface UserRow {
  id: string
  email: string
  name: string
  is_admin: boolean
  avatar_color: string
  created_at: Date
}

export interface AssetInput {
  kind: 'photo' | 'video'
  source: 'upload' | 'demo'
  originalPath?: string | null
  thumbPath?: string | null
  posterPath?: string | null
  fileName: string
  mimeType?: string | null
  byteSize?: number
  width?: number
  height?: number
  takenAt?: Date
  checksum?: string | null
  make?: string | null
  model?: string | null
  lens?: string | null
  iso?: number | null
  fNumber?: number | null
  exposure?: string | null
  focal?: number | null
  latitude?: number | null
  longitude?: number | null
  city?: string | null
  durationMs?: number | null
  description?: string | null
  demoSeed?: number | null
  demoScene?: string | null
  demoAr?: number | null
  tags?: string[]
  people?: string[]
}

const ASSET_COLUMNS = `
  a.id, a.owner_id, a.kind, a.source, a.original_path, a.thumb_path, a.poster_path,
  a.file_name, a.mime_type, a.byte_size::float as byte_size, a.width, a.height,
  a.taken_at, a.created_at, a.checksum, a.make, a.model, a.lens, a.iso,
  a.f_number::float as f_number, a.exposure, a.focal::float as focal,
  a.latitude, a.longitude, a.city, a.duration_ms,
  a.is_favorite, a.archived_at, a.deleted_at, a.description,
  a.demo_seed, a.demo_scene, a.demo_ar::float as demo_ar
`

/** The JSON shape the page consumes; mirrors Immich's asset DTO closely enough. */
export function mapAsset(row: Record<string, any>) {
  const taken = row.taken_at instanceof Date ? row.taken_at : new Date(row.taken_at)
  return {
    id: row.id,
    kind: row.kind,
    source: row.source,
    seed: row.demo_seed ?? undefined,
    scene: row.demo_scene ?? undefined,
    ar: row.demo_ar ? Number(row.demo_ar) : row.height ? Number(row.width) / Number(row.height) : 1.5,
    w: Number(row.width) || 0,
    h: Number(row.height) || 0,
    takenAt: taken.getTime(),
    date: taken.toISOString(),
    fileName: row.file_name,
    mimeType: row.mime_type ?? undefined,
    byteSize: Number(row.byte_size) || 0,
    duration: row.duration_ms ? Math.round(Number(row.duration_ms) / 1000) : null,
    isVideo: row.kind === 'video',
    camera: {
      make: row.make ?? '',
      model: row.model ?? '',
      lens: row.lens ?? '',
    },
    iso: row.iso ?? null,
    fNumber: row.f_number ?? null,
    exposure: row.exposure ?? null,
    focal: row.focal ?? null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    city: row.city ?? null,
    favorites: Boolean(row.is_favorite),
    archived: Boolean(row.archived_at),
    deleted: Boolean(row.deleted_at),
    deletedAt: row.deleted_at ? new Date(row.deleted_at).getTime() : null,
    description: row.description ?? '',
    thumbUrl: row.thumb_path ? `/api/assets/${row.id}/thumbnail` : null,
    originalUrl: row.original_path ? `/api/assets/${row.id}/original` : null,
    posterUrl: row.poster_path ? `/api/assets/${row.id}/poster` : null,
    tags: [] as { id?: string; name: string }[],
    people: [] as { id?: string; name: string }[],
  }
}

export interface ListOptions {
  view?: 'timeline' | 'favorites' | 'archive' | 'trash'
  albumId?: string
  tagName?: string
  personId?: string
  city?: string
  query?: string
  kind?: 'photo' | 'video'
  from?: number
  to?: number
  limit?: number
  offset?: number
}

export class Repository {
  /** Exposed for the couple of queries the API runs inline (share links, logs). */
  constructor(readonly db: Database) {}

  async hasUsers(): Promise<boolean> {
    const { rows } = await this.db.query<{ count: number }>('select count(*)::int as count from app_user')
    return (rows[0]?.count ?? 0) > 0
  }

  async createUser(input: {
    email: string
    name: string
    password: string
    isAdmin?: boolean
    avatarColor?: string
  }): Promise<UserRow> {
    const passwordHash = await hashPassword(input.password)
    const { rows } = await this.db.query<UserRow>(
      `insert into app_user (email, name, password_hash, is_admin, avatar_color)
       values (lower($1), $2, $3, $4, coalesce($5, '#4a7dff'))
       returning id, email, name, is_admin, avatar_color, created_at`,
      [input.email, input.name, passwordHash, Boolean(input.isAdmin), input.avatarColor ?? null],
    )
    return rows[0]
  }

  async findUserByEmail(email: string): Promise<(UserRow & { password_hash: string }) | null> {
    const { rows } = await this.db.query<UserRow & { password_hash: string }>(
      `select id, email, name, is_admin, avatar_color, created_at, password_hash
         from app_user where email = lower($1)`,
      [email],
    )
    return rows[0] ?? null
  }

  async userById(id: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>(
      'select id, email, name, is_admin, avatar_color, created_at from app_user where id = $1',
      [id],
    )
    return rows[0] ?? null
  }

  async listUsers(): Promise<UserRow[]> {
    const { rows } = await this.db.query<UserRow>(
      'select id, email, name, is_admin, avatar_color, created_at from app_user order by created_at',
    )
    return rows
  }

  async authenticate(email: string, password: string): Promise<UserRow | null> {
    const user = await this.findUserByEmail(email)
    if (!user) return null
    const ok = await verifyPassword(password, user.password_hash)
    if (!ok) return null
    const { password_hash: _ignored, ...rest } = user
    return rest as UserRow
  }

  async changePassword(userId: string, password: string): Promise<void> {
    await this.db.query('update app_user set password_hash = $2, updated_at = now() where id = $1', [
      userId,
      await hashPassword(password),
    ])
  }

  /* ------------------------------- sessions ------------------------------- */

  async createSession(userId: string, tokenHash: string, ttlSeconds: number): Promise<void> {
    await this.db.query(
      `insert into session (user_id, token_hash, expires_at)
       values ($1, $2, now() + ($3 || ' seconds')::interval)`,
      [userId, tokenHash, String(ttlSeconds)],
    )
  }

  async userForToken(tokenHash: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>(
      `select u.id, u.email, u.name, u.is_admin, u.avatar_color, u.created_at
         from session s join app_user u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now()`,
      [tokenHash],
    )
    return rows[0] ?? null
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.query('delete from session where token_hash = $1', [tokenHash])
  }

  /* -------------------------------- assets -------------------------------- */

  async createAsset(ownerId: string, input: AssetInput): Promise<any> {
    const { rows } = await this.db.query<{ id: string }>(
      `insert into asset (
         owner_id, kind, source, original_path, thumb_path, poster_path,
         file_name, mime_type, byte_size, width, height, taken_at, checksum,
         make, model, lens, iso, f_number, exposure, focal, latitude, longitude, city,
         duration_ms, description, demo_seed, demo_scene, demo_ar
       ) values (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
       ) returning id`,
      [
        ownerId, input.kind, input.source, input.originalPath ?? null, input.thumbPath ?? null,
        input.posterPath ?? null, input.fileName, input.mimeType ?? null, input.byteSize ?? 0,
        input.width ?? 0, input.height ?? 0, input.takenAt ?? new Date(), input.checksum ?? null,
        input.make ?? null, input.model ?? null, input.lens ?? null, input.iso ?? null,
        input.fNumber ?? null, input.exposure ?? null, input.focal ?? null,
        input.latitude ?? null, input.longitude ?? null, input.city ?? null,
        input.durationMs ?? null, input.description ?? null,
        input.demoSeed ?? null, input.demoScene ?? null, input.demoAr ?? null,
      ],
    )
    const id = rows[0].id
    if (input.tags?.length) await this.attachTags(id, input.tags)
    if (input.people?.length) await this.attachPeople(id, input.people)
    return this.assetById(ownerId, id)
  }

  private assetFilter(userId: string, options: ListOptions): { where: string; params: any[] } {
    const params: any[] = [userId]
    const clauses: string[] = []
    const view = options.view ?? 'timeline'

    if (view === 'trash') {
      clauses.push('a.deleted_at is not null')
    } else {
      clauses.push('a.deleted_at is null')
      if (view === 'archive') clauses.push('a.archived_at is not null')
      else clauses.push('a.archived_at is null')
      if (view === 'favorites') clauses.push('a.is_favorite = true')
    }

    if (options.kind) {
      params.push(options.kind)
      clauses.push(`a.kind = $${params.length}`)
    }
    if (options.city) {
      params.push(options.city)
      clauses.push(`a.city = $${params.length}`)
    }
    if (options.from) {
      params.push(new Date(options.from))
      clauses.push(`a.taken_at >= $${params.length}`)
    }
    if (options.to) {
      params.push(new Date(options.to))
      clauses.push(`a.taken_at < $${params.length}`)
    }
    if (options.query) {
      params.push(`%${options.query}%`)
      clauses.push(`(a.file_name ilike $${params.length} or coalesce(a.description,'') ilike $${params.length}
                    or coalesce(a.city,'') ilike $${params.length} or coalesce(a.model,'') ilike $${params.length}
                    or exists (select 1 from asset_tag at join tag t on t.id = at.tag_id
                                where at.asset_id = a.id and t.name ilike $${params.length}))`)
    }
    if (options.tagName) {
      params.push(options.tagName)
      clauses.push(`exists (select 1 from asset_tag at join tag t on t.id = at.tag_id
                             where at.asset_id = a.id and t.name = $${params.length})`)
    }
    if (options.personId) {
      params.push(options.personId)
      clauses.push(`exists (select 1 from asset_person ap where ap.asset_id = a.id and ap.person_id = $${params.length})`)
    }
    if (options.albumId) {
      params.push(options.albumId)
      clauses.push(`exists (select 1 from album_asset aa where aa.asset_id = a.id and aa.album_id = $${params.length})`)
    }

    return { where: clauses.join(' and '), params }
  }

  async listAssets(userId: string, options: ListOptions = {}): Promise<any[]> {
    const { where, params } = this.assetFilter(userId, options)
    const limit = Math.min(Math.max(options.limit ?? 2000, 1), 5000)
    const offset = Math.max(options.offset ?? 0, 0)
    params.push(limit, offset)

    const { rows } = await this.db.query<Record<string, any>>(
      `select ${ASSET_COLUMNS}
         from asset a
        where a.owner_id = $1 and ${where}
        order by a.taken_at desc, a.id desc
        limit $${params.length - 1} offset $${params.length}`,
      params,
    )
    return this.decorate(rows)
  }

  async countAssets(userId: string, options: ListOptions = {}): Promise<number> {
    const { where, params } = this.assetFilter(userId, options)
    const { rows } = await this.db.query<{ count: number }>(
      `select count(*)::int as count from asset a where a.owner_id = $1 and ${where}`,
      params,
    )
    return rows[0].count
  }

  async assetById(userId: string, id: string): Promise<any | null> {
    const { rows } = await this.db.query<Record<string, any>>(
      `select ${ASSET_COLUMNS} from asset a where a.id = $1 and a.owner_id = $2`,
      [id, userId],
    )
    if (!rows.length) return null
    const [asset] = await this.decorate(rows)
    return asset
  }

  /** Raw row, including file paths, for the streaming endpoints. */
  async assetRow(userId: string, id: string): Promise<Record<string, any> | null> {
    const { rows } = await this.db.query<Record<string, any>>(
      'select * from asset where id = $1 and owner_id = $2',
      [id, userId],
    )
    return rows[0] ?? null
  }

  private async decorate(rows: Record<string, any>[]): Promise<any[]> {
    if (!rows.length) return []
    const ids = rows.map((row) => row.id)

    const [tags, people] = await Promise.all([
      this.db.query<{ asset_id: string; id: string; name: string }>(
        `select at.asset_id, t.id, t.name from asset_tag at join tag t on t.id = at.tag_id
          where at.asset_id = any($1::uuid[])`,
        [ids],
      ),
      this.db.query<{ asset_id: string; id: string; name: string }>(
        `select ap.asset_id, p.id, p.name from asset_person ap join person p on p.id = ap.person_id
          where ap.asset_id = any($1::uuid[])`,
        [ids],
      ),
    ])

    const tagMap = new Map<string, { id: string; name: string }[]>()
    for (const row of tags.rows) {
      if (!tagMap.has(row.asset_id)) tagMap.set(row.asset_id, [])
      tagMap.get(row.asset_id)!.push({ id: row.id, name: row.name })
    }
    const peopleMap = new Map<string, { id: string; name: string }[]>()
    for (const row of people.rows) {
      if (!peopleMap.has(row.asset_id)) peopleMap.set(row.asset_id, [])
      peopleMap.get(row.asset_id)!.push({ id: row.id, name: row.name })
    }

    return rows.map((row) => {
      const asset = mapAsset(row)
      asset.tags = tagMap.get(row.id) ?? []
      asset.people = peopleMap.get(row.id) ?? []
      return asset
    })
  }

  async patchAsset(
    userId: string,
    id: string,
    patch: { isFavorite?: boolean; archived?: boolean; description?: string; takenAt?: number; city?: string },
  ): Promise<any | null> {
    const sets: string[] = []
    const params: any[] = [id, userId]

    if (patch.isFavorite !== undefined) {
      params.push(patch.isFavorite)
      sets.push(`is_favorite = $${params.length}`)
    }
    if (patch.archived !== undefined) {
      sets.push(patch.archived ? 'archived_at = now()' : 'archived_at = null')
    }
    if (patch.description !== undefined) {
      params.push(patch.description)
      sets.push(`description = $${params.length}`)
    }
    if (patch.takenAt !== undefined) {
      params.push(new Date(patch.takenAt))
      sets.push(`taken_at = $${params.length}`)
    }
    if (patch.city !== undefined) {
      params.push(patch.city)
      sets.push(`city = $${params.length}`)
    }
    if (!sets.length) return this.assetById(userId, id)

    await this.db.query(`update asset set ${sets.join(', ')} where id = $1 and owner_id = $2`, params)
    return this.assetById(userId, id)
  }

  async trashAssets(userId: string, ids: string[]): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `with touched as (
         update asset set deleted_at = now() where owner_id = $1 and id = any($2::uuid[]) returning 1
       ) select count(*)::int as count from touched`,
      [userId, ids],
    )
    return rows[0].count
  }

  async restoreAssets(userId: string, ids: string[]): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `with touched as (
         update asset set deleted_at = null, archived_at = null
          where owner_id = $1 and id = any($2::uuid[]) returning 1
       ) select count(*)::int as count from touched`,
      [userId, ids],
    )
    return rows[0].count
  }

  async deleteForever(userId: string, ids: string[]): Promise<{ count: number; paths: string[] }> {
    const { rows } = await this.db.query<{ original_path: string | null; thumb_path: string | null; poster_path: string | null }>(
      `delete from asset where owner_id = $1 and id = any($2::uuid[])
       returning original_path, thumb_path, poster_path`,
      [userId, ids],
    )
    const paths = rows
      .flatMap((row) => [row.original_path, row.thumb_path, row.poster_path])
      .filter((value): value is string => Boolean(value))
    return { count: rows.length, paths }
  }

  async emptyTrash(userId: string): Promise<{ count: number; paths: string[] }> {
    const { rows } = await this.db.query<{ original_path: string | null; thumb_path: string | null; poster_path: string | null }>(
      `delete from asset where owner_id = $1 and deleted_at is not null
       returning original_path, thumb_path, poster_path`,
      [userId],
    )
    const paths = rows
      .flatMap((row) => [row.original_path, row.thumb_path, row.poster_path])
      .filter((value): value is string => Boolean(value))
    return { count: rows.length, paths }
  }

  async setTags(assetId: string, tags: string[]): Promise<void> {
    await this.db.query('delete from asset_tag where asset_id = $1', [assetId])
    if (tags.length) await this.attachTags(assetId, tags)
  }

  async attachTags(assetId: string, tags: string[]): Promise<void> {
    for (const raw of tags) {
      const name = raw.trim()
      if (!name) continue
      const { rows } = await this.db.query<{ id: string }>(
        `insert into tag (name) values ($1)
         on conflict (name) do update set name = excluded.name
         returning id`,
        [name],
      )
      await this.db.query(
        `insert into asset_tag (asset_id, tag_id) values ($1::uuid, $2::uuid)
         on conflict do nothing`,
        [assetId, rows[0].id],
      )
    }
  }

  async listTags(userId: string): Promise<{ id: string; name: string; count: number; coverAssetId: string | null }[]> {
    const { rows } = await this.db.query<{ id: string; name: string; count: number; cover: string | null }>(
      `select t.id, t.name, count(a.id)::int as count,
              (array_agg(a.id order by a.taken_at desc))[1] as cover
         from tag t
         join asset_tag at on at.tag_id = t.id
         join asset a on a.id = at.asset_id and a.owner_id = $1 and a.deleted_at is null
        group by t.id, t.name
        order by count desc, t.name`,
      [userId],
    )
    return rows.map((row) => ({ id: row.id, name: row.name, count: row.count, coverAssetId: row.cover }))
  }

  /* -------------------------------- albums -------------------------------- */

  async listAlbums(userId: string): Promise<any[]> {
    const { rows } = await this.db.query<Record<string, any>>(
      `select al.*, u.name as owner_name, u.id as owner_id,
              (select count(*)::int from album_asset aa join asset a on a.id = aa.asset_id
                where aa.album_id = al.id and a.deleted_at is null) as asset_count,
              (select coalesce(array_agg(au.user_id), '{}') from album_user au where au.album_id = al.id) as shared_with,
              (select coalesce(array_agg(aa.asset_id::text order by a2.taken_at desc), '{}')
                 from album_asset aa join asset a2 on a2.id = aa.asset_id
                where aa.album_id = al.id and a2.deleted_at is null) as asset_ids,
              (al.owner_id = $1) as is_owner
         from album al
         join app_user u on u.id = al.owner_id
        where al.owner_id = $1 or exists (select 1 from album_user au where au.album_id = al.id and au.user_id = $1)
        order by al.created_at desc`,
      [userId],
    )
    return rows.map((row) => this.mapAlbum(row))
  }

  private mapAlbum(row: Record<string, any>) {
    return {
      id: row.id,
      name: row.name,
      description: row.description ?? '',
      ownerId: row.owner_id,
      ownerName: row.owner_name,
      assetCount: row.asset_count ?? 0,
      assetIds: row.asset_ids ?? [],
      coverAssetId: row.cover_asset_id ?? (row.asset_ids?.[0] ?? null),
      createdAt: new Date(row.created_at).getTime(),
      sharedWith: row.shared_with ?? [],
      shared: (row.shared_with?.length ?? 0) > 0,
      isOwner: row.is_owner ?? undefined,
      shareSlug: row.share_slug ?? null,
      shareExpiresAt: row.share_expires_at ? new Date(row.share_expires_at).getTime() : null,
      hasSharePassword: Boolean(row.share_password_hash),
    }
  }

  async albumForUser(userId: string, albumId: string): Promise<any | null> {
    const { rows } = await this.db.query<Record<string, any>>(
      `select al.*, u.name as owner_name,
              (select count(*)::int from album_asset aa join asset a on a.id = aa.asset_id
                where aa.album_id = al.id and a.deleted_at is null) as asset_count,
              (select coalesce(array_agg(au.user_id), '{}') from album_user au where au.album_id = al.id) as shared_with,
              (select coalesce(array_agg(aa.asset_id::text order by a2.taken_at desc), '{}')
                 from album_asset aa join asset a2 on a2.id = aa.asset_id
                where aa.album_id = al.id and a2.deleted_at is null) as asset_ids,
              (al.owner_id = $2) as is_owner
         from album al join app_user u on u.id = al.owner_id
        where al.id = $1
          and (al.owner_id = $2 or exists (select 1 from album_user au where au.album_id = al.id and au.user_id = $2))`,
      [albumId, userId],
    )
    if (!rows.length) return null
    return this.mapAlbum(rows[0])
  }

  async createAlbum(userId: string, name: string, description = ''): Promise<any> {
    const { rows } = await this.db.query<{ id: string }>(
      'insert into album (owner_id, name, description) values ($1, $2, $3) returning id',
      [userId, name, description],
    )
    return this.albumForUser(userId, rows[0].id)
  }

  async patchAlbum(userId: string, albumId: string, patch: { name?: string; description?: string; coverAssetId?: string }): Promise<any | null> {
    const sets: string[] = ['updated_at = now()']
    const params: any[] = [albumId, userId]
    if (patch.name !== undefined) {
      params.push(patch.name)
      sets.push(`name = $${params.length}`)
    }
    if (patch.description !== undefined) {
      params.push(patch.description)
      sets.push(`description = $${params.length}`)
    }
    if (patch.coverAssetId !== undefined) {
      params.push(patch.coverAssetId)
      sets.push(`cover_asset_id = $${params.length}`)
    }
    await this.db.query(`update album set ${sets.join(', ')} where id = $1 and owner_id = $2`, params)
    return this.albumForUser(userId, albumId)
  }

  async deleteAlbum(userId: string, albumId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      'delete from album where id = $1 and owner_id = $2 returning id',
      [albumId, userId],
    )
    return rows.length > 0
  }

  async addToAlbum(userId: string, albumId: string, assetIds: string[]): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `with inserted as (
         insert into album_asset (album_id, asset_id)
         select $2::uuid, a.id from asset a
          where a.owner_id = $1 and a.id = any($3::uuid[])
         on conflict do nothing
         returning 1
       ) select count(*)::int as count from inserted`,
      [userId, albumId, assetIds],
    )
    await this.db.query('update album set updated_at = now() where id = $1', [albumId])
    return rows[0].count
  }

  async removeFromAlbum(albumId: string, assetIds: string[]): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `with removed as (
         delete from album_asset where album_id = $1 and asset_id = any($2::uuid[]) returning 1
       ) select count(*)::int as count from removed`,
      [albumId, assetIds],
    )
    return rows[0].count
  }

  async albumAssets(userId: string, albumId: string): Promise<any[]> {
    const { rows } = await this.db.query<Record<string, any>>(
      `select ${ASSET_COLUMNS} from album_asset aa
         join asset a on a.id = aa.asset_id
        where aa.album_id = $1 and a.deleted_at is null
        order by a.taken_at desc`,
      [albumId],
    )
    return this.decorate(rows)
  }

  /** 核心功能 4：把相册分享给站内另一个用户。 */
  async shareAlbumWithUser(albumId: string, userId: string, role: 'viewer' | 'editor' = 'viewer'): Promise<boolean> {
    await this.db.query(
      `insert into album_user (album_id, user_id, role) values ($1, $2, $3)
       on conflict (album_id, user_id) do update set role = excluded.role`,
      [albumId, userId, role],
    )
    return true
  }

  async unshareAlbum(albumId: string, userId: string): Promise<void> {
    await this.db.query('delete from album_user where album_id = $1 and user_id = $2', [albumId, userId])
  }

  /* -------------------------------- people -------------------------------- */

  async listPeople(userId: string): Promise<any[]> {
    const { rows } = await this.db.query<Record<string, any>>(
      `select p.id, p.name, p.hidden, count(a.id)::int as asset_count,
              (array_agg(a.id order by a.taken_at desc))[1] as cover,
              min(a.taken_at) as first_seen, max(a.taken_at) as last_seen
         from person p
         left join asset_person ap on ap.person_id = p.id
         left join asset a on a.id = ap.asset_id and a.deleted_at is null
        where p.owner_id = $1
        group by p.id, p.name, p.hidden
        order by asset_count desc, p.name`,
      [userId],
    )
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      hidden: row.hidden,
      count: row.asset_count ?? 0,
      coverAssetId: row.cover,
      firstSeen: row.first_seen ? new Date(row.first_seen).getTime() : null,
      lastSeen: row.last_seen ? new Date(row.last_seen).getTime() : null,
    }))
  }

  async ensurePerson(userId: string, name: string): Promise<{ id: string; name: string }> {
    const existing = await this.db.query<{ id: string; name: string }>(
      'select id, name from person where owner_id = $1 and name = $2',
      [userId, name],
    )
    if (existing.rows.length) return existing.rows[0]
    const created = await this.db.query<{ id: string; name: string }>(
      'insert into person (owner_id, name) values ($1, $2) returning id, name',
      [userId, name],
    )
    return created.rows[0]
  }

  async attachPeople(assetId: string, names: string[]): Promise<void> {
    for (const name of names) {
      const trimmed = name.trim()
      if (!trimmed) continue
      await this.db.query(
        `insert into asset_person (asset_id, person_id)
         select $1::uuid, id from person where name = $2
         on conflict do nothing`,
        [assetId, trimmed],
      )
    }
  }

  async renamePerson(personId: string, name: string): Promise<void> {
    await this.db.query('update person set name = $2 where id = $1', [personId, name])
  }

  async mergePeople(keepId: string, mergeId: string): Promise<void> {
    await this.db.query(
      `insert into asset_person (asset_id, person_id)
       select asset_id, $1 from asset_person where person_id = $2
       on conflict do nothing`,
      [keepId, mergeId],
    )
    await this.db.query('delete from person where id = $1', [mergeId])
  }

  async hidePerson(personId: string, hidden: boolean): Promise<void> {
    await this.db.query('update person set hidden = $2 where id = $1', [personId, hidden])
  }

  /* ------------------------------- settings ------------------------------- */

  async getSetting<T = any>(key: string, fallback: T): Promise<T> {
    const { rows } = await this.db.query<{ value: any }>('select value from app_setting where key = $1', [key])
    return (rows[0]?.value as T) ?? fallback
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    await this.db.query(
      `insert into app_setting (key, value) values ($1, $2::jsonb)
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    )
  }

  async stats(userId: string): Promise<Record<string, number>> {
    const { rows } = await this.db.query<Record<string, number>>(
      `select
         count(*) filter (where deleted_at is null and archived_at is null)::int as assets,
         count(*) filter (where deleted_at is null and archived_at is null and kind = 'photo')::int as photos,
         count(*) filter (where deleted_at is null and archived_at is null and kind = 'video')::int as videos,
         count(*) filter (where deleted_at is null and is_favorite)::int as favorites,
         count(*) filter (where deleted_at is null and archived_at is not null)::int as archived,
         count(*) filter (where deleted_at is not null)::int as trash,
         coalesce(sum(byte_size) filter (where deleted_at is null), 0)::float as bytes
       from asset where owner_id = $1`,
      [userId],
    )
    const row = rows[0] ?? {}
    return {
      assets: Number(row.assets ?? 0),
      photos: Number(row.photos ?? 0),
      videos: Number(row.videos ?? 0),
      favorites: Number(row.favorites ?? 0),
      archived: Number(row.archived ?? 0),
      trash: Number(row.trash ?? 0),
      bytes: Number(row.bytes ?? 0),
    }
  }

  async cityCounts(userId: string): Promise<{ city: string; count: number }[]> {
    const { rows } = await this.db.query<{ city: string; count: number }>(
      `select city, count(*)::int as count from asset
        where owner_id = $1 and deleted_at is null and city is not null
        group by city order by count desc`,
      [userId],
    )
    return rows
  }
}

