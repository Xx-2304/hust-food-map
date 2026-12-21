import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPreorderApi } from './preorders.mjs'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const api = createPreorderApi({ dbPath: process.env.HUST_PREORDER_DB ? resolve(process.env.HUST_PREORDER_DB) : undefined })
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
}

const server = createServer((request, response) => api.middleware(request, response, async () => {
  let pathname
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  } catch {
    response.writeHead(400).end()
    return
  }
  const path = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
  if (!(path + sep).startsWith(root) || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(path)
    response.writeHead(200, {
      'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    response.end(request.method === 'HEAD' ? undefined : body)
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' || error.code === 'EISDIR' ? 404 : 500).end()
  }
}))

const port = Number(process.env.HUST_PORT ?? 4173)
server.listen(port, process.env.HUST_HOST ?? '0.0.0.0', () => console.log(`HUST Food Map listening on port ${port}`))
server.once('close', api.close)
