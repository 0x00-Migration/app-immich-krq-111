import { albums as demoAlbums, assets as demoAssets, cities as demoCities, people as demoPeople } from '../data'
import type { Repository } from './repository'

/**
 * The first administrator gets a library so the pages are not empty on a fresh
 * install: the same 484 assets the demo library defines, as real rows with a
 * `demo` source. Their thumbnails are painted from the seed on the page (no
 * image files are stored), while everything the user uploads later is a real
 * file on disk. Uploads and demo rows are queried by the same SQL, so every
 * list, filter and count treats them identically.
 *
 * Everything is written in ONE transaction with a handful of set-based
 * statements. The first version inserted the 484 rows one by one (each with a
 * read-back and a patch), which took 3-6 s — close to the ~8-10 s after which
 * the runtime drops a request that has not answered yet. Seeding is not
 * allowed to be the slowest step of "create administrator".
 */
export async function seedDemoLibrary(repo: Repository, ownerId: string): Promise<{ assets: number; albums: number }> {
  const cityByKey = new Map(demoCities.map((city: any) => [city.key, city]))
  const personName = new Map(demoPeople.map((person: any) => [person.id, person.name]))

  for (const person of demoPeople as any[]) {
    const created = await repo.ensurePerson(ownerId, person.name)
    // Keep the demo ids stable so the seeded rows can reference them.
    person.dbId = created.id
  }

  const rows = (demoAssets as any[]).map((asset) => {
    const city = cityByKey.get(asset.city)
    const isVideo = Boolean(asset.isVideo)
    return {
      fileName: `IMG_${asset.id.replace(/^a/, '')}.${isVideo ? 'mp4' : 'jpg'}`,
      kind: isVideo ? 'video' : 'photo',
      mimeType: isVideo ? 'video/mp4' : 'image/jpeg',
      byteSize: Math.round((asset.w * asset.h) / 9000),
      width: Math.round(asset.w),
      height: Math.round(asset.h),
      takenAt: new Date(asset.takenAt),
      make: asset.camera?.make ?? null,
      model: asset.camera?.model ?? null,
      lens: asset.camera?.lens ?? null,
      iso: asset.iso ?? null,
      fNumber: asset.fNumber ?? null,
      exposure: asset.exposure ?? null,
      focal: asset.focal ?? null,
      latitude: city?.lat ?? null,
      longitude: city?.lng ?? null,
      city: city?.name ?? null,
      durationMs: isVideo ? 18000 : null,
      description: asset.description ?? null,
      demoSeed: asset.seed,
      demoScene: asset.scene,
      demoAr: asset.ar,
      favorite: Boolean(asset.favorites),
      archived: Boolean(asset.archived),
      albumIds: (asset.albumIds ?? []) as string[],
      tags: (asset.tags ?? []) as string[],
      people: ((asset.people ?? []) as string[]).map((id) => personName.get(id)).filter(Boolean) as string[],
    }
  })
  const personDbId = new Map((demoPeople as any[]).map((person: any) => [person.name, person.dbId]))

  const column = <T>(pick: (row: typeof rows[number]) => T) => rows.map(pick)

  return repo.db.transaction(async (tx) => {
    const inserted = await tx.query<{ id: string; file_name: string }>(
      `insert into asset (
         owner_id, kind, source, file_name, mime_type, byte_size, width, height, taken_at,
         make, model, lens, iso, f_number, exposure, focal, latitude, longitude, city,
         duration_ms, description, demo_seed, demo_scene, demo_ar, is_favorite, archived_at
       )
       select $1, k, 'demo', f, m, b, w, h, t, mk, md, ln, i, fn, ex, fo, la, lo, c, d, de, ds, sc, ar,
              fv, case when ac then now() else null end
         from unnest(
           $2::text[], $3::text[], $4::text[], $5::bigint[], $6::int[], $7::int[], $8::timestamptz[],
           $9::text[], $10::text[], $11::text[], $12::int[], $13::numeric[], $14::text[], $15::numeric[],
           $16::float8[], $17::float8[], $18::text[], $19::int[], $20::text[], $21::int[], $22::text[],
           $23::numeric[], $24::boolean[], $25::boolean[]
         ) as u(k, f, m, b, w, h, t, mk, md, ln, i, fn, ex, fo, la, lo, c, d, de, ds, sc, ar, fv, ac)
       returning id, file_name`,
      [
        ownerId,
        column((row) => row.kind),
        column((row) => row.fileName),
        column((row) => row.mimeType),
        column((row) => row.byteSize),
        column((row) => row.width),
        column((row) => row.height),
        column((row) => row.takenAt),
        column((row) => row.make),
        column((row) => row.model),
        column((row) => row.lens),
        column((row) => row.iso),
        column((row) => row.fNumber),
        column((row) => row.exposure),
        column((row) => row.focal),
        column((row) => row.latitude),
        column((row) => row.longitude),
        column((row) => row.city),
        column((row) => row.durationMs),
        column((row) => row.description),
        column((row) => row.demoSeed),
        column((row) => row.demoScene),
        column((row) => row.demoAr),
        column((row) => row.favorite),
        column((row) => row.archived),
      ],
    )

    const idByFileName = new Map(inserted.rows.map((row) => [row.file_name, row.id]))
    const assetIds = rows.map((row) => idByFileName.get(row.fileName))
    if (assetIds.some((id) => !id)) throw new Error('demo library could not be mapped after insert')

    const tagNames = [...new Set(rows.flatMap((row) => row.tags))]
    if (tagNames.length) {
      const tagRows = await tx.query<{ id: string; name: string }>(
        `insert into tag (name)
         select distinct unnest($1::text[])
         on conflict (name) do update set name = excluded.name
         returning id, name`,
        [tagNames],
      )
      const tagId = new Map(tagRows.rows.map((row) => [row.name, row.id]))
      const pairs = rows.flatMap((row, index) =>
        row.tags.map((name) => [assetIds[index], tagId.get(name)] as const).filter(([, id]) => id))
      if (pairs.length) {
        await tx.query(
          `insert into asset_tag (asset_id, tag_id)
           select a, b from unnest($1::uuid[], $2::uuid[]) as u(a, b)
           on conflict do nothing`,
          [pairs.map(([a]) => a), pairs.map(([, b]) => b)],
        )
      }
    }

    const personPairs = rows.flatMap((row, index) =>
      row.people.map((name) => [assetIds[index], personDbId.get(name)] as const).filter(([, id]) => id))
    if (personPairs.length) {
      await tx.query(
        `insert into asset_person (asset_id, person_id)
         select a, b from unnest($1::uuid[], $2::uuid[]) as u(a, b)
         on conflict do nothing`,
        [personPairs.map(([a]) => a), personPairs.map(([, b]) => b)],
      )
    }

    let albumCount = 0
    for (const album of demoAlbums as any[]) {
      const created = await tx.query<{ id: string }>(
        'insert into album (owner_id, name, description) values ($1, $2, $3) returning id',
        [ownerId, album.name, album.description ?? ''],
      )
      const albumId = created.rows[0].id
      const ids = rows
        .map((row, index) => ((row.albumIds ?? []).includes(album.id) ? assetIds[index] : null))
        .filter((id): id is string => Boolean(id))
      if (ids.length) {
        await tx.query(
          `insert into album_asset (album_id, asset_id)
           select $1::uuid, unnest($2::uuid[])
           on conflict do nothing`,
          [albumId, ids],
        )
      }
      albumCount += 1
    }

    return { assets: inserted.rows.length, albums: albumCount }
  })
}
