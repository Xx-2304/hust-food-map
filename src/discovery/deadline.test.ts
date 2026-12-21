import { describe, expect, it } from 'vitest'
import type { DualTiming, Walk } from './types'
import { evaluateDeadline, roundTripSec } from './deadline'

const backA: Walk = { nodes: ['A', 'J_D3_TDN', 'D3'], meters: 82, walkSec: 68 }
const backB: Walk = { nodes: ['B', 'J_TDN_MID', 'J_D3_TDN', 'D3'], meters: 237, walkSec: 198 }

const timingA: DualTiming = {
  source: 'demo_snapshot',
  walkSec: 68,
  finalHandoffSec: 10,
  walkIn: {
    atCounterSec: 180,
    waitAtStoreSec: 0,
    serviceSec: 180,
    totalSec: 248,
    readyAtUtcSec: 1797827400 + 248,
  },
  preOrder: {
    kitchenReadySec: 170,
    leaveInSec: 102,
    waitIfLeaveNowSec: 102,
    waitIfLeaveOnTimeSec: 0,
    totalSec: 180,
    leaveAtUtcSec: 1797827400 + 102,
    readyAtUtcSec: 1797827400 + 180,
  },
  savedTotalSec: 68,
  savedWaitSec: 0,
}

const timingB: DualTiming = {
  source: 'demo_snapshot',
  walkSec: 198,
  finalHandoffSec: 10,
  walkIn: {
    atCounterSec: 240,
    waitAtStoreSec: 0,
    serviceSec: 240,
    totalSec: 438,
    readyAtUtcSec: 1797827400 + 438,
  },
  preOrder: {
    kitchenReadySec: 230,
    leaveInSec: 32,
    waitIfLeaveNowSec: 32,
    waitIfLeaveOnTimeSec: 0,
    totalSec: 240,
    leaveAtUtcSec: 1797827400 + 32,
    readyAtUtcSec: 1797827400 + 240,
  },
  savedTotalSec: 198,
  savedWaitSec: 0,
}

describe('roundTripSec', () => {
  it('computes exact round-trip seconds for quiet scenario stores A and B', () => {
    expect(roundTripSec(248, 600, backA, 120)).toBe(1036) // A quiet walk-in: 17.3 phút (kịp 20p)
    expect(roundTripSec(438, 600, backB, 120)).toBe(1356) // B quiet walk-in: 22.6 phút (trễ 20p)
    expect(roundTripSec(240, 600, backB, 120)).toBe(1158) // B quiet pre-order: 19.3 phút (kịp 20p!)
  })

  it('returns null when return path is disconnected', () => {
    expect(roundTripSec(438, 600, null, 120)).toBeNull()
  })
})

describe('evaluateDeadline', () => {
  it('marks store A on-time in both modes for a 20-minute break', () => {
    const res = evaluateDeadline(timingA, 1200, 600, backA, 120)
    expect(res.walkIn.roundTripSec).toBe(1036)
    expect(res.walkIn.slackSec).toBe(164)
    expect(res.walkIn.onTime).toBe(true)
    expect(res.walkIn.label).toContain('Kịp')

    expect(res.preOrder.roundTripSec).toBe(968)
    expect(res.preOrder.slackSec).toBe(232)
    expect(res.preOrder.onTime).toBe(true)
    expect(res.preOrder.label).toContain('Kịp')

    expect(res.preOrderSavesDeadline).toBe(false)
  })

  it('marks store B late for walk-in yet on-time for pre-order on a 20-minute break', () => {
    const res = evaluateDeadline(timingB, 1200, 600, backB, 120)
    expect(res.walkIn.roundTripSec).toBe(1356)
    expect(res.walkIn.slackSec).toBe(-156)
    expect(res.walkIn.onTime).toBe(false)
    expect(res.walkIn.label).toContain('Trễ')

    expect(res.preOrder.roundTripSec).toBe(1158)
    expect(res.preOrder.slackSec).toBe(42)
    expect(res.preOrder.onTime).toBe(true)
    expect(res.preOrder.label).toContain('Kịp')

    expect(res.preOrderSavesDeadline).toBe(true)
  })

  it('returns inconclusive deadline when return walk path is null', () => {
    const res = evaluateDeadline(timingB, 1200, 600, null, 120)
    expect(res.walkIn).toEqual({
      roundTripSec: null,
      slackSec: null,
      onTime: null,
      label: 'Chưa xác định được đường về lớp',
    })
    expect(res.preOrder).toEqual({
      roundTripSec: null,
      slackSec: null,
      onTime: null,
      label: 'Chưa xác định được đường về lớp',
    })
    expect(res.preOrderSavesDeadline).toBe(false)
  })
})
