import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const defaultDb = new URL('../data/preorders.sqlite3', import.meta.url)
const catalogFile = new URL('../public/data/discovery.json', import.meta.url)
const waitFile = new URL('../public/data/wait.json', import.meta.url)
const apiPath = '/api/preorders'

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(data))
}

function vietnamTime(now) {
  const local = new Date(now + 7 * 3_600_000)
  return { minute: local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60,
    weekday: (local.getUTCDay() + 6) % 7 }
}

function baseQueue(wait, store, minute, weekday) {
  const days = wait.state?.queue_s[store]
  const row = days?.[weekday]
  if (!row?.length) return 0
  const last = row.length - 1
  const position = minute / wait.slot_minutes - wait.slot_start - 0.5
  if (wait.slot_start === 0 && row.length * wait.slot_minutes === 24 * 60) {
    if (position < 0) {
      const previous = days[(weekday + 6) % 7]?.[last] ?? row[0]
      return row[0] + position * (row[0] - previous)
    }
    if (position > last) {
      const next = days[(weekday + 1) % 7]?.[0] ?? row[last]
      return row[last] + (position - last) * (next - row[last])
    }
  }
  const slot = Math.max(0, Math.min(last, position))
  const lower = Math.floor(slot)
  const next = Math.min(lower + 1, row.length - 1)
  return row[lower] + (row[next] - row[lower]) * (slot - lower)
}

