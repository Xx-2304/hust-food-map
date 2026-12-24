import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { laneAvailability, schedulePortions } from '../shared/preorderSchedule.mjs'

const defaultDb = new URL('../data/preorders.sqlite3', import.meta.url)
const defaultDataDir = new URL('../public/data/', import.meta.url)
const apiPath = '/api/preorders'
const maxPortionsPerDish = 99
const orderRetentionMs = 24 * 60 * 60 * 1000
const rateLimitWindowMs = 60_000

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

export function createPreorderApi({
  dbPath = defaultDb,
  dataDir = defaultDataDir,
  clock = Date.now,
  rateLimitPerMin = 30,
} = {}) {
  const catalogFile = new URL('discovery.json', dataDir)
  const waitFile = new URL('wait.json', dataDir)
  let db
  let catalog
  let wait
  let boundaryTimer
  let heartbeat
  const listeners = new Set()
  const recentSubmissions = new Map()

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
            receipt TEXT,
            reservations TEXT
          );
          CREATE INDEX IF NOT EXISTS preorder_active ON preorder (readyAtMs);
        `)
        const columns = connection.prepare('PRAGMA table_info(preorder)').all()
        if (!columns.some((column) => column.name === 'receipt')) {
          connection.exec('ALTER TABLE preorder ADD COLUMN receipt TEXT')
        }
        if (!columns.some((column) => column.name === 'reservations')) {
          connection.exec('ALTER TABLE preorder ADD COLUMN reservations TEXT')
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
      'SELECT store, startsAtMs, readyAtMs, prepSec, reservations FROM preorder WHERE readyAtMs > ? ORDER BY readyAtMs',
    ).all(now).map(readReservations)
  }

  function readReservations(order) {
    return { ...order, reservations: order.reservations === null ? null : JSON.parse(order.reservations) }
  }

  function dropListener(response) {
    listeners.delete(response)
    if (!listeners.size) {
      clearTimeout(boundaryTimer)
      clearInterval(heartbeat)
      heartbeat = undefined
    }
  }

  function safeWrite(response, chunk) {
    try {
      if (response.destroyed || response.writableEnded) {
        dropListener(response)
        return
      }
      response.write(chunk)
    } catch {
      dropListener(response)
      try {
        response.end()
      } catch {
        // Ignore errors while tearing down a broken client socket.
      }
    }
  }

  function publish(subscriber) {
    clearTimeout(boundaryTimer)
    if (!listeners.size) return
    const now = clock()
    const orders = activeOrders(now)
    const frame = `data: ${JSON.stringify(orders)}\n\n`
    if (subscriber) safeWrite(subscriber, frame)
    else for (const response of [...listeners]) safeWrite(response, frame)
    let boundary = Infinity
    for (const order of orders) {
      boundary = Math.min(boundary, order.startsAtMs > now ? order.startsAtMs : order.readyAtMs)
      for (const reservation of order.reservations ?? []) {
        if (reservation.endsAtMs > now) boundary = Math.min(boundary, reservation.endsAtMs)
      }
    }
    if (Number.isFinite(boundary)) {
      boundaryTimer = setTimeout(publish, Math.max(5, boundary - now + 5))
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
    const cleanup = () => dropListener(response)
    response.on('close', cleanup)
    response.on('error', cleanup)
    heartbeat ??= setInterval(() => {
      for (const listener of [...listeners]) safeWrite(listener, ': keepalive\n\n')
    }, 15000).unref()
    publish(response)
  }

  function estimateOrder(connection, storeId, quantities) {
    catalog ??= JSON.parse(readFileSync(catalogFile, 'utf8'))
    wait ??= JSON.parse(readFileSync(waitFile, 'utf8'))
    const store = catalog.stores.find((entry) => entry.store === storeId)
    const dishes = catalog.menu.filter((entry) => entry.store === storeId && quantities.has(entry.item))
    if (!store || dishes.length !== quantities.size) {
      return [400, { error: 'invalid_order' }]
    }

    const now = clock()
    const { minute, weekday } = vietnamTime(now)
    const open = wait.slot_start * wait.slot_minutes
    const close = (wait.slot_start + wait.slot_count) * wait.slot_minutes
    if (minute < open || minute >= close) {
      return [409, { error: 'outside_hours' }]
    }

    const active = connection.prepare(
      'SELECT readyAtMs, prepSec, reservations FROM preorder WHERE store = ? AND readyAtMs > ?',
    ).all(storeId, now).map(readReservations)
    const availableAt = laneAvailability(active, store.lanes, now, Math.round(baseQueue(wait, storeId, minute, weekday)))
    const portionsSec = dishes.flatMap((dish) =>
      Array(quantities.get(dish.item)).fill(Math.max(1, dish.service_s - store.handoff_s)))
    const reservations = schedulePortions(availableAt, portionsSec)
    const startsAtMs = Math.min(...reservations.map((reservation) => reservation.startsAtMs))
    const readyAtMs = Math.max(...reservations.map((reservation) => reservation.endsAtMs)) + store.handoff_s * 1000
    const prepSec = portionsSec.reduce((total, seconds) => total + seconds, store.handoff_s)
    const items = dishes.map((dish) => {
      const quantity = quantities.get(dish.item)
      return { item: dish.item, itemName: dish.name, quantity, totalVnd: (dish.price_vnd + dish.required_vnd) * quantity }
    })
    return [200, {
      storeName: store.name, items, orderedAtMs: now, startsAtMs, readyAtMs, prepSec, reservations,
      totalVnd: items.reduce((total, line) => total + line.totalVnd, 0),
    }]
  }

  function handleOrder(body, estimateOnly) {
    if (!body || (!estimateOnly && (typeof body.id !== 'string' || !/^[a-f0-9]{32}$/.test(body.id))) ||
      typeof body.store !== 'string' ||
      (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 200))) {
      return [400, { error: 'invalid_order' }]
    }
    const requestedItems = body.items === undefined ? [{ item: body.item, quantity: body.quantity }] : body.items
    if (!Array.isArray(requestedItems) || !requestedItems.length || requestedItems.some((line) =>
      typeof line?.item !== 'string' || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > maxPortionsPerDish
    )) return [400, { error: 'invalid_order' }]

    const quantities = new Map(requestedItems.map(({ item, quantity }) => [item, quantity]))
    if (quantities.size !== requestedItems.length) return [400, { error: 'invalid_order' }]

    const connection = database()
    if (estimateOnly) {
      const [status, schedule] = estimateOrder(connection, body.store, quantities)
      if (status !== 200) return [status, schedule]
      return [200, { estimatedAtMs: schedule.orderedAtMs, readyAtMs: schedule.readyAtMs }]
    }

    return recordOrder(connection, body, quantities)
  }

  function recordOrder(connection, body, quantities) {
    const note = body.note?.trim() ?? ''
    connection.exec('BEGIN IMMEDIATE')
    try {
      const existing = connection.prepare('SELECT * FROM preorder WHERE id = ?').get(body.id)
      if (existing) {
        const receipt = existing.receipt ? JSON.parse(existing.receipt) : { readyAtMs: existing.readyAtMs, note: '' }
        const storedItems = receipt.items ?? [{ item: existing.item, quantity: existing.quantity }]
        connection.exec('COMMIT')
        if (existing.store !== body.store || receipt.note !== note || storedItems.length !== quantities.size ||
          storedItems.some((line) => quantities.get(line.item) !== line.quantity)) {
          return [409, { error: 'order_conflict' }]
        }
        return [200, receipt]
      }

      const [status, schedule] = estimateOrder(connection, body.store, quantities)
      if (status !== 200) {
        connection.exec('ROLLBACK')
        return [status, schedule]
      }

      const { storeName, items, orderedAtMs, startsAtMs, readyAtMs, prepSec, totalVnd, reservations } = schedule
      const receipt = {
        id: body.id, storeName, items, totalVnd, note, orderedAtMs, readyAtMs,
      }
      if (items.length === 1) {
        receipt.itemName = items[0].itemName
        receipt.quantity = items[0].quantity
      }
      connection.prepare('DELETE FROM preorder WHERE readyAtMs < ?').run(orderedAtMs - orderRetentionMs)
      connection.prepare(`
        INSERT INTO preorder (id, store, item, quantity, startsAtMs, readyAtMs, prepSec, receipt, reservations)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        body.id, body.store, items[0].item, items.reduce((total, line) => total + line.quantity, 0),
        startsAtMs, readyAtMs, prepSec, JSON.stringify(receipt), JSON.stringify(reservations),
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
    const estimateOnly = pathname === `${apiPath}/estimate`
    if (pathname !== apiPath && !estimateOnly && pathname !== `${apiPath}/events`) return next()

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
    if ((pathname !== apiPath && !estimateOnly) || request.method !== 'POST') {
      sendJson(response, 405, { error: 'method_not_allowed' })
      return
    }
    if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
      sendJson(response, 415, { error: 'invalid_content_type' })
      return
    }
    if (!estimateOnly && rateLimitPerMin > 0) {
      const clientKey = request.socket?.remoteAddress ?? 'unknown'
      const now = clock()
      const cutoff = now - rateLimitWindowMs
      const timestamps = (recentSubmissions.get(clientKey) ?? []).filter((ts) => ts > cutoff)
      if (timestamps.length >= rateLimitPerMin) {
        recentSubmissions.set(clientKey, timestamps)
        sendJson(response, 429, { error: 'rate_limited' })
        return
      }
      timestamps.push(now)
      recentSubmissions.set(clientKey, timestamps)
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
        const [status, result] = handleOrder(body, estimateOnly)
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
