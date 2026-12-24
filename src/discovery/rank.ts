import { vietnamese, type Translate } from '../translations'
import { formatDuration, formatVnd } from './formatValues'
import { routeAll } from '../map/route'
import {
  getLearnedStoreState,
  getOperatingBoundsMin,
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
  PreordersByStore,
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
  t: Translate,
  isStateModel: boolean,
): EmptyReason[] {
  const grouped = new Map<UnavailableReason, string[]>()
  for (const entry of unavailable) {
    const list = grouped.get(entry.reason) ?? []
    list.push(entry.store)
    grouped.set(entry.reason, list)
  }

  const labelByReason: Record<UnavailableReason, string> = {
    outside_hours: isStateModel
      ? t('Ngoài giờ dự báo.', 'Outside forecast hours.')
      : isLiveNowOutsideHours
        ? t("Hiện ngoài khung giờ phục vụ dự báo (07:00–18:00 giờ Việt Nam).")
        : t("Bạn đang trong giờ bán nhưng thời gian đi bộ khiến bạn tới quán sau 18:00 (giờ đóng cửa)."),
    missing_snapshot: t('Chưa có ước tính thời gian chờ cho các quán phù hợp.', 'Wait estimates are unavailable for matching places.'),
    closed: t("Một số quán phù hợp đang tạm đóng cửa."),
    sold_out: t("Món bạn tìm đang tạm hết tại quán phù hợp."),
    no_route: t("Không tìm thấy đường đi bộ nối từ điểm xuất phát đến quán."),
    over_budget:
      maxVnd !== null
        ? t(`Các món phù hợp đều vượt ngân sách ${formatVnd(maxVnd, t)}.`, `All matching dishes are above the ${formatVnd(maxVnd, t)} budget.`)
        : t("Các món phù hợp đều vượt ngân sách."),
    too_far: t("Các quán phù hợp đều vượt giới hạn khoảng cách đi bộ."),
    too_long: t("Thời gian chờ tại quầy vượt giới hạn bạn chọn."),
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
      message: t(`${sample.itemName} có giá niêm yết ${formatVnd(sample.priceVnd, t)} nhưng cộng phụ phí bắt buộc ${formatVnd(sample.requiredVnd, t)} thành ${formatVnd(sample.totalVnd, t)}, vượt ngân sách ${formatVnd(maxVnd, t)}.`, `${sample.itemName} costs ${formatVnd(sample.totalVnd, t)} with the ${formatVnd(sample.requiredVnd, t)} required fee, above the ${formatVnd(maxVnd, t)} budget.`),
      stores: Array.from(new Set(feeExclusions.map((f) => f.store))),
    })
  }

  if (reasons.length === 0) {
    reasons.push({
      code: 'no_match',
      message: t("Không tìm thấy món hoặc quán phù hợp với từ khóa và bộ lọc hiện tại."),
      stores: [],
    })
  }

  return reasons
}

