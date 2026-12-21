import { route } from '../map/route'
import {
  getStoreLoadSec,
  predictDemoTiming,
  predictLiveTiming,
  predictTrend10m,
  toVietnamTime,
} from './predict'
import type {
  DiscoveryDataset,
  DualTiming,
  EmptyReason,
  EmptyReasonCode,
  Filter,
  LoadLevel,
  MenuItem,
  OrderMode,
  RankResult,
  StoreHit,
  StoreSnapshot,
  Trend10m,
  UnavailableReason,
  UnavailableStore,
  WaitTable,
} from './types'

export function normalizeVi(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  if (mins === 0) return `${secs} giây`
  if (secs === 0) return `${mins} phút`
  return `${mins} phút ${secs} giây`
}

function modeTotalSec(timing: DualTiming, orderMode: OrderMode): number {
  return orderMode === 'walk_in' ? timing.walkIn.totalSec : timing.preOrder.totalSec
}

function modeWaitAtCounterSec(timing: DualTiming, orderMode: OrderMode): number {
  return orderMode === 'walk_in'
    ? timing.walkIn.waitAtStoreSec
    : timing.preOrder.waitIfLeaveOnTimeSec
}

function classifyDemoLoad(snapshot: StoreSnapshot | null): LoadLevel {
  if (!snapshot) return 'closed'
  if (snapshot.estimated_queue_s >= 600) return 'high'
  if (snapshot.estimated_queue_s >= 180) return 'medium'
  return 'low'
}

function classifyLiveLoad(
  waitAtStoreSec: number | null,
  fallbackLoadSec: number | null,
  meanBaseServiceSec: number,
): LoadLevel {
  if (waitAtStoreSec !== null) {
    if (waitAtStoreSec >= 300) return 'high'
    if (waitAtStoreSec >= 120) return 'medium'
    return 'low'
  }
  if (fallbackLoadSec === null) return 'closed'
  const estimatedWaitSec = Math.max(0, fallbackLoadSec - meanBaseServiceSec)
  if (estimatedWaitSec >= 300) return 'high'
  if (estimatedWaitSec >= 120) return 'medium'
  return 'low'
}

interface Candidate {
  item: MenuItem
  totalPriceVnd: number
  timing: DualTiming
}

interface FeeExclusion {
  store: string
  itemName: string
  priceVnd: number
  requiredVnd: number
  totalVnd: number
}

function pickBestCandidate(
  candidates: Candidate[],
  sortBy: Filter['sortBy'],
  orderMode: OrderMode,
): Candidate {
  const sorted = [...candidates].sort((a, b) => {
    const timeA = modeTotalSec(a.timing, orderMode)
    const timeB = modeTotalSec(b.timing, orderMode)
    if (sortBy === 'cheapest') {
      return a.totalPriceVnd - b.totalPriceVnd || timeA - timeB || a.item.item.localeCompare(b.item.item)
    }
    return timeA - timeB || a.totalPriceVnd - b.totalPriceVnd || a.item.item.localeCompare(b.item.item)
  })
  return sorted[0]
}

function buildEmptyReasons(
  unavailable: UnavailableStore[],
  feeExclusions: FeeExclusion[],
  maxVnd: number | null,
  isLiveNowOutsideHours: boolean,
): EmptyReason[] {
  const grouped = new Map<UnavailableReason, string[]>()
  for (const entry of unavailable) {
    const list = grouped.get(entry.reason) ?? []
    list.push(entry.store)
    grouped.set(entry.reason, list)
  }

  const labelByReason: Record<UnavailableReason, string> = {
    outside_hours: isLiveNowOutsideHours
      ? 'Hiện ngoài khung giờ phục vụ dự báo (07:00–18:00 giờ Việt Nam).'
      : 'Bạn đang trong giờ bán nhưng thời gian đi bộ khiến bạn tới quán sau 18:00 (giờ đóng cửa).',
    missing_snapshot: 'Không có dữ liệu ảnh chụp cho kịch bản hoặc mốc thời gian đã chọn.',
    closed: 'Một số quán phù hợp đang tạm đóng cửa.',
    sold_out: 'Món bạn tìm đang tạm hết tại quán phù hợp.',
    no_route: 'Không tìm thấy đường đi bộ nối từ điểm xuất phát đến quán.',
    over_budget:
      maxVnd !== null
        ? `Các món phù hợp đều vượt ngân sách ${formatVnd(maxVnd)}.`
        : 'Các món phù hợp đều vượt ngân sách.',
    too_far: 'Các quán phù hợp đều vượt giới hạn khoảng cách đi bộ.',
    too_long: 'Thời gian chờ tại quầy vượt giới hạn bạn chọn.',
  }

  const order: UnavailableReason[] = [
    'outside_hours',
    'missing_snapshot',
    'closed',
    'sold_out',
    'no_route',
    'over_budget',
    'too_far',
    'too_long',
  ]

  const reasons: EmptyReason[] = []
  for (const code of order) {
    const stores = grouped.get(code)
    if (stores && stores.length > 0) {
      reasons.push({ code: code as EmptyReasonCode, message: labelByReason[code], stores })
    }
  }

  if (feeExclusions.length > 0 && maxVnd !== null) {
    const sample = feeExclusions[0]
    reasons.push({
      code: 'mandatory_fee',
      message: `${sample.itemName} có giá niêm yết ${formatVnd(sample.priceVnd)} nhưng cộng phụ phí bắt buộc ${formatVnd(sample.requiredVnd)} thành ${formatVnd(sample.totalVnd)}, vượt ngân sách ${formatVnd(maxVnd)}.`,
      stores: Array.from(new Set(feeExclusions.map((f) => f.store))),
    })
  }

  if (reasons.length === 0) {
    reasons.push({
      code: 'no_match',
      message: 'Không tìm thấy món hoặc quán phù hợp với từ khóa và bộ lọc hiện tại.',
      stores: [],
    })
  }

  return reasons
}

