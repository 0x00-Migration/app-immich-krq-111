import { mkdir } from 'node:fs/promises'
import path from 'node:path'

export const UPSTREAM_VERSION = '3.4.2'
export const UPSTREAM_COMMIT = 'b6b4b80df113656bfa4872cab31c7319e89438a9'
export const UPSTREAM_LICENSE = 'AGPL-3.0'

export interface AppRuntime {
  applicationId: 'immich'
  upstream: { version: string; commit: string; license: string }
  dataRoot: string
  paths: {
    root: string
    library: string
    thumbs: string
    posters: string
    logs: string
  }
}

/**
 * Everything the app writes lives under `ACDE_APP_DATA`, which Dopame also
 * makes the working directory. Media files and thumbnails are plain files on
 * disk (like upstream's upload folder), the metadata lives in PostgreSQL.
 *
 * There is deliberately no encryption key here. An earlier version generated one
 * "for signing share slugs", but the slugs are random 22-char ids and nothing
 * ever read the key — a key that is written and never used is a claim of
 * security, not security. Passwords are scrypt-hashed and session tokens are
 * stored as sha256 hashes, so no symmetric secret is needed.
 */
export async function ensureRuntime(root = process.env.ACDE_APP_DATA || process.cwd()): Promise<AppRuntime> {
  const paths = {
    root,
    library: path.join(root, 'library'),
    thumbs: path.join(root, 'thumbs'),
    posters: path.join(root, 'posters'),
    logs: path.join(root, 'logs'),
  }

  await Promise.all(
    Object.values(paths).map((directory) => mkdir(directory, { recursive: true })),
  )

  return {
    applicationId: 'immich',
    upstream: { version: UPSTREAM_VERSION, commit: UPSTREAM_COMMIT, license: UPSTREAM_LICENSE },
    dataRoot: paths.root,
    paths,
  }
}
