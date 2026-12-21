import { describe, expect, it } from 'vitest'
import discoveryJson from '../../tests/fixtures/demo-discovery.json'
import waitJson from '../../tests/fixtures/demo-wait.json'
import {
  predictDemoTiming,
  predictLiveTiming,
  predictTrend10m,
} from './predict'
import type { DiscoveryDataset, StoreSnapshot, WaitTable } from './types'

const data = discoveryJson as unknown as DiscoveryDataset
const waitTable = waitJson as unknown as WaitTable

function findSnapshot(run: string, store: string, asOfSec: number): StoreSnapshot {
  const snap = data.snapshots.find(
    (s) => s.run === run && s.store === store && s.as_of_s === asOfSec,
  )
  if (!snap) {
    throw new Error(`Missing snapshot ${run}/${store}/${asOfSec}`)
  }
  return snap
}

function makeSyntheticWaitTable(
  itemReadySlots: number[],
  itemCompletedSlots: number[],
  storeLoadSlots: number[],
): WaitTable {
  const makeWeek = (row: number[]) => Array.from({ length: 7 }, () => [...row])
  return {
    version: 'synthetic-test',
    source: 'synthetic',
    model: 'synthetic',
    final_handoff_s: 10,
    slot_start: 28,
    slot_count: 44,
    slot_minutes: 15,
    metrics: waitTable.metrics,
    ready_s: { A1: makeWeek(itemReadySlots) },
    completed_s: { A1: makeWeek(itemCompletedSlots) },
    store_load_s: { A: makeWeek(storeLoadSlots) },
  }
}

describe('predictDemoTiming', () => {
  it('computes dual walk-in and pre-order timings for quiet D3 -> A1', () => {
    const snap = findSnapshot('quiet', 'A', 0)
    const runStart = data.runs.find((r) => r.run === 'quiet')!.start_utc
    const timing = predictDemoTiming(snap, 68, 180, runStart)

    expect(timing.source).toBe('demo_snapshot')
    expect(timing.walkIn.waitAtStoreSec).toBe(0)
    expect(timing.walkIn.serviceSec).toBe(180)
    expect(timing.walkIn.totalSec).toBe(248)
    expect(timing.preOrder.kitchenReadySec).toBe(170)
    expect(timing.preOrder.leaveInSec).toBe(102)
    expect(timing.preOrder.waitIfLeaveOnTimeSec).toBe(0)
    expect(timing.preOrder.totalSec).toBe(180)
    expect(timing.savedTotalSec).toBe(68)
    expect(timing.savedWaitSec).toBe(0)
    expect(timing.preOrder.leaveAtUtcSec).toBe(runStart + 102)
    expect(timing.preOrder.readyAtUtcSec).toBe(runStart + 180)
    expect(timing.walkIn.readyAtUtcSec).toBe(runStart + 248)
  })

  it('computes dual timings for rush D3 -> A1 (queue=900)', () => {
    const snap = findSnapshot('rush', 'A', 0)
    const runStart = data.runs.find((r) => r.run === 'rush')!.start_utc
    const timing = predictDemoTiming(snap, 68, 180, runStart)

    expect(timing.walkIn.waitAtStoreSec).toBe(832)
    expect(timing.walkIn.totalSec).toBe(1080)
    expect(timing.preOrder.kitchenReadySec).toBe(1070)
    expect(timing.preOrder.leaveInSec).toBe(1002)
    expect(timing.preOrder.waitIfLeaveOnTimeSec).toBe(0)
    expect(timing.preOrder.totalSec).toBe(1080)
    expect(timing.savedTotalSec).toBe(0)
    expect(timing.savedWaitSec).toBe(832)
  })

  it('scales service time by snapshot.service_factor in lunch scenario', () => {
    const snap = findSnapshot('lunch', 'A', 600)
    const runStart = data.runs.find((r) => r.run === 'lunch')!.start_utc
    const timing = predictDemoTiming(snap, 68, 180, runStart + 600)
    const expectedService = Math.round(180 * snap.service_factor)

    expect(timing.walkIn.serviceSec).toBe(expectedService)
    expect(timing.walkIn.waitAtStoreSec).toBe(Math.max(0, snap.estimated_queue_s - 68))
    expect(timing.walkIn.totalSec).toBe(
      68 + Math.max(0, snap.estimated_queue_s - 68) + expectedService,
    )
    expect(timing.preOrder.kitchenReadySec).toBe(
      snap.estimated_queue_s + Math.max(1, expectedService - 10),
    )
  })
})

