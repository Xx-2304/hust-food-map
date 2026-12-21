import { describe, expect, it } from 'vitest'
import discoveryJson from '../../tests/fixtures/demo-discovery.json'
import waitJson from '../../tests/fixtures/demo-wait.json'
import { rank } from './rank'
import type { DiscoveryDataset, Filter, OrderMode, WaitTable } from './types'

const data = discoveryJson as unknown as DiscoveryDataset
const waitTable = waitJson as unknown as WaitTable

const BASE_FILTER: Filter = {
  mode: 'demo',
  run: 'quiet',
  asOfSec: 0,
  now: new Date('2026-12-21T04:30:00Z'), // 11:30 VN Monday
  origin: 'D3',
  query: 'com ga',
  maxVnd: 35000,
  category: null,
  maxDistanceM: null,
  maxWaitSec: null,
  orderMode: 'walk_in',
  sortBy: 'fastest',
}

function ids(
  run: string,
  maxVnd: number | null,
  orderMode: OrderMode,
  overrides: Partial<Filter> = {},
): string[] {
  return rank(data, waitTable, {
    ...BASE_FILTER,
    run,
    maxVnd,
    orderMode,
    ...overrides,
  }).hits.map((h) => h.store.store)
}

describe('rank', () => {
  it('matches Vietnamese queries with or without diacritics identically', () => {
    const plain = ids('quiet', 35000, 'walk_in', { query: 'com ga' })
    const accented = ids('quiet', 35000, 'walk_in', { query: 'CƠM GÀ' })
    expect(plain).toEqual(['A', 'F', 'B'])
    expect(accented).toEqual(plain)
  })

  it('re-ranks stores during rush and recovers when queue clears at 11:45', () => {
    const rushResult = rank(data, waitTable, { ...BASE_FILTER, run: 'rush' })
    expect(rushResult.hits.map((h) => h.store.store)).toEqual(['F', 'B', 'A'])
    expect(rushResult.hits[0].comparisonReason).toContain('Cơm Sân Trường')
    expect(rushResult.hits[0].comparisonReason).toContain('xa hơn')

    expect(ids('rush', 35000, 'walk_in', { asOfSec: 900 })).toEqual(['A', 'F', 'B'])
  })

  it('enforces mandatory fee in budget filtering and explains exclusions', () => {
    const res30k = rank(data, waitTable, { ...BASE_FILTER, run: 'quiet', maxVnd: 30000 })
    expect(res30k.hits.map((h) => h.store.store)).toEqual(['F'])
    const overBudgetA = res30k.unavailable.find((u) => u.store === 'A')
    expect(overBudgetA?.reason).toBe('over_budget')
    expect(overBudgetA?.detail).toContain('phụ phí bắt buộc')

    const res28k = rank(data, waitTable, { ...BASE_FILTER, run: 'quiet', maxVnd: 28000 })
    expect(res28k.hits).toEqual([])
    expect(res28k.emptyReasons.some((r) => r.code === 'mandatory_fee')).toBe(true)
  })

  it('distinguishes sold_out item from closed store', () => {
    const resultSold = rank(data, waitTable, { ...BASE_FILTER, run: 'sold' })
    expect(resultSold.hits.map((h) => h.store.store)).toEqual(['F', 'B'])
    expect(resultSold.unavailable.find((u) => u.store === 'A')?.reason).toBe('sold_out')

    // With empty query in sold run, store A stays open for its other 3 items
    const soldAll = rank(data, waitTable, { ...BASE_FILTER, run: 'sold', query: '', maxVnd: null })
    expect(soldAll.hits).toHaveLength(10)
    expect(soldAll.hits.find((h) => h.store.store === 'A')?.item.item).not.toBe('A1')

    const resultClosed = rank(data, waitTable, { ...BASE_FILTER, run: 'closed' })
    expect(resultClosed.hits.map((h) => h.store.store)).toEqual(['F', 'B'])
    const closedA = resultClosed.unavailable.find((u) => u.store === 'A')
    expect(closedA?.reason).toBe('closed')
    expect(closedA?.trend10m.direction).toBe('closed')
    expect(closedA?.loadLevel).toBe('closed')
  })

  it('filters by maxDistanceM, maxWaitSec, sortBy, and handles disconnected graphs', () => {
    const tooFar = rank(data, waitTable, { ...BASE_FILTER, maxDistanceM: 250 })
    expect(tooFar.hits.map((h) => h.store.store)).toEqual(['A', 'B'])
    expect(tooFar.unavailable.find((u) => u.store === 'F')?.reason).toBe('too_far')

    const waitWalkIn = rank(data, waitTable, {
      ...BASE_FILTER,
      run: 'rush',
      maxWaitSec: 300,
      orderMode: 'walk_in',
    })
    expect(waitWalkIn.hits.map((h) => h.store.store)).toEqual(['F', 'B'])
    expect(waitWalkIn.unavailable.find((u) => u.store === 'A')?.reason).toBe('too_long')

    const waitPreOrder = rank(data, waitTable, {
      ...BASE_FILTER,
      run: 'rush',
      maxWaitSec: 0,
      orderMode: 'pre_order',
    })
    expect(waitPreOrder.hits.map((h) => h.store.store)).toHaveLength(3)

    expect(ids('quiet', 35000, 'walk_in', { sortBy: 'cheapest' })).toEqual(['F', 'B', 'A'])
    expect(ids('quiet', 35000, 'walk_in', { sortBy: 'nearest' })).toEqual(['A', 'B', 'F'])

    const disconnected: DiscoveryDataset = { ...data, paths: [] }
    const noRoute = rank(disconnected, waitTable, BASE_FILTER)
    expect(noRoute.hits).toEqual([])
    expect(noRoute.unavailable.find((u) => u.store === 'A')?.reason).toBe('no_route')
  })

  it('returns all 10 stores with dual timing and trend in live mode during open hours', () => {
    const liveAll = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: '',
      maxVnd: null,
    })
    expect(liveAll.hits).toHaveLength(10)
    for (const hit of liveAll.hits) {
      expect(hit.timing.source).toBe('live_ml')
      expect(hit.timing.walkIn.totalSec).toBeGreaterThan(0)
      expect(hit.timing.preOrder.totalSec).toBeGreaterThan(0)
      expect(['rising', 'easing', 'steady', 'closed']).toContain(hit.trend10m.direction)
      expect(['low', 'medium', 'high']).toContain(hit.loadLevel)
    }

    const liveClosed = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: '',
      maxVnd: null,
      now: new Date('2026-12-21T15:00:00Z'), // 22:00 VN
    })
    expect(liveClosed.hits).toEqual([])
    expect(liveClosed.unavailable).toHaveLength(10)
    expect(liveClosed.unavailable[0].reason).toBe('outside_hours')
    expect(liveClosed.emptyReasons.some((r) => r.code === 'outside_hours')).toBe(true)
  })

  it('does not leak mandatory_fee when a store has other affordable items eliminated later', () => {
    // Store A has A1 (28k+5k=33k) plus affordable A2 (23k) and A4 (25k); in rush with maxWaitSec=0,
    // A fails too_long, not over_budget, so emptyReasons must not blame A1's mandatory fee.
    const res = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'demo',
      run: 'rush',
      query: 'com',
      maxVnd: 30000,
      maxDistanceM: 100, // keeps only A (82m); excludes F (313m) and B (237m)
      maxWaitSec: 0,
      orderMode: 'walk_in',
    })
    expect(res.hits).toEqual([])
    expect(res.unavailable.find((u) => u.store === 'A')?.reason).toBe('too_long')
    expect(res.emptyReasons.some((r) => r.code === 'mandatory_fee')).toBe(false)
    expect(res.emptyReasons.some((r) => r.code === 'too_long')).toBe(true)
  })

  it('prioritizes outside_hours over budget/distance and explains arrival-past-close and missing demo snapshots', () => {
    // 22:00 VN with tight maxVnd: stores A and B must report outside_hours, not over_budget/mandatory_fee
    const closedWithBudget = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: 'com ga',
      maxVnd: 30000,
      maxDistanceM: 100,
      now: new Date('2026-12-21T15:00:00Z'), // 22:00 VN
    })
    expect(closedWithBudget.hits).toEqual([])
    expect(closedWithBudget.unavailable.every((u) => u.reason === 'outside_hours')).toBe(true)
    expect(closedWithBudget.emptyReasons.some((r) => r.code === 'mandatory_fee')).toBe(false)
    expect(closedWithBudget.emptyReasons.some((r) => r.code === 'over_budget')).toBe(false)

    // 17:56 VN: inside open hours, but walking to F (261s = 4m21s) arrives after 18:00
    const arrivingPastClose = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: 'com ga',
      maxVnd: 35000,
      now: new Date('2026-12-21T10:56:00Z'), // 17:56 VN
    })
    const pastCloseF = arrivingPastClose.unavailable.find((u) => u.store === 'F')
    expect(pastCloseF?.reason).toBe('outside_hours')
    expect(pastCloseF?.detail).toContain('sau 18:00')

    // Walking to A (68s) still arrives at 17:57:08, while F fails after 18:00; verify emptyReasons message when all fail arrival
    const onlyFarArrivingLate = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: 'com ga',
      maxVnd: 30000, // keeps only F (29k), which arrives past 18:00
      now: new Date('2026-12-21T10:56:00Z'), // 17:56 VN
    })
    expect(onlyFarArrivingLate.hits).toEqual([])
    expect(onlyFarArrivingLate.emptyReasons[0].code).toBe('outside_hours')
    expect(onlyFarArrivingLate.emptyReasons[0].message).toContain('sau 18:00')

    // Demo mode with unsupported asOfSec must report missing_snapshot, not outside_hours
    const missingSnap = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'demo',
      run: 'quiet',
      asOfSec: 9999,
    })
    expect(missingSnap.hits).toEqual([])
    expect(missingSnap.unavailable.every((u) => u.reason === 'missing_snapshot')).toBe(true)
    expect(missingSnap.emptyReasons[0].code).toBe('missing_snapshot')
  })

  it('classifies unavailable live stores by congestion wait above mean base service time', () => {
    // At 07:00 VN (2026-12-21T00:00:00Z), store B has store_load_s=226s and mean base service_s=202.5s
    // (only ~23.5s estimated wait), so even when filtered out (too_far), loadLevel must be 'low', not 'medium'.
    const offPeak = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: 'com ga',
      maxVnd: 35000,
      maxDistanceM: 100, // marks B (237m) and F (313m) unavailable via too_far
      now: new Date('2026-12-21T00:00:00Z'), // 07:00 VN Monday
    })
    const offPeakB = offPeak.unavailable.find((u) => u.store === 'B')
    expect(offPeakB?.reason).toBe('too_far')
    expect(offPeakB?.loadLevel).toBe('low')

    // At 11:30 VN (2026-12-21T04:30:00Z), store B has store_load_s=410s vs mean service_s=202.5s (~207.5s wait) -> 'medium'
    const lunch = rank(data, waitTable, {
      ...BASE_FILTER,
      mode: 'live',
      query: 'com ga',
      maxVnd: 35000,
      maxDistanceM: 100,
      now: new Date('2026-12-21T04:30:00Z'), // 11:30 VN Monday
    })
    const lunchB = lunch.unavailable.find((u) => u.store === 'B')
    expect(lunchB?.reason).toBe('too_far')
    expect(lunchB?.loadLevel).toBe('medium')
  })
})
