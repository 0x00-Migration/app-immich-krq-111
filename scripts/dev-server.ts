/**
 * Local harness: runs the same `fetch` handler the Dopame runtime calls, and
 * also serves the page's static files, so `http://127.0.0.1:3999` behaves like
 * the app window. Production never uses this file; the runtime serves the page
 * itself and mounts `export default { fetch }` on the app's unix socket.
 */
import { existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import app from '../src/server'

const port = Number(process.env.PORT ?? 3999)
const root = process.cwd()

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

async function staticFile(pathname: string): Promise<Response | null> {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '')
  const target = join(root, relative || 'index.html')
  if (!target.startsWith(root)) return null
  if (!existsSync(target)) return null
  return new Response(Bun.file(target), {
    headers: { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' },
  })
}

Bun.serve({
  port,
  idleTimeout: 60,
  async fetch(request: Request) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) {
      const file = await staticFile(url.pathname)
      if (file) return file
    }
    return app.fetch(request)
  },
})
console.log(`[immich] dev server on http://127.0.0.1:${port}`)
