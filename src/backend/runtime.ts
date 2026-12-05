import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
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
    services: string
  }
  /** HMAC key for signing share slugs; generated once, kept across restarts. */
  encryptionSecret: string
}

/**
 * Everything the app writes lives under `ACDE_APP_DATA`, which Dopame also
 * makes the working directory. Media files and thumbnails are plain files on
 * disk (like upstream's upload folder), the metadata lives in PostgreSQL.
 */
export async function ensureRuntime(root = process.env.ACDE_APP_DATA || process.cwd()): Promise<AppRuntime> {
  const paths = {
    root,
    library: path.join(root, 'library'),
    thumbs: path.join(root, 'thumbs'),
    posters: path.join(root, 'posters'),
    logs: path.join(root, 'logs'),
    services: path.join(root, 'services'),
  }

  await Promise.all(
    Object.values(paths).map((directory) => mkdir(directory, { recursive: true })),
  )

  const secretPath = path.join(paths.services, 'encryption-secret')
  let encryptionSecret: string

  try {
    encryptionSecret = (await readFile(secretPath, 'utf8')).trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error

    const generated = randomBytes(32).toString('hex')
    try {
      await writeFile(secretPath, `${generated}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      encryptionSecret = generated
    } catch (writeError) {
      if ((writeError as NodeJS.ErrnoException)?.code !== 'EEXIST') throw writeError
      encryptionSecret = (await readFile(secretPath, 'utf8')).trim()
    }
  }

  if (!/^[a-f0-9]{64}$/.test(encryptionSecret)) {
    throw new Error('The persisted encryption secret is invalid; repair it before starting the app.')
  }

  await chmod(secretPath, 0o600).catch(() => {})

  return {
    applicationId: 'immich',
    upstream: { version: UPSTREAM_VERSION, commit: UPSTREAM_COMMIT, license: UPSTREAM_LICENSE },
    dataRoot: paths.root,
    paths,
    encryptionSecret,
  }
}