export function createPreorderApi({ dbPath = defaultDb, clock = Date.now } = {}) {
  let db
  let catalog
  let wait
  let boundaryTimer
  let heartbeat
  const listeners = new Set()

  function database() {
    if (!db) {
      const connection = new DatabaseSync(dbPath)
      try {
        connection.exec(`
          PRAGMA busy_timeout = 5000;
          PRAGMA journal_mode = WAL;
          BEGIN IMMEDIATE;
          CREATE TABLE IF NOT EXISTS preorder (
            id TEXT PRIMARY KEY,
            store TEXT NOT NULL,
            item TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            startsAtMs INTEGER NOT NULL,
            readyAtMs INTEGER NOT NULL,
            prepSec INTEGER NOT NULL,
            receipt TEXT
          );
          CREATE INDEX IF NOT EXISTS preorder_active ON preorder (readyAtMs);
        `)
        const columns = connection.prepare('PRAGMA table_info(preorder)').all()
        if (!columns.some((column) => column.name === 'receipt')) {
          connection.exec('ALTER TABLE preorder ADD COLUMN receipt TEXT')
        }
        connection.exec('COMMIT')
        db = connection
      } catch (error) {
        connection.close()
        throw error
      }
    }
    return db
  }

  function activeOrders(now) {
    return database().prepare(
      'SELECT store, startsAtMs, readyAtMs, prepSec FROM preorder WHERE readyAtMs > ? ORDER BY readyAtMs',
    ).all(now)
  }

  function publish(subscriber) {
    clearTimeout(boundaryTimer)
    if (!listeners.size) return
    const now = clock()
    const orders = activeOrders(now)
    const frame = `data: ${JSON.stringify(orders)}\n\n`
    if (subscriber) subscriber.write(frame)
    else for (const response of listeners) response.write(frame)
    const boundary = orders.reduce((next, order) =>
      Math.min(next, order.startsAtMs > now ? order.startsAtMs : order.readyAtMs), Infinity)
    if (Number.isFinite(boundary)) {
      boundaryTimer = setTimeout(publish, boundary - now + 5)
      boundaryTimer.unref()
    }
  }

  function subscribe(response) {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    })
    response.flushHeaders()
    listeners.add(response)
    response.on('close', () => {
      listeners.delete(response)
      if (!listeners.size) {
        clearTimeout(boundaryTimer)
        clearInterval(heartbeat)
        heartbeat = undefined
      }
    })
    heartbeat ??= setInterval(() => {
      for (const listener of listeners) listener.write(': keepalive\n\n')
    }, 15000).unref()
    publish(response)
  }

  function record(body) {
    if (!body || typeof body.id !== 'string' || !/^[a-f0-9]{32}$/.test(body.id) ||
      typeof body.store !== 'string' || typeof body.item !== 'string' ||
      !Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 5 ||
      (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 200))) {
      return [400, { error: 'invalid_order' }]
    }
    const note = body.note?.trim() ?? ''
    const connection = database()
    connection.exec('BEGIN IMMEDIATE')
    try {
      const existing = connection.prepare('SELECT * FROM preorder WHERE id = ?').get(body.id)
      if (existing) {
        const receipt = existing.receipt ? JSON.parse(existing.receipt) : { readyAtMs: existing.readyAtMs, note: '' }
        connection.exec('COMMIT')
        if (existing.store !== body.store || existing.item !== body.item || existing.quantity !== body.quantity || receipt.note !== note) {
          return [409, { error: 'order_conflict' }]
        }
        return [200, receipt]
      }

      catalog ??= JSON.parse(readFileSync(catalogFile, 'utf8'))
      wait ??= JSON.parse(readFileSync(waitFile, 'utf8'))
      const store = catalog.stores.find((entry) => entry.store === body.store)
      const item = catalog.menu.find((entry) => entry.store === body.store && entry.item === body.item)
      if (!store || !item) {
        connection.exec('ROLLBACK')
        return [400, { error: 'invalid_order' }]
      }

      const now = clock()
      const { minute, weekday } = vietnamTime(now)
      const open = wait.slot_start * wait.slot_minutes
      const close = (wait.slot_start + wait.slot_count) * wait.slot_minutes
      if (minute < open || minute >= close) {
        connection.exec('ROLLBACK')
        return [409, { error: 'outside_hours' }]
      }

      const active = connection.prepare(
        'SELECT readyAtMs, prepSec FROM preorder WHERE store = ? AND readyAtMs > ?',
      ).all(body.store, now)
      const extraSec = active.reduce((sum, order) =>
        sum + Math.min(order.prepSec, (order.readyAtMs - now) / 1000), 0) / store.lanes
      const startsAtMs = now + Math.round((baseQueue(wait, body.store, minute, weekday) + extraSec) * 1000)
      const prepSec = (item.service_s - store.handoff_s) * body.quantity + store.handoff_s
      const readyAtMs = startsAtMs + prepSec * 1000
      const receipt = {
        id: body.id, storeName: store.name, itemName: item.name, quantity: body.quantity,
        totalVnd: (item.price_vnd + item.required_vnd) * body.quantity, note, orderedAtMs: now, readyAtMs,
      }
      connection.prepare(`
        INSERT INTO preorder (id, store, item, quantity, startsAtMs, readyAtMs, prepSec, receipt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        body.id, body.store, body.item, body.quantity, startsAtMs, readyAtMs, prepSec, JSON.stringify(receipt),
      )
      connection.exec('COMMIT')
      return [201, receipt]
    } catch (error) {
      connection.exec('ROLLBACK')
      throw error
    }
  }

  function middleware(request, response, next) {
    const pathname = request.url?.split('?')[0]
    if (pathname !== apiPath && pathname !== `${apiPath}/events`) return next()

    if (pathname === `${apiPath}/events` && request.method === 'GET') {
      try {
        database()
        subscribe(response)
      } catch (error) {
        console.error('Unable to subscribe to the preorder queue', error)
        if (response.headersSent) response.end()
        else sendJson(response, 500, { error: 'queue_unavailable' })
      }
      return
    }
    if (pathname !== apiPath || request.method !== 'POST') {
      sendJson(response, 405, { error: 'method_not_allowed' })
      return
    }
    if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
      sendJson(response, 415, { error: 'invalid_content_type' })
      return
    }

    let input = ''
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      if (response.writableEnded) return
      input += chunk
      if (input.length > 4096) sendJson(response, 413, { error: 'request_too_large' })
    })
    request.on('end', () => {
      if (response.writableEnded) return
      let body
      try {
        body = JSON.parse(input)
      } catch {
        sendJson(response, 400, { error: 'invalid_json' })
        return
      }
      try {
        const [status, result] = record(body)
        sendJson(response, status, result)
        if (status === 201) publish()
      } catch (error) {
        console.error('Unable to record the preorder', error)
        if (!response.headersSent) sendJson(response, 500, { error: 'queue_unavailable' })
      }
    })
  }

  function close() {
    clearTimeout(boundaryTimer)
    clearInterval(heartbeat)
    for (const listener of listeners) listener.end()
    listeners.clear()
    db?.close()
  }

  return { middleware, close }
}

export function preorderPlugin() {
  const install = (server) => {
    const api = createPreorderApi({ dbPath: process.env.HUST_PREORDER_DB ? resolve(process.env.HUST_PREORDER_DB) : undefined })
    server.middlewares.use(api.middleware)
    server.httpServer?.once('close', api.close)
  }
  return { name: 'hust-preorders', configureServer: install, configurePreviewServer: install }
}