describe('predictLiveTiming', () => {
  it('crosses 15-minute slot boundary smoothly on walk-in without double-counting queue', () => {
    // slot 43 (offset 15, 10:45-11:00, center 10:52.5): ready=200, completed=210
    // slot 44 (offset 16, 11:00-11:15, center 11:07.5): ready=300, completed=310
    const ready = Array(44).fill(200)
    const completed = Array(44).fill(210)
    const load = Array(44).fill(210)
    for (let i = 16; i < 44; i++) {
      ready[i] = 300
      completed[i] = 310
      load[i] = 310
    }
    const synth = makeSyntheticWaitTable(ready, completed, load)

    // 10:57 VN = 03:57 UTC -> pos = 15.3 (30% toward slot 16)
    // walkSec = 240 (4 min) -> arrival 11:01 VN -> pos = 15.5667 (56.67% toward slot 16)
    const now = new Date('2026-12-21T03:57:00Z')
    const timing = predictLiveTiming(synth, now, 240, 'A1', 180)
    expect(timing).not.toBeNull()

    const expectedReady = Math.round(200 + 0.3 * 100) // 230
    const expectedCompleted = Math.round(210 + (8.5 / 15) * 100) // 267
    expect(timing!.source).toBe('live_ml')
    expect(timing!.preOrder.kitchenReadySec).toBe(expectedReady)
    expect(timing!.preOrder.totalSec).toBe(Math.max(expectedReady, 240) + 10)
    expect(timing!.preOrder.waitIfLeaveOnTimeSec).toBe(0)
    expect(timing!.walkIn.atCounterSec).toBe(expectedCompleted)
    expect(timing!.walkIn.totalSec).toBe(240 + expectedCompleted)
    expect(timing!.walkIn.waitAtStoreSec).toBe(expectedCompleted - 180)
  })

  it('predicts valid dual timing from real wait.json during operating hours', () => {
    // 11:30 VN Monday (2026-12-21T04:30:00Z)
    const now = new Date('2026-12-21T04:30:00Z')
    const timing = predictLiveTiming(waitTable, now, 68, 'A1', 180)
    expect(timing).not.toBeNull()
    expect(timing!.source).toBe('live_ml')
    expect(timing!.walkIn.totalSec).toBe(68 + timing!.walkIn.atCounterSec)
    expect(timing!.preOrder.totalSec).toBe(
      Math.max(timing!.preOrder.kitchenReadySec, 68) + waitTable.final_handoff_s,
    )
    expect(timing!.savedTotalSec).toBe(timing!.walkIn.totalSec - timing!.preOrder.totalSec)
  })

  it('returns null outside 07:00-18:00 VN or when arrival crosses 18:00', () => {
    // 22:00 VN
    expect(predictLiveTiming(waitTable, new Date('2026-12-21T15:00:00Z'), 68, 'A1', 180)).toBeNull()
    // 06:59 VN
    expect(predictLiveTiming(waitTable, new Date('2026-12-20T23:59:00Z'), 68, 'A1', 180)).toBeNull()
    // 17:58 VN + 5 min walk -> arrives 18:03 VN
    expect(predictLiveTiming(waitTable, new Date('2026-12-21T10:58:00Z'), 300, 'A1', 180)).toBeNull()
  })
})

describe('predictTrend10m', () => {
  it('classifies rising, easing, and steady trends using ±30s threshold', () => {
    const loadRising = Array(44).fill(200)
    for (let i = 16; i < 44; i++) loadRising[i] = 320 // +120s jump across 11:00
    const rising = predictTrend10m(
      makeSyntheticWaitTable(loadRising, loadRising, loadRising),
      'A',
      new Date('2026-12-21T03:55:00Z'), // 10:55 VN -> 11:05 VN
    )
    expect(rising.direction).toBe('rising')
    expect(rising.deltaSec).toBeGreaterThanOrEqual(30)
    expect(rising.label).toContain('Đông hơn')

    const loadEasing = Array(44).fill(320)
    for (let i = 16; i < 44; i++) loadEasing[i] = 200 // -120s drop across 11:00
    const easing = predictTrend10m(
      makeSyntheticWaitTable(loadEasing, loadEasing, loadEasing),
      'A',
      new Date('2026-12-21T03:55:00Z'),
    )
    expect(easing.direction).toBe('easing')
    expect(easing.deltaSec).toBeLessThanOrEqual(-30)
    expect(easing.label).toContain('Vắng hơn')

    const loadSteady = Array(44).fill(240)
    loadSteady[16] = 255 // only +15s change
    const steady = predictTrend10m(
      makeSyntheticWaitTable(loadSteady, loadSteady, loadSteady),
      'A',
      new Date('2026-12-21T03:55:00Z'),
    )
    expect(steady.direction).toBe('steady')
    expect(Math.abs(steady.deltaSec)).toBeLessThan(30)
    expect(steady.label).toContain('Ổn định')
  })

  it('returns closed when now or now + 10m is outside 07:00-18:00 VN', () => {
    const outside = predictTrend10m(waitTable, 'A', new Date('2026-12-21T15:00:00Z'))
    expect(outside.direction).toBe('closed')
    expect(outside.deltaSec).toBe(0)

    // 17:50 VN -> 18:00 VN reaches close boundary
    const nearClose = predictTrend10m(waitTable, 'A', new Date('2026-12-21T10:50:00Z'))
    expect(nearClose.direction).toBe('closed')
  })
})