export function rank(
  data: DiscoveryDataset,
  waitTable: WaitTable,
  filter: Filter,
): RankResult {
  const normalizedQuery = normalizeVi(filter.query)
  const normalizedCategory =
    filter.category && filter.category.trim() !== '' ? normalizeVi(filter.category) : null

  const runInfo = data.runs.find((r) => r.run === filter.run)
  const runStartUtc = runInfo ? runInfo.start_utc : Math.floor(filter.now.getTime() / 1000)
  const asOfUtcSec = filter.mode === 'demo' ? runStartUtc + filter.asOfSec : Math.floor(filter.now.getTime() / 1000)
  const trendNow = filter.mode === 'demo' ? new Date(asOfUtcSec * 1000) : filter.now
  const openMin = waitTable.slot_start * waitTable.slot_minutes
  const closeMin = (waitTable.slot_start + waitTable.slot_count) * waitTable.slot_minutes
  const liveNowVn = toVietnamTime(filter.now)
  const isLiveNowOutsideHours =
    filter.mode === 'live' && (liveNowVn.minuteOfDay < openMin || liveNowVn.minuteOfDay >= closeMin)

  const menuByStore = new Map<string, MenuItem[]>()
  for (const item of data.menu) {
    const list = menuByStore.get(item.store) ?? []
    list.push(item)
    menuByStore.set(item.store, list)
  }

  const openByStore = new Map<string, boolean>()
  const soldOutItems = new Set<string>()
  const snapshotByStore = new Map<string, StoreSnapshot>()

  if (filter.mode === 'demo') {
    for (const cond of data.conditions) {
      if (cond.run === filter.run) {
        openByStore.set(cond.store, cond.is_open !== 0)
      }
    }
    for (const sold of data.sold_out) {
      if (sold.run === filter.run) {
        soldOutItems.add(sold.item)
      }
    }
    for (const snap of data.snapshots) {
      if (snap.run === filter.run && snap.as_of_s === filter.asOfSec) {
        snapshotByStore.set(snap.store, snap)
      }
    }
  }

  const hits: StoreHit[] = []
  const unavailable: UnavailableStore[] = []
  const feeExclusions: FeeExclusion[] = []

  for (const store of data.stores) {
    const storeItems = menuByStore.get(store.store) ?? []
    const storeNameNorm = normalizeVi(store.name)
    const matchingItems = storeItems.filter((item) => {
      if (normalizedCategory && normalizeVi(item.category) !== normalizedCategory) {
        return false
      }
      if (!normalizedQuery) return true
      return (
        normalizeVi(item.name).includes(normalizedQuery) ||
        normalizeVi(item.category).includes(normalizedQuery) ||
        storeNameNorm.includes(normalizedQuery)
      )
    })

    if (matchingItems.length === 0) {
      continue
    }

    const walk = route(data.paths, filter.origin, store.node)
    const isDemoClosed = filter.mode === 'demo' && openByStore.get(store.store) === false
    const snapshot = filter.mode === 'demo' ? (snapshotByStore.get(store.store) ?? null) : null
    const liveLoadSec = filter.mode === 'live' ? getStoreLoadSec(waitTable, store.store, trendNow) : null
    const baseTrend: Trend10m = isDemoClosed
      ? { direction: 'closed', deltaSec: 0, label: 'Quán tạm đóng' }
      : predictTrend10m(waitTable, store.store, trendNow)

    const meanBaseServiceSec =
      storeItems.reduce((sum, item) => sum + item.service_s, 0) / storeItems.length
    const fallbackLoadLevel: LoadLevel = isDemoClosed
      ? 'closed'
      : filter.mode === 'demo'
        ? classifyDemoLoad(snapshot)
        : classifyLiveLoad(null, liveLoadSec, meanBaseServiceSec)

    const pushUnavailable = (
      reason: UnavailableReason,
      label: string,
      detail?: string,
      loadLevel: LoadLevel = fallbackLoadLevel,
      trend10m: Trend10m = baseTrend,
    ) => {
      unavailable.push({
        store: store.store,
        name: store.name,
        node: store.node,
        reason,
        label,
        detail,
        trend10m,
        loadLevel,
        walk,
      })
    }

    if (isDemoClosed) {
      pushUnavailable('closed', 'Tạm đóng cửa', 'Quán hiện không mở bán trong kịch bản này.', 'closed')
      continue
    }

    if (isLiveNowOutsideHours) {
      pushUnavailable(
        'outside_hours',
        'Ngoài giờ bán (07:00–18:00)',
        'Dự báo trực tiếp chỉ khả dụng trong khung 07:00–18:00 giờ Việt Nam.',
        'closed',
        { direction: 'closed', deltaSec: 0, label: 'Sắp đóng cửa / Ngoài giờ bán' },
      )
      continue
    }

    if (filter.mode === 'demo' && !snapshot) {
      pushUnavailable(
        'missing_snapshot',
        'Thiếu dữ liệu kịch bản',
        `Không có ảnh chụp dữ liệu cho kịch bản "${filter.run}" tại mốc ${filter.asOfSec} giây.`,
        'closed',
      )
      continue
    }

    if (walk === null) {
      pushUnavailable('no_route', 'Không tìm thấy đường đi bộ')
      continue
    }

    if (filter.maxDistanceM !== null && walk.meters > filter.maxDistanceM) {
      pushUnavailable(
        'too_far',
        'Quá xa',
        `Cách ${walk.meters} m (giới hạn ${filter.maxDistanceM} m).`,
      )
      continue
    }

    const inStockItems =
      filter.mode === 'demo'
        ? matchingItems.filter((item) => !soldOutItems.has(item.item))
        : matchingItems

    if (inStockItems.length === 0) {
      pushUnavailable('sold_out', 'Hết món', 'Tất cả món phù hợp tại quán đang tạm hết.')
      continue
    }

    const affordableItems: MenuItem[] = []
    const storeFeeExclusions: FeeExclusion[] = []
    let storeFeeExclusion: FeeExclusion | null = null
    for (const item of inStockItems) {
      const totalVnd = item.price_vnd + item.required_vnd
      if (filter.maxVnd === null || totalVnd <= filter.maxVnd) {
        affordableItems.push(item)
      } else if (filter.maxVnd !== null && item.price_vnd <= filter.maxVnd) {
        const exclusion: FeeExclusion = {
          store: store.store,
          itemName: item.name,
          priceVnd: item.price_vnd,
          requiredVnd: item.required_vnd,
          totalVnd,
        }
        storeFeeExclusions.push(exclusion)
        if (!storeFeeExclusion) storeFeeExclusion = exclusion
      }
    }

    if (affordableItems.length === 0) {
      feeExclusions.push(...storeFeeExclusions)
      const detail =
        storeFeeExclusion && filter.maxVnd !== null
          ? `Giá niêm yết ${formatVnd(storeFeeExclusion.priceVnd)} + phụ phí bắt buộc ${formatVnd(storeFeeExclusion.requiredVnd)} = ${formatVnd(storeFeeExclusion.totalVnd)} (vượt ${formatVnd(filter.maxVnd)}).`
          : filter.maxVnd !== null
            ? `Vượt ngân sách ${formatVnd(filter.maxVnd)}.`
            : undefined
      pushUnavailable('over_budget', 'Vượt ngân sách', detail)
      continue
    }

    const timedCandidates: Candidate[] = []
    for (const item of affordableItems) {
      const timing =
        filter.mode === 'demo'
          ? predictDemoTiming(
              snapshot!,
              walk.walkSec,
              item.service_s,
              asOfUtcSec,
              data.meta.final_handoff_s,
            )
          : predictLiveTiming(waitTable, filter.now, walk.walkSec, item.item, item.service_s)

      if (timing) {
        timedCandidates.push({
          item,
          totalPriceVnd: item.price_vnd + item.required_vnd,
          timing,
        })
      }
    }

    if (timedCandidates.length === 0) {
      if (filter.mode === 'live' && liveNowVn.minuteOfDay + walk.walkSec / 60 >= closeMin) {
        pushUnavailable(
          'outside_hours',
          'Sắp đóng cửa (không kịp tới nơi)',
          'Thời gian đi bộ khiến bạn tới quán sau 18:00, ngoài giờ bán (07:00–18:00).',
          'closed',
          { direction: 'closed', deltaSec: 0, label: 'Sắp đóng cửa / Ngoài giờ bán' },
        )
      } else {
        pushUnavailable(
          'missing_snapshot',
          'Thiếu dữ liệu dự báo',
          'Không tìm thấy bảng dự báo trực tiếp cho món phù hợp của quán này.',
          'closed',
        )
      }
      continue
    }

    const waitFiltered =
      filter.maxWaitSec === null
        ? timedCandidates
        : timedCandidates.filter(
            (c) => modeWaitAtCounterSec(c.timing, filter.orderMode) <= filter.maxWaitSec!,
          )

    if (waitFiltered.length === 0) {
      pushUnavailable(
        'too_long',
        'Chờ quá lâu',
        `Thời gian chờ vượt mức tối đa ${formatDuration(filter.maxWaitSec ?? 0)}.`,
      )
      continue
    }

    const best = pickBestCandidate(waitFiltered, filter.sortBy, filter.orderMode)
    const loadLevel: LoadLevel =
      filter.mode === 'demo'
        ? classifyDemoLoad(snapshot)
        : classifyLiveLoad(best.timing.walkIn.waitAtStoreSec, liveLoadSec, meanBaseServiceSec)

    hits.push({
      store,
      item: best.item,
      totalPriceVnd: best.totalPriceVnd,
      walk,
      timing: best.timing,
      trend10m: baseTrend,
      loadLevel,
      snapshot,
      comparisonReason: null,
    })
  }

  hits.sort((a, b) => {
    const timeA = modeTotalSec(a.timing, filter.orderMode)
    const timeB = modeTotalSec(b.timing, filter.orderMode)
    if (filter.sortBy === 'cheapest') {
      return (
        a.totalPriceVnd - b.totalPriceVnd ||
        timeA - timeB ||
        a.walk.meters - b.walk.meters ||
        a.store.store.localeCompare(b.store.store)
      )
    }
    if (filter.sortBy === 'nearest') {
      return (
        a.walk.meters - b.walk.meters ||
        timeA - timeB ||
        a.totalPriceVnd - b.totalPriceVnd ||
        a.store.store.localeCompare(b.store.store)
      )
    }
    return (
      timeA - timeB ||
      a.totalPriceVnd - b.totalPriceVnd ||
      a.walk.meters - b.walk.meters ||
      a.store.store.localeCompare(b.store.store)
    )
  })

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i]
    const hitTime = modeTotalSec(hit.timing, filter.orderMode)
    if (filter.sortBy === 'fastest') {
      const slowerCloser = hits
        .slice(i + 1)
        .filter(
          (other) =>
            other.walk.meters < hit.walk.meters &&
            modeTotalSec(other.timing, filter.orderMode) > hitTime,
        )
        .sort((a, b) => a.walk.meters - b.walk.meters)[0]
      if (slowerCloser) {
        const timeSaved = modeTotalSec(slowerCloser.timing, filter.orderMode) - hitTime
        const extraMeters = hit.walk.meters - slowerCloser.walk.meters
        hit.comparisonReason = `Nhanh hơn ${slowerCloser.store.name} ${formatDuration(timeSaved)} dù xa hơn ${extraMeters} m`
        continue
      }
    }

    if (filter.orderMode === 'pre_order' && hit.timing.savedTotalSec > 0) {
      hit.comparisonReason = `Đặt trước nhận sớm hơn ${formatDuration(hit.timing.savedTotalSec)}`
    } else if (filter.orderMode === 'pre_order' && hit.timing.savedWaitSec > 0) {
      hit.comparisonReason = `Đặt trước đúng giờ giúp giảm ${formatDuration(hit.timing.savedWaitSec)} chờ tại quầy`
    }
  }

  const emptyReasons =
    hits.length === 0
      ? buildEmptyReasons(unavailable, feeExclusions, filter.maxVnd, isLiveNowOutsideHours)
      : []

  return { hits, unavailable, emptyReasons }
}
