import type { DualTiming, StoreSnapshot, Trend10m, WaitTable } from './types'

export const FINAL_HANDOFF_S = 10
const VN_OFFSET_MS = 7 * 3600 * 1000
const TREND_THRESHOLD_S = 30
const TREND_HORIZON_MIN = 10

export interface VietnamLocalTime {
  weekday: number
  minuteOfDay: number
}

export function toVietnamTime(date: Date): VietnamLocalTime {
  const vnDate = new Date(date.getTime() + VN_OFFSET_MS)
  // Convert JS getUTCDay() (0=Sun..6=Sat) to 0=Mon..6=Sun
  const weekday = (vnDate.getUTCDay() + 6) % 7
  const minuteOfDay =
    vnDate.getUTCHours() * 60 +
    vnDate.getUTCMinutes() +
    vnDate.getUTCSeconds() / 60 +
    vnDate.getUTCMilliseconds() / 60000
  return { weekday, minuteOfDay }
}

function getOperatingBoundsMin(waitTable: WaitTable): { openMin: number; closeMin: number } {
  const openMin = waitTable.slot_start * waitTable.slot_minutes
  const closeMin = (waitTable.slot_start + waitTable.slot_count) * waitTable.slot_minutes
  return { openMin, closeMin }
}

function interpolateTable(
  table: Record<string, number[][]>,
  key: string,
  weekday: number,
  minuteOfDay: number,
  waitTable: WaitTable,
): number | null {
  const byWeekday = table[key]
  if (!byWeekday) return null
  const row = byWeekday[weekday]
  if (!row || row.length === 0) return null

  const slotCount = Math.min(waitTable.slot_count, row.length)
  const rawPos = minuteOfDay / waitTable.slot_minutes - waitTable.slot_start - 0.5
  const pos = Math.max(0, Math.min(slotCount - 1, rawPos))
  const lo = Math.floor(pos)
  const hi = Math.min(slotCount - 1, lo + 1)
  const frac = pos - lo
  return row[lo] * (1 - frac) + row[hi] * frac
}

function formatDeltaDuration(absSec: number): string {
  const mins = Math.floor(absSec / 60)
  const secs = absSec % 60
  if (mins === 0) return `${secs} giây`
  if (secs === 0) return `${mins} phút`
  return `${mins} phút ${secs} giây`
}

export function getStoreLoadSec(waitTable: WaitTable, store: string, now: Date): number | null {
  const { openMin, closeMin } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)
  if (minuteOfDay < openMin || minuteOfDay >= closeMin) {
    return null
  }
  const value = interpolateTable(waitTable.store_load_s, store, weekday, minuteOfDay, waitTable)
  return value === null ? null : Math.max(0, Math.round(value))
}

export function predictLiveTiming(
  waitTable: WaitTable,
  now: Date,
  walkSec: number,
  item: string,
  baseServiceSec: number,
): DualTiming | null {
  const { openMin, closeMin } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)
  const safeWalkSec = Math.max(0, Math.round(walkSec))
  const arriveMinute = minuteOfDay + safeWalkSec / 60

  if (minuteOfDay < openMin || minuteOfDay >= closeMin || arriveMinute >= closeMin) {
    return null
  }

  const rawReady = interpolateTable(waitTable.ready_s, item, weekday, minuteOfDay, waitTable)
  const rawCompleted = interpolateTable(
    waitTable.completed_s,
    item,
    weekday,
    arriveMinute,
    waitTable,
  )
  if (rawReady === null || rawCompleted === null) {
    return null
  }

  const predReadySec = Math.max(0, Math.round(rawReady))
  const predCompletedSec = Math.max(0, Math.round(rawCompleted))
  const finalHandoffSec = waitTable.final_handoff_s
  const baseUtcSec = Math.floor(now.getTime() / 1000)

  // completed_s already includes queue + prep + handoff; never add queue twice.
  const walkInTotalSec = safeWalkSec + predCompletedSec
  const walkInWaitAtStoreSec = Math.max(0, predCompletedSec - baseServiceSec)

  const leaveInSec = Math.max(0, predReadySec - safeWalkSec)
  const preOrderTotalSec = Math.max(predReadySec, safeWalkSec) + finalHandoffSec

  return {
    source: 'live_ml',
    walkSec: safeWalkSec,
    finalHandoffSec,
    walkIn: {
      atCounterSec: predCompletedSec,
      waitAtStoreSec: walkInWaitAtStoreSec,
      serviceSec: baseServiceSec,
      totalSec: walkInTotalSec,
      readyAtUtcSec: baseUtcSec + walkInTotalSec,
    },
    preOrder: {
      kitchenReadySec: predReadySec,
      leaveInSec,
      waitIfLeaveNowSec: leaveInSec,
      waitIfLeaveOnTimeSec: 0,
      totalSec: preOrderTotalSec,
      leaveAtUtcSec: baseUtcSec + leaveInSec,
      readyAtUtcSec: baseUtcSec + preOrderTotalSec,
    },
    savedTotalSec: walkInTotalSec - preOrderTotalSec,
    savedWaitSec: walkInWaitAtStoreSec,
  }
}

