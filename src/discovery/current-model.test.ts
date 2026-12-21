import { describe, expect, it } from 'vitest'
import discovery from '../../public/data/discovery.json'
import wait from '../../public/data/wait.json'
import { route } from '../map/route'
import { estimateStoreActivity, getStoreLoadSec, predictLiveTiming } from './predict'
import type { DiscoveryDataset, WaitTable } from './types'

const catalog: DiscoveryDataset = discovery as DiscoveryDataset
const model: WaitTable = wait
const dishes = new Map(catalog.menu.map((item) => [item.store, item]))

describe('current campus forecast artifacts', () => {
  it('ships twenty addressed venues with routes, menus and learned state', () => {
    expect(catalog.stores).toHaveLength(20)
    expect(new Set(catalog.stores.map((store) => store.store)).size).toBe(20)
    expect(model.metrics).toMatchObject({ order_rows: expect.any(Number), min_orders_per_store_day: 500, days: 90 })
    expect(wait.metrics.order_rows).toBeGreaterThanOrEqual(900_000)
    expect(model.slot_start * model.slot_minutes).toBe(7 * 60)
    expect((model.slot_start + model.slot_count) * model.slot_minutes).toBe(24 * 60)
    for (const store of catalog.stores) {
      expect(store.address).toBeTruthy()
      expect(route(catalog.paths, 'D3', store.node)?.meters).toBeGreaterThan(0)
      expect(dishes.has(store.store)).toBe(true)
      expect(model.state?.queue_s[store.store]).toHaveLength(7)
      expect(model.state?.orders_15m[store.store]?.every((day) => day.length === model.slot_count)).toBe(true)
      expect(model.state?.waiting_orders?.[store.store]?.every((day) => day.length === model.slot_count)).toBe(true)
      expect(model.state?.noise_s[store.store]).toBeLessThanOrEqual(20)
    }
  })

  it('estimates a quiet queue at opening and a different queue during a peak', () => {
    const store = 'osm-way-824889327'
    const opening = estimateStoreActivity(model, store, new Date('2026-12-21T00:00:00Z'))
    const evening = estimateStoreActivity(model, store, new Date('2026-12-21T12:30:00Z'))
    expect(opening).toMatchObject({ waiting: 0 })
    expect(evening?.waiting).toBeGreaterThan(0)
    expect(evening?.arrivals).toBeGreaterThan(0)
    expect(evening?.waitSec).toBeGreaterThan(0)
    expect(estimateStoreActivity(model, store, new Date('2026-12-21T17:00:00Z'))).toBeNull()
  })

  it('estimates late evening waits consistently and rejects arrivals after midnight', () => {
    const item = dishes.get('osm-way-708550660')!
    const lateEvening = new Date('2026-12-21T16:45:00Z')
    const estimate = predictLiveTiming(model, lateEvening, 120, item.item, item.service_s, item.store)
    expect(estimate?.walkIn.waitAtStoreSec).toBeGreaterThanOrEqual(0)
    expect(predictLiveTiming(model, lateEvening, 120, item.item, item.service_s, item.store)).toEqual(estimate)
    expect(predictLiveTiming(model, new Date('2026-12-21T16:59:00Z'), 120, item.item, item.service_s, item.store)).toBeNull()
    expect(getStoreLoadSec(model, item.store, new Date('2026-12-21T17:00:00Z'))).toBeNull()
    expect(getStoreLoadSec(model, item.store, new Date('2026-12-22T00:00:00Z'))).not.toBeNull()
  })
})
