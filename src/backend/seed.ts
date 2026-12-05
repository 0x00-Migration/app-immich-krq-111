import { albums as demoAlbums, assets as demoAssets, cities as demoCities, people as demoPeople } from '../data'
import type { Repository } from './repository'

/**
 * The first administrator gets a library so the pages are not empty on a fresh
 * install: the same 484 assets the demo library defines, as real rows with a
 * `demo` source. Their thumbnails are painted from the seed on the page (no
 * image files are stored), while everything the user uploads later is a real
 * file on disk. Uploads and demo rows are queried by the same SQL, so every
 * list, filter and count treats them identically.
 */
export async function seedDemoLibrary(repo: Repository, ownerId: string): Promise<{ assets: number; albums: number }> {
  const cityByName = new Map(demoCities.map((city: any) => [city.key, city]))
  const personName = new Map(demoPeople.map((person: any) => [person.id, person.name]))

  for (const person of demoPeople as any[]) {
    const created = await repo.ensurePerson(ownerId, person.name)
    // Keep the demo ids stable so the seeded rows can reference them.
    person.dbId = created.id
  }
  const personDbId = new Map((demoPeople as any[]).map((person: any) => [person.id, person.dbId]))

  let assets = 0
  for (const asset of demoAssets as any[]) {
    const city = cityByName.get(asset.city)
    const tags: string[] = asset.tags ?? []
    const people: string[] = (asset.people ?? []).map((id: string) => personName.get(id)).filter(Boolean) as string[]

    const created = await repo.createAsset(ownerId, {
      kind: asset.isVideo ? 'video' : 'photo',
      source: 'demo',
      fileName: `IMG_${asset.id.replace(/^a/, '')}.${asset.isVideo ? 'mp4' : 'jpg'}`,
      mimeType: asset.isVideo ? 'video/mp4' : 'image/jpeg',
      byteSize: Math.round((asset.w * asset.h) / 9000),
      width: Math.round(asset.w),
      height: Math.round(asset.h),
      takenAt: new Date(asset.takenAt),
      make: asset.camera?.make,
      model: asset.camera?.model,
      lens: asset.camera?.lens,
      iso: asset.iso ?? null,
      fNumber: asset.fNumber ?? null,
      exposure: asset.exposure ?? null,
      focal: asset.focal ?? null,
      latitude: city?.lat ?? null,
      longitude: city?.lng ?? null,
      city: city?.name ?? null,
      durationMs: asset.isVideo ? 18000 : null,
      description: asset.description ?? null,
      demoSeed: asset.seed,
      demoScene: asset.scene,
      demoAr: asset.ar,
      tags,
      people,
    })
    asset.dbId = created.id
    if (asset.favorites || asset.archived) {
      await repo.patchAsset(ownerId, created.id, { isFavorite: asset.favorites, archived: asset.archived })
    }
    assets += 1
  }

  let albumCount = 0
  for (const album of demoAlbums as any[]) {
    const created = await repo.createAlbum(ownerId, album.name, album.description ?? '')
    const ids = demoAssets
      .filter((asset: any) => (asset.albumIds ?? []).includes(album.id))
      .map((asset: any) => asset.dbId)
      .filter(Boolean)
    if (ids.length) await repo.addToAlbum(ownerId, created.id, ids)
    albumCount += 1
  }

  return { assets, albums: albumCount }
}