export function predictDemoTiming(
  snapshot: StoreSnapshot,
  walkSec: number,
  baseServiceSec: number,
  asOfUtcSec: number,
  finalHandoffSec = FINAL_HANDOFF_S,
): DualTiming {
  const safeWalkSec = Math.max(0, Math.round(walkSec))
  const serviceSec = Math.round(baseServiceSec * snapshot.service_factor)
  const waitAtStoreSec = Math.max(0, snapshot.estimated_queue_s - safeWalkSec)
  const walkInTotalSec = safeWalkSec + waitAtStoreSec + serviceSec

  const kitchenReadySec = snapshot.estimated_queue_s + Math.max(1, serviceSec - finalHandoffSec)
  const leaveInSec = Math.max(0, kitchenReadySec - safeWalkSec)
  const preOrderTotalSec = Math.max(kitchenReadySec, safeWalkSec) + finalHandoffSec
  const baseUtcSec = Math.round(asOfUtcSec)

  return {
    source: 'demo_snapshot',
    walkSec: safeWalkSec,
    finalHandoffSec,
    walkIn: {
      atCounterSec: waitAtStoreSec + serviceSec,
      waitAtStoreSec,
      serviceSec,
      totalSec: walkInTotalSec,
      readyAtUtcSec: baseUtcSec + walkInTotalSec,
    },
    preOrder: {
      kitchenReadySec,
      leaveInSec,
      waitIfLeaveNowSec: leaveInSec,
      waitIfLeaveOnTimeSec: 0,
      totalSec: preOrderTotalSec,
      leaveAtUtcSec: baseUtcSec + leaveInSec,
      readyAtUtcSec: baseUtcSec + preOrderTotalSec,
    },
    savedTotalSec: walkInTotalSec - preOrderTotalSec,
    savedWaitSec: waitAtStoreSec,
  }
}

export function predictTrend10m(waitTable: WaitTable, store: string, now: Date): Trend10m {
  const { openMin, closeMin } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)
  const nextMinute = minuteOfDay + TREND_HORIZON_MIN

  if (minuteOfDay < openMin || minuteOfDay >= closeMin || nextMinute >= closeMin) {
    return {
      direction: 'closed',
      deltaSec: 0,
      label: 'Sắp đóng cửa / Ngoài giờ bán',
    }
  }

  const loadNow = interpolateTable(waitTable.store_load_s, store, weekday, minuteOfDay, waitTable)
  const loadNext = interpolateTable(waitTable.store_load_s, store, weekday, nextMinute, waitTable)

  if (loadNow === null || loadNext === null) {
    return {
      direction: 'closed',
      deltaSec: 0,
      label: 'Sắp đóng cửa / Ngoài giờ bán',
    }
  }

  const deltaSec = Math.round(loadNext - loadNow)
  if (deltaSec >= TREND_THRESHOLD_S) {
    return {
      direction: 'rising',
      deltaSec,
      label: `10 phút tới: Đông hơn (+${formatDeltaDuration(deltaSec)})`,
    }
  }
  if (deltaSec <= -TREND_THRESHOLD_S) {
    return {
      direction: 'easing',
      deltaSec,
      label: `10 phút tới: Vắng hơn (−${formatDeltaDuration(Math.abs(deltaSec))})`,
    }
  }
  return {
    direction: 'steady',
    deltaSec,
    label: '10 phút tới: Ổn định',
  }
}