export function rank(
  data: DiscoveryDataset,
  waitTable: WaitTable | null,
  filter: Filter,
  t: Translate = vietnamese,
  preorders?: PreordersByStore,
): RankResult {
  const normalizedQuery = normalizeVi(filter.query)
  const normalizedCategory =
    filter.category && filter.category.trim() !== '' ? normalizeVi(filter.category) : null

  const runInfo = data.runs.find((r) => r.run === filter.run)
  const runStartUtc = runInfo ? runInfo.start_utc : Math.floor(filter.now.getTime() / 1000)
  const asOfUtcSec = filter.mode === 'demo' ? runStartUtc + filter.asOfSec : Math.floor(filter.now.getTime() / 1000)
  const trendNow = filter.mode === 'demo' ? new Date(asOfUtcSec * 1000) : filter.now
  const { openMin, closeMin, allDay } = waitTable
    ? getOperatingBoundsMin(waitTable)
    : { openMin: 0, closeMin: 1440, allDay: true }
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
  const matchPriorityByStore = new Map<string, number>()
  const unavailable: UnavailableStore[] = []
  const feeExclusions: FeeExclusion[] = []
  const routesFromOrigin = routeAll(data.paths, filter.origin)

  for (const store of data.stores) {
    const storeItems = menuByStore.get(store.store) ?? []
    const categoryItems = normalizedCategory
      ? storeItems.filter((item) => normalizeVi(item.category) === normalizedCategory)
      : storeItems
    let matchingItems = categoryItems
    let matchPriority = 0
    if (normalizedQuery) {
      const dishes = categoryItems.filter((item) => normalizeVi(item.name).includes(normalizedQuery))
      const categories = categoryItems.filter((item) =>
        normalizeVi(item.category).includes(normalizedQuery) ||
        normalizeVi(t(item.category)).includes(normalizedQuery),
      )
      if (dishes.length) {
        matchingItems = dishes
      } else if (categories.length) {
        matchingItems = categories
        matchPriority = 1
      } else {
        const matchesVenue = normalizeVi(store.name).includes(normalizedQuery) ||
          normalizeVi(store.address ?? '').includes(normalizedQuery)
        matchingItems = matchesVenue ? categoryItems : []
        matchPriority = 2
      }
    }

    if (matchingItems.length === 0) {
      continue
    }

    const orders = preorders?.get(store.store)
    const load = orders?.length ? { orders, lanes: store.lanes } : undefined
    const walk = routesFromOrigin.to(store.node)
    const isDemoClosed = filter.mode === 'demo' && openByStore.get(store.store) === false
    const snapshot = filter.mode === 'demo' ? (snapshotByStore.get(store.store) ?? null) : null
    const liveLoadSec = filter.mode === 'live' && waitTable ? getStoreLoadSec(waitTable, store.store, trendNow, load) : null
    const baseTrend: Trend10m = isDemoClosed
      ? { direction: 'closed', deltaSec: 0, label: t("Quán tạm đóng") }
      : waitTable
        ? predictTrend10m(waitTable, store.store, trendNow, t, load)
        : { direction: 'steady', deltaSec: 0, label: t('Chưa có dự báo', 'Forecast unavailable') }

    const meanBaseServiceSec =
      storeItems.reduce((sum, item) => sum + item.service_s, 0) / storeItems.length
    const learnedState = filter.mode === 'live' && waitTable ? getLearnedStoreState(waitTable, store.store, trendNow) : null
    const utilization = learnedState
      ? Math.max(learnedState.busyStations / store.lanes, learnedState.orders * meanBaseServiceSec / (900 * store.lanes))
      : 0
    const forecastLoad = (queueSec: number | null): LoadLevel => {
      const load = classifyLiveLoad(queueSec, liveLoadSec, waitTable?.state ? 0 : meanBaseServiceSec)
      if (load === 'closed' || load === 'high') return load
      if (utilization >= 0.85) return 'high'
      return utilization >= 0.6 ? 'medium' : load
    }
    const fallbackLoadLevel: LoadLevel = isDemoClosed
      ? 'closed'
      : filter.mode === 'demo'
        ? classifyDemoLoad(snapshot)
        : forecastLoad(null)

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
        address: store.address,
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
      pushUnavailable('closed', t("Tạm đóng cửa"), undefined, 'closed')
      continue
    }

    if (isLiveNowOutsideHours && waitTable) {
      pushUnavailable(
        'outside_hours',
        waitTable.state ? t('Ngoài giờ dự báo', 'Outside forecast hours') : t("Ngoài giờ bán (07:00–18:00)"),
        waitTable.state ? undefined : t("Dự báo trực tiếp chỉ khả dụng trong khung 07:00–18:00 giờ Việt Nam."),
        'closed',
        {
          direction: 'closed',
          deltaSec: 0,
          label: waitTable.state ? t('Ngoài khung giờ dự báo', 'Outside forecast hours') : t("Sắp đóng cửa / Ngoài giờ bán"),
        },
      )
      continue
    }

    if (filter.mode === 'demo' && !snapshot) {
      pushUnavailable(
        'missing_snapshot',
        t('Chưa có thời gian chờ'),
        undefined,
        'closed',
      )
      continue
    }

    if (walk === null) {
      pushUnavailable('no_route', t("Không tìm thấy đường đi bộ"))
      continue
    }

    if (filter.maxDistanceM !== null && walk.meters > filter.maxDistanceM) {
      pushUnavailable(
        'too_far',
        t("Quá xa"),
        t(`Cách ${walk.meters} m (giới hạn ${filter.maxDistanceM} m).`, `${walk.meters} m away (limit: ${filter.maxDistanceM} m).`),
      )
      continue
    }

    const inStockItems =
      filter.mode === 'demo'
        ? matchingItems.filter((item) => !soldOutItems.has(item.item))
        : matchingItems

    if (inStockItems.length === 0) {
      pushUnavailable('sold_out', t("Hết món"), t("Tất cả món phù hợp tại quán đang tạm hết."))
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
          ? t(`Giá niêm yết ${formatVnd(storeFeeExclusion.priceVnd, t)} + phụ phí bắt buộc ${formatVnd(storeFeeExclusion.requiredVnd, t)} = ${formatVnd(storeFeeExclusion.totalVnd, t)} (vượt ${formatVnd(filter.maxVnd, t)}).`, `${formatVnd(storeFeeExclusion.priceVnd, t)} + ${formatVnd(storeFeeExclusion.requiredVnd, t)} required fee = ${formatVnd(storeFeeExclusion.totalVnd, t)} (above ${formatVnd(filter.maxVnd, t)}).`)
          : filter.maxVnd !== null
            ? t(`Vượt ngân sách ${formatVnd(filter.maxVnd, t)}.`, `Above the ${formatVnd(filter.maxVnd, t)} budget.`)
            : undefined
      pushUnavailable('over_budget', t("Vượt ngân sách"), detail)
      continue
    }

    if (!waitTable && filter.mode === 'live') {
      pushUnavailable('missing_snapshot', t('Chưa có dự báo', 'Forecast unavailable'))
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
          : waitTable && predictLiveTiming(waitTable, filter.now, walk.walkSec, item.item, item.service_s, store.store, load)

      if (timing) {
        timedCandidates.push({
          item,
          totalPriceVnd: item.price_vnd + item.required_vnd,
          timing,
        })
      }
    }

    if (timedCandidates.length === 0) {
      if (filter.mode === 'live' && waitTable && !allDay && liveNowVn.minuteOfDay + walk.walkSec / 60 >= closeMin) {
        pushUnavailable(
          'outside_hours',
          waitTable.state ? t('Đến sau giờ dự báo', 'Arrival outside forecast hours') : t("Sắp đóng cửa (không kịp tới nơi)"),
          waitTable.state ? undefined : t("Thời gian đi bộ khiến bạn tới quán sau 18:00, ngoài giờ bán (07:00–18:00)."),
          'closed',
          {
          direction: 'closed',
          deltaSec: 0,
          label: waitTable.state ? t('Ngoài khung giờ dự báo', 'Outside forecast hours') : t("Sắp đóng cửa / Ngoài giờ bán"),
        },
        )
      } else {
        pushUnavailable(
          'missing_snapshot',
          t('Chưa có thời gian chờ'),
          undefined,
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
        t("Chờ quá lâu"),
        t(`Thời gian chờ vượt mức tối đa ${formatDuration(filter.maxWaitSec ?? 0, t)}.`, `The wait exceeds your ${formatDuration(filter.maxWaitSec ?? 0, t)} limit.`),
      )
      continue
    }

    const best = pickBestCandidate(waitFiltered, filter.sortBy, filter.orderMode)
    const loadLevel: LoadLevel =
      filter.mode === 'demo'
        ? classifyDemoLoad(snapshot)
        : forecastLoad(best.timing.walkIn.waitAtStoreSec)

    matchPriorityByStore.set(store.store, matchPriority)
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

  const priority = (hit: StoreHit) => matchPriorityByStore.get(hit.store.store) ?? 0
  hits.sort((a, b) => {
    const relevance = priority(a) - priority(b)
    if (relevance) return relevance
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
            priority(other) === priority(hit) &&
            other.walk.meters < hit.walk.meters &&
            modeTotalSec(other.timing, filter.orderMode) > hitTime,
        )
        .sort((a, b) => a.walk.meters - b.walk.meters)[0]
      if (slowerCloser) {
        const timeSaved = modeTotalSec(slowerCloser.timing, filter.orderMode) - hitTime
        const extraMeters = hit.walk.meters - slowerCloser.walk.meters
        hit.comparisonReason = t(`Nhanh hơn ${slowerCloser.store.name} ${formatDuration(timeSaved, t)} dù xa hơn ${extraMeters} m`, `${formatDuration(timeSaved, t)} faster than ${slowerCloser.store.name}, despite being ${extraMeters} m farther`)
        continue
      }
    }

    if (filter.orderMode === 'pre_order' && hit.timing.savedTotalSec > 0) {
      hit.comparisonReason = t(`Đặt trước nhận sớm hơn ${formatDuration(hit.timing.savedTotalSec, t)}`, `Pre-ordering is ${formatDuration(hit.timing.savedTotalSec, t)} faster`)
    } else if (filter.orderMode === 'pre_order' && hit.timing.savedWaitSec > 0) {
      hit.comparisonReason = t(`Đặt trước đúng giờ giúp giảm ${formatDuration(hit.timing.savedWaitSec, t)} chờ tại quầy`, `Pre-ordering and leaving on time saves ${formatDuration(hit.timing.savedWaitSec, t)} at the counter`)
    }
  }

  const emptyReasons =
    hits.length === 0
      ? buildEmptyReasons(unavailable, feeExclusions, filter.maxVnd, isLiveNowOutsideHours, t, Boolean(waitTable?.state))
      : []

  return { hits, unavailable, emptyReasons }
}
