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
    const retry = await post(order)
    assert.equal(retry.status, 200)
    assert.deepEqual(await retry.json(), receipt)
    assert.equal((await post({ ...order, quantity: 3 })).status, 409)
    assert.equal((await post({ ...order, note: 'Không hành' })).status, 409)
    const anotherOrder = await post({ ...order, id: '1'.repeat(32) })
    assert.equal(anotherOrder.status, 201)
    const secondUpdate = await second.next()
    assert.equal(secondUpdate.length, 2)
    assert.ok(secondUpdate[1].readyAtMs > readyAtMs)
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
