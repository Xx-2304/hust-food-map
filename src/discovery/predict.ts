import { vietnamese, type Translate } from '../translations'
import { formatDuration } from './formatValues'
import { laneAvailability } from '../../shared/preorderSchedule.mjs'
import type { DualTiming, PreorderLoad, StoreActivity, StoreSnapshot, Trend10m, WaitTable } from './types'

export const FINAL_HANDOFF_S = 10
const VN_OFFSET_MS = 7 * 3600 * 1000
const MINUTES_PER_DAY = 24 * 60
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

export function getOperatingBoundsMin(waitTable: WaitTable) {
  const openMin = waitTable.slot_start * waitTable.slot_minutes
  const closeMin = (waitTable.slot_start + waitTable.slot_count) * waitTable.slot_minutes
  return { openMin, closeMin, allDay: openMin === 0 && closeMin === MINUTES_PER_DAY }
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
  // The first and last slots are centered on either side of midnight.
  if (getOperatingBoundsMin(waitTable).allDay && slotCount === waitTable.slot_count) {
    if (rawPos < 0) {
      const yesterday = byWeekday[(weekday + 6) % 7]
      if (yesterday?.length >= slotCount) return row[0] + rawPos * (row[0] - yesterday[slotCount - 1])
    } else if (rawPos > slotCount - 1) {
      const tomorrow = byWeekday[(weekday + 1) % 7]
      const last = row[slotCount - 1]
      if (tomorrow?.length) return last + (rawPos - slotCount + 1) * (tomorrow[0] - last)
    }
  }
  const pos = Math.max(0, Math.min(slotCount - 1, rawPos))
  const lo = Math.floor(pos)
  const hi = Math.min(slotCount - 1, lo + 1)
  const frac = pos - lo
  return row[lo] * (1 - frac) + row[hi] * frac
}

function queueAt(waitTable: WaitTable, store: string, time: Date): number | null {
  const state = waitTable.state
  if (!state) return null
  const { weekday, minuteOfDay } = toVietnamTime(time)
  const base = interpolateTable(state.queue_s, store, weekday, minuteOfDay, waitTable)
  if (base === null) return null

  // Interpolate deterministic five-minute residuals to avoid jumps on reload.
  let seed = 0
  for (const char of store) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) | 0
  const position = time.getTime() / (waitTable.slot_minutes * 60000)
  const bucket = Math.floor(position)
  const sample = (tick: number) => {
    const wave = Math.sin(tick * 12.9898 + seed * 0.00001) * 43758.5453
    return 2 * (wave - Math.floor(wave)) - 1
  }
  const progress = position - bucket
  const residual = sample(bucket) * (1 - progress) + sample(bucket + 1) * progress
  const amplitude = Math.min(state.noise_s[store] ?? 0, base * 0.25)
  return Math.max(0, base + amplitude * residual)
}

export function getLearnedStoreState(waitTable: WaitTable, store: string, now: Date) {
  const state = waitTable.state
  const { openMin, closeMin } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)
  if (!state || minuteOfDay < openMin || minuteOfDay >= closeMin) return null

  const orders = interpolateTable(state.orders_15m, store, weekday, minuteOfDay, waitTable)
  const busyStations = interpolateTable(state.busy_stations, store, weekday, minuteOfDay, waitTable)
  if (orders === null || busyStations === null) return null
  const waiting = state.waiting_orders
    ? interpolateTable(state.waiting_orders, store, weekday, minuteOfDay, waitTable)
    : null
  return { orders, busyStations, waiting }
}

function preorderPressure(load: PreorderLoad | undefined, time: Date, baseWaitSec = 0) {
  const now = time.getTime()
  let active = 0
  let waiting = 0
  let queueSec = 0
  let latestReadyAtMs: number | null = null
  if (load) {
    for (const order of load.orders) {
      if (order.readyAtMs <= now) continue
      active += 1
      if (order.startsAtMs > now) waiting += 1
      latestReadyAtMs = Math.max(latestReadyAtMs ?? now, order.readyAtMs)
    }
    if (active > 0) {
      const baselineSec = Math.round(baseWaitSec)
      const availableAt = laneAvailability(load.orders, load.lanes, now, baselineSec)
      queueSec = Math.ceil((Math.min(...availableAt) - now) / 1000) - baselineSec
    }
  }
  return { active, waiting, queueSec, latestReadyAtMs }
}

export function estimateStoreActivity(
  waitTable: WaitTable,
  store: string,
  now: Date,
  load?: PreorderLoad,
): StoreActivity | null {
  const state = getLearnedStoreState(waitTable, store, now)
  if (!state || state.waiting === null) return null
  const wait = queueAt(waitTable, store, now)
  if (wait === null) return null
  const preorder = preorderPressure(load, now, wait)
  return {
    arrivals: Math.round(state.orders),
    waiting: Math.round(state.waiting) + preorder.waiting,
    waitSec: Math.round(wait) + preorder.queueSec,
    activePreorders: preorder.active,
    preorderDelaySec: preorder.queueSec,
    latestPreorder: preorder.latestReadyAtMs === null ? null : {
      readyAtMs: preorder.latestReadyAtMs,
      remainingSec: Math.ceil((preorder.latestReadyAtMs - now.getTime()) / 1000),
    },
  }
}

