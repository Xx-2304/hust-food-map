import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createPreorderApi } from './preorders.mjs'

async function startApi(dbPath, clock) {
  const api = createPreorderApi({ dbPath, clock })
  const server = createServer((request, response) => api.middleware(request, response, () => response.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    url: `http://127.0.0.1:${server.address().port}/api/preorders`,
    close() {
      api.close()
      server.closeAllConnections()
      return new Promise((done) => server.close(done))
    },
  }
}

async function subscriber(url) {
  const controller = new AbortController()
  const response = await fetch(`${url}/events`, { signal: controller.signal })
  assert.equal(response.status, 200)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let input = ''
  return {
    close: () => controller.abort(),
    async next() {
      while (true) {
        const boundary = input.indexOf('\n\n')
        if (boundary >= 0) {
          const event = input.slice(0, boundary)
          input = input.slice(boundary + 2)
          if (event.startsWith('data: ')) return JSON.parse(event.slice(6))
        } else {
          const { value, done } = await reader.read()
          if (done) throw new Error('Queue event stream closed')
          input += value
        }
      }
    },
  }
}

test('accepts overnight orders, persists receipts, deduplicates retries and broadcasts to both sessions', { timeout: 5000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hust-preorders-test-'))
  const dbPath = join(directory, 'orders.sqlite3')
  const clock = () => Date.parse('2026-12-21T17:01:00Z') // 00:01 in Vietnam.
  const legacy = new DatabaseSync(dbPath)
  legacy.exec(`
    CREATE TABLE preorder (
      id TEXT PRIMARY KEY, store TEXT NOT NULL, item TEXT NOT NULL, quantity INTEGER NOT NULL,
      startsAtMs INTEGER NOT NULL, readyAtMs INTEGER NOT NULL, prepSec INTEGER NOT NULL
    );
  `)
  legacy.close()
  const app = await startApi(dbPath, clock)
  const first = await subscriber(app.url)
  const second = await subscriber(app.url)
  const order = { id: '0'.repeat(32), store: 'osm-way-708550660', item: 'osm-way-708550660-1', quantity: 2, note: 'Ít cay' }
  const post = (body, url = app.url) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  let receipt
  try {
    assert.deepEqual(await first.next(), [])
    assert.deepEqual(await second.next(), [])
    assert.equal((await post({ ...order, quantity: 0 })).status, 400)
    assert.equal((await post({ ...order, note: 'a'.repeat(201) })).status, 400)
    const estimateUrl = `${app.url}/estimate`
    const tenPortions = { store: order.store, items: [{ item: order.item, quantity: 10 }] }
    const idleEstimate = await (await post(tenPortions, estimateUrl)).json()
    const idleSingle = await (await post({ ...order, quantity: 1 }, estimateUrl)).json()
    assert.equal(idleEstimate.readyAtMs, idleSingle.readyAtMs) // 10 portions fit in 11 free lanes.
    const response = await post(order)
    assert.equal(response.status, 201)
    receipt = await response.json()
    const { readyAtMs } = receipt
    assert.equal(receipt.id, order.id)
    assert.equal(receipt.storeName, 'Kombo')
    assert.equal(receipt.note, order.note)
    assert.equal(receipt.orderedAtMs, clock())
    assert.ok(receipt.totalVnd > 0)
    const firstUpdate = await first.next()
    assert.deepEqual(await second.next(), firstUpdate)
    assert.equal(firstUpdate.length, 1)
    assert.equal(firstUpdate[0].readyAtMs, readyAtMs)
    assert.equal(firstUpdate[0].reservations.length, 2)
    const retry = await post(order)
    assert.equal(retry.status, 200)
    assert.deepEqual(await retry.json(), receipt)
    assert.equal((await post({ ...order, quantity: 3 })).status, 409)
    assert.equal((await post({ ...order, note: 'Không hành' })).status, 409)
    const multiple = { id: '1'.repeat(32), store: order.store, items: [
      { item: order.item, quantity: 7 },
      { item: 'osm-way-708550660-2', quantity: 3 },
    ] }
    assert.equal((await post({ ...multiple, items: [] })).status, 400)
    assert.equal((await post({ ...multiple, items: [multiple.items[0], multiple.items[0]] })).status, 400)
    assert.equal((await post({ ...multiple, items: [{ ...multiple.items[0], quantity: 100 }] })).status, 400)
    assert.equal((await post({ ...multiple, items: [...multiple.items, { item: 'unknown-dish', quantity: 1 }] })).status, 400)

    const singleEstimate = await post({ store: order.store, items: [{ item: order.item, quantity: 1 }] }, estimateUrl)
    const multipleEstimate = await post({ store: multiple.store, items: multiple.items }, estimateUrl)
    assert.equal(singleEstimate.status, 200)
    assert.equal(multipleEstimate.status, 200)
    const singleQuote = await singleEstimate.json()
    const multipleQuote = await multipleEstimate.json()
    assert.equal(multipleQuote.estimatedAtMs, clock())
    assert.equal(multipleQuote.readyAtMs - singleQuote.readyAtMs, 155 * 1000)

    const anotherOrder = await post(multiple)
    assert.equal(anotherOrder.status, 201)
    const multipleReceipt = await anotherOrder.json()
    assert.deepEqual(multipleReceipt.items, [
      { ...multiple.items[0], itemName: 'Cơm bình dân thịt kho', totalVnd: 273000 },
      { ...multiple.items[1], itemName: 'Cơm suất sườn nướng', totalVnd: 129000 },
    ])
    assert.equal(multipleReceipt.totalVnd, 402000)
    assert.equal(multipleReceipt.readyAtMs, multipleQuote.readyAtMs)
    const secondUpdate = await second.next()
    assert.equal(secondUpdate.length, 2)
    assert.deepEqual(await first.next(), secondUpdate)
    assert.equal(secondUpdate[1].prepSec, 1605)
    assert.equal(secondUpdate[1].readyAtMs, multipleReceipt.readyAtMs)
    assert.equal(secondUpdate[1].reservations.length, 10)
    for (const previous of firstUpdate[0].reservations) {
      const next = secondUpdate[1].reservations.find(({ lane }) => lane === previous.lane)
      if (next) assert.ok(next.startsAtMs >= previous.endsAtMs)
    }
    assert.ok(secondUpdate[1].readyAtMs > readyAtMs)
    const nextSingleEstimate = await post({ store: order.store, items: [{ item: order.item, quantity: 1 }] }, estimateUrl)
    assert.equal(nextSingleEstimate.status, 200)
    const nextSingleQuote = await nextSingleEstimate.json()
    assert.equal(nextSingleQuote.readyAtMs - singleQuote.readyAtMs, 155 * 1000)
    const multipleRetry = await post({ ...multiple, items: [...multiple.items].reverse() })
    assert.equal(multipleRetry.status, 200)
    assert.deepEqual(await multipleRetry.json(), multipleReceipt)
    assert.equal((await post({ ...multiple, items: [multiple.items[0]] })).status, 409)
  } finally {
    first.close()
    second.close()
    await app.close()
  }
  const restarted = await startApi(dbPath, clock)
  const afterRestart = await subscriber(restarted.url)
  try {
    assert.equal((await afterRestart.next()).length, 2)
    assert.deepEqual(await (await post(order, restarted.url)).json(), receipt)
  } finally {
    afterRestart.close()
    await restarted.close()
    await rm(directory, { recursive: true, force: true })
  }
})
