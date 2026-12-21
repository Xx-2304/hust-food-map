import { describe, expect, it } from 'vitest'
import discovery from '../../public/data/discovery.json'
import wait from '../../public/data/wait.json'
import { normalizeVi, rank } from './rank'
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
    expect(model.metrics).toMatchObject({ order_rows: expect.any(Number), min_orders_per_store_day: 1100, days: 365 })
    expect(wait.metrics.order_rows).toBeGreaterThanOrEqual(8_000_000)
    expect(model.slot_start * model.slot_minutes).toBe(7 * 60)
    expect((model.slot_start + model.slot_count) * model.slot_minutes).toBe(24 * 60)
    const names = catalog.menu.map((item) => item.name)
    for (const dish of ['Cơm rang', 'Cơm bình dân', 'Cơm suất', 'Bánh cuốn', 'Bún chả', 'Nem nướng']) {
      expect(names.some((name) => name.includes(dish))).toBe(true)
    }
    for (const store of catalog.stores) {
      expect(store.address).toBeTruthy()
      expect(route(catalog.paths, 'D3', store.node)?.meters).toBeGreaterThan(0)
      expect(catalog.menu.filter((item) => item.store === store.store)).toHaveLength(12)
      expect(store.food_group).toBeTruthy()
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

  it('ranks a dish match ahead of a venue-name match even when sorting by price', () => {
    const [dishStore, venueStore] = catalog.stores.filter((store) => store.food_group === 'rice').slice(0, 2)
    const dish = catalog.menu.find((item) => item.store === dishStore.store && item.name.includes('Bún'))!
    const cheaper = { ...dishes.get(venueStore.store)!, name: 'Cơm rang', category: 'Cơm', price_vnd: 5000 }
    const result = rank({
      ...catalog,
      stores: [{ ...dishStore, name: 'Quán Trưa' }, { ...venueStore, name: 'Quán có chữ Bún' }],
      menu: [dish, cheaper],
    }, model, {
      mode: 'live', run: '', asOfSec: 0, now: new Date('2026-12-21T12:30:00Z'),
      origin: 'D3', query: 'bun', maxVnd: null, category: null, maxDistanceM: null,
      maxWaitSec: null, orderMode: 'walk_in', sortBy: 'cheapest',
    })
    expect(result.hits.map((hit) => hit.store.store)).toEqual([dishStore.store, venueStore.store])
    expect(normalizeVi(result.hits[0].item.name)).toContain('bun')
  })

  it('accounts for confirmed orders in waiting counts and both timing options', () => {
    const dish = dishes.get('osm-way-708550660')!
    const now = new Date('2026-12-21T12:30:00Z')
    const load = {
      lanes: 6,
      orders: [{
        store: dish.store, startsAtMs: now.getTime() + 60000,
        readyAtMs: now.getTime() + 300000, prepSec: 240,
      }],
    }
    const before = estimateStoreActivity(model, dish.store, now)!
    const after = estimateStoreActivity(model, dish.store, now, load)!
    expect(after.waiting).toBe(before.waiting + 1)
    expect(after.waitSec).toBe(before.waitSec + 40)
    expect(after.activePreorders).toBe(1)
    const initial = predictLiveTiming(model, now, 60, dish.item, dish.service_s, dish.store)!
    const updated = predictLiveTiming(model, now, 60, dish.item, dish.service_s, dish.store, load)!
    expect(updated.walkIn.totalSec).toBeGreaterThan(initial.walkIn.totalSec)
    expect(updated.preOrder.totalSec).toBeGreaterThan(initial.preOrder.totalSec)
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