export function getStoreLoadSec(waitTable: WaitTable, store: string, now: Date, load?: PreorderLoad): number | null {
  const { openMin, closeMin } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)
  if (minuteOfDay < openMin || minuteOfDay >= closeMin) {
    return null
  }
  const value = waitTable.state
    ? queueAt(waitTable, store, now)
    : interpolateTable(waitTable.store_load_s, store, weekday, minuteOfDay, waitTable)
  return value === null ? null : Math.max(0, Math.round(value)) + preorderPressure(load, now, value).queueSec
}

export function predictLiveTiming(
  waitTable: WaitTable,
  now: Date,
  walkSec: number,
  item: string,
  baseServiceSec: number,
  store?: string,
  load?: PreorderLoad,
): DualTiming | null {
  const { openMin, closeMin, allDay } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)
  const safeWalkSec = Math.max(0, Math.round(walkSec))

  if (!allDay && (minuteOfDay < openMin || minuteOfDay + safeWalkSec / 60 >= closeMin)) {
    return null
  }

  const state = waitTable.state
  const nowQueue = state && store ? queueAt(waitTable, store, now) : null
  const arrival = new Date(now.getTime() + safeWalkSec * 1000)
  const arrivalLocal = toVietnamTime(arrival)
  const arrivalQueue = state && store ? queueAt(waitTable, store, arrival) : null
  const rawReady = state
    ? nowQueue === null ? null : nowQueue + Math.max(1, baseServiceSec - waitTable.final_handoff_s)
    : interpolateTable(waitTable.ready_s, item, weekday, minuteOfDay, waitTable)
  const rawCompleted = state
    ? arrivalQueue === null ? null : arrivalQueue + baseServiceSec
    : interpolateTable(waitTable.completed_s, item, arrivalLocal.weekday, arrivalLocal.minuteOfDay, waitTable)
  if (rawReady === null || rawCompleted === null) {
    return null
  }

  const predReadySec = Math.max(0, Math.round(rawReady)) + preorderPressure(load, now, nowQueue ?? 0).queueSec
  const predCompletedSec = Math.max(0, Math.round(rawCompleted)) + preorderPressure(load, arrival, arrivalQueue ?? 0).queueSec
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

export function predictTrend10m(
  waitTable: WaitTable, store: string, now: Date, t: Translate = vietnamese, load?: PreorderLoad,
): Trend10m {
  const { openMin, closeMin, allDay } = getOperatingBoundsMin(waitTable)
  const { weekday, minuteOfDay } = toVietnamTime(now)

  if (!allDay && (minuteOfDay < openMin || minuteOfDay + TREND_HORIZON_MIN >= closeMin)) {
    return {
      direction: 'closed',
      deltaSec: 0,
      label: waitTable.state
        ? t('Ngoài khung giờ dự báo', 'Outside forecast hours')
        : t("Sắp đóng cửa / Ngoài giờ bán"),
    }
  }

  const loadNow = waitTable.state
    ? queueAt(waitTable, store, now)
    : interpolateTable(waitTable.store_load_s, store, weekday, minuteOfDay, waitTable)
  const nextTime = new Date(now.getTime() + TREND_HORIZON_MIN * 60000)
  const nextLocal = toVietnamTime(nextTime)
  const loadNext = waitTable.state
    ? queueAt(waitTable, store, nextTime)
    : interpolateTable(waitTable.store_load_s, store, nextLocal.weekday, nextLocal.minuteOfDay, waitTable)

  if (loadNow === null || loadNext === null) {
    return {
      direction: 'closed',
      deltaSec: 0,
      label: waitTable.state
        ? t('Ngoài khung giờ dự báo', 'Outside forecast hours')
        : t("Sắp đóng cửa / Ngoài giờ bán"),
    }
  }

  const deltaSec = Math.round(loadNext - loadNow +
    preorderPressure(load, nextTime, loadNext).queueSec - preorderPressure(load, now, loadNow).queueSec)
  if (deltaSec >= TREND_THRESHOLD_S) {
    return {
      direction: 'rising',
      deltaSec,
      label: t(`10 phút tới: Đông hơn (+${formatDuration(deltaSec, t)})`, `Next 10 minutes: busier (+${formatDuration(deltaSec, t)})`),
    }
  }
  if (deltaSec <= -TREND_THRESHOLD_S) {
    return {
      direction: 'easing',
      deltaSec,
      label: t(`10 phút tới: Vắng hơn (−${formatDuration(Math.abs(deltaSec), t)})`, `Next 10 minutes: quieter (−${formatDuration(Math.abs(deltaSec), t)})`),
    }
  }
  return {
    direction: 'steady',
    deltaSec,
    label: t("10 phút tới: Ổn định"),
  }
}
