import { describe, expect, it } from 'vitest'
import discovery from '../../public/data/discovery.json'
import wait from '../../public/data/wait.json'
import { normalizeVi, rank } from './rank'
import { route } from '../map/route'
import { estimateStoreActivity, getLearnedStoreState, getStoreLoadSec, predictLiveTiming, predictTrend10m } from './predict'
import type { DiscoveryDataset, WaitTable } from './types'

const catalog: DiscoveryDataset = discovery as DiscoveryDataset
const model: WaitTable = wait
const dishes = new Map(catalog.menu.map((item) => [item.store, item]))

describe('current campus forecast artifacts', () => {
  it('ships twenty addressed venues with routes, menus and learned state', () => {
    expect(catalog.stores).toHaveLength(20)
    expect(new Set(catalog.stores.map((store) => store.store)).size).toBe(20)
    expect(model.metrics).toMatchObject({ order_rows: expect.any(Number), min_orders_per_store_day: 1940, days: 365 })
    expect(wait.metrics.order_rows).toBeGreaterThanOrEqual(15_000_000)
    expect(model.slot_start).toBe(0)
    expect((model.slot_start + model.slot_count) * model.slot_minutes).toBe(24 * 60)
    const names = catalog.menu.map((item) => item.name)
    for (const dish of ['Cơm rang', 'Cơm bình dân', 'Cơm suất', 'Bánh cuốn', 'Bún chả', 'Nem nướng']) {
      expect(names.some((name) => name.includes(dish))).toBe(true)
    }
    for (const store of catalog.stores) {
      expect(store.address).toBeTruthy()
      expect([store.opens_local, store.closes_local]).toEqual(['00:00', '24:00'])
      expect(route(catalog.paths, 'D3', store.node)?.meters).toBeGreaterThan(0)
      expect(catalog.menu.filter((item) => item.store === store.store)).toHaveLength(12)
      expect(store.food_group).toBeTruthy()
      expect(model.state?.queue_s[store.store]).toHaveLength(7)
      expect(model.state?.orders_15m[store.store]?.every((day) => day.length === model.slot_count)).toBe(true)
      expect(model.state?.waiting_orders?.[store.store]?.every((day) => day.length === model.slot_count)).toBe(true)
      expect(model.state?.noise_s[store.store]).toBeLessThanOrEqual(20)
    }
  })

  it('estimates lower demand overnight than during the dinner peak', () => {
    const store = 'osm-way-824889327'
    const overnight = estimateStoreActivity(model, store, new Date('2026-12-21T20:00:00Z'))!
    const evening = estimateStoreActivity(model, store, new Date('2026-12-21T12:30:00Z'))
    expect(overnight.arrivals).toBeGreaterThan(0)
    expect(evening?.waiting).toBeGreaterThan(0)
    expect(evening?.arrivals).toBeGreaterThan(overnight.arrivals)
    expect(evening?.waitSec).toBeGreaterThan(overnight.waitSec)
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

  it('separates an active order’s pickup time from the extra wait for a new order', () => {
    const dish = dishes.get('osm-way-708550660')!
    const now = new Date('2026-12-21T12:30:00Z')
    const load = {
      lanes: 6,
      orders: [{
        store: dish.store, startsAtMs: now.getTime() + 60000,
        readyAtMs: now.getTime() + 1200000, prepSec: 1140,
      }],
    }
    const before = estimateStoreActivity(model, dish.store, now)!
    const after = estimateStoreActivity(model, dish.store, now, load)!
    expect(after.waiting).toBe(before.waiting + 1)
    expect(after.waitSec).toBe(before.waitSec + 190)
    expect(after.activePreorders).toBe(1)
    expect(after.preorderDelaySec).toBe(190)
    expect(after.latestPreorder).toEqual({ readyAtMs: now.getTime() + 1200000, remainingSec: 1200 })
    const afterPickup = new Date(now.getTime() + 1200000)
    expect(estimateStoreActivity(model, dish.store, afterPickup, load)).toEqual(
      estimateStoreActivity(model, dish.store, afterPickup),
    )
    const initial = predictLiveTiming(model, now, 60, dish.item, dish.service_s, dish.store)!
    const updated = predictLiveTiming(model, now, 60, dish.item, dish.service_s, dish.store, load)!
    expect(updated.walkIn.totalSec).toBeGreaterThan(initial.walkIn.totalSec)
    expect(updated.preOrder.totalSec).toBeGreaterThan(initial.preOrder.totalSec)
  })

  it('uses the first free station and removes extra wait as stations finish', () => {
    const store = 'osm-way-708550660'
    const now = new Date('2026-12-21T20:00:00Z')
    const startsAtMs = now.getTime()
    const firstFinishes = startsAtMs + 90_000
    const orders = [{
      store, startsAtMs, readyAtMs: startsAtMs + 130_000, prepSec: 220,
      reservations: [
        { lane: 0, startsAtMs, endsAtMs: firstFinishes },
        { lane: 1, startsAtMs, endsAtMs: startsAtMs + 120_000 },
      ],
    }]
    const base = getStoreLoadSec(model, store, now)!
    expect(getStoreLoadSec(model, store, now, { orders, lanes: 3 })).toBe(base)
    expect(getStoreLoadSec(model, store, now, { orders, lanes: 2 })).toBe(Math.max(base, 90))
    const firstRelease = new Date(firstFinishes)
    expect(getStoreLoadSec(model, store, firstRelease, { orders, lanes: 2 })).toBe(
      getStoreLoadSec(model, store, firstRelease),
    )
  })

  it('keeps timing and trends available when an arrival crosses midnight', () => {
    const item = dishes.get('osm-way-708550660')!
    const lateEvening = new Date('2026-12-21T16:45:00Z')
    const estimate = predictLiveTiming(model, lateEvening, 120, item.item, item.service_s, item.store)
    expect(estimate?.walkIn.waitAtStoreSec).toBeGreaterThanOrEqual(0)
    expect(predictLiveTiming(model, lateEvening, 120, item.item, item.service_s, item.store)).toEqual(estimate)
    const beforeMidnight = new Date('2026-12-21T16:59:00Z')
    const midnight = new Date('2026-12-21T17:00:00Z')
    expect(predictLiveTiming(model, beforeMidnight, 120, item.item, item.service_s, item.store)).not.toBeNull()
    expect(predictTrend10m(model, item.store, beforeMidnight).direction).not.toBe('closed')
    expect(getStoreLoadSec(model, item.store, midnight)).not.toBeNull()

    const days = model.state!.orders_15m[item.store]
    expect(getLearnedStoreState(model, item.store, midnight)?.orders).toBeCloseTo(
      (days[0][model.slot_count - 1] + days[1][0]) / 2,
    )
  })
})
