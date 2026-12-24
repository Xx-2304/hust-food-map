import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPreorderApi } from './preorders.mjs'

const rootUrl = new URL('../dist/', import.meta.url)
const root = fileURLToPath(rootUrl)
const distDataDir = new URL('../dist/data/', import.meta.url)
const publicDataDir = new URL('../public/data/', import.meta.url)
const dataDir = existsSync(fileURLToPath(new URL('discovery.json', distDataDir)))
  ? distDataDir
  : publicDataDir

const api = createPreorderApi({
  dbPath: process.env.HUST_PREORDER_DB ? resolve(process.env.HUST_PREORDER_DB) : undefined,
  dataDir,
})

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
}

function handleRequest(request, response) {
  return api.middleware(request, response, async () => {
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
      const isImmutableAsset = pathname.startsWith('/assets/')
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream',
        'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' || error.code === 'EISDIR' ? 404 : 500).end()
    }
  })
}

const tlsCert = process.env.HUST_TLS_CERT
const tlsKey = process.env.HUST_TLS_KEY
const useHttps = Boolean(tlsCert && tlsKey)
const server = useHttps
  ? createHttpsServer({ cert: readFileSync(resolve(tlsCert)), key: readFileSync(resolve(tlsKey)) }, handleRequest)
  : createHttpServer(handleRequest)

const port = Number(process.env.HUST_PORT ?? process.env.PORT ?? 4173)
const host = process.env.HUST_HOST ?? '0.0.0.0'
server.listen(port, host, () => {
  const protocol = useHttps ? 'https' : 'http'
  console.log(`HUST Food Map listening on ${protocol}://${host}:${port}`)
})
server.once('close', api.close)
