import { useEffect, useMemo, useRef, useState } from 'react'
import hustLogo from '../../hust-logo.png'
import { Settings } from '../Settings'
import { useI18n } from '../i18n'
import { MapDialog } from '../map/MapDialog'
import { MapView } from '../map/MapView'
import { haversineMeters, nearestOrigin, route } from '../map/route'
import {
  CLASS_PERIODS,
  evaluateDeadline,
  nextClassStart,
  type DeadlineResult,
} from './deadline'
import { estimateStoreActivity, predictTrend10m } from './predict'
import {
  BUDGET_PRESETS,
  DISTANCE_OPTIONS,
  LOAD_META,
  TREND_META,
  UNAVAILABLE_META,
  WAIT_OPTIONS,
  formatDuration,
  formatDurationCompact,
  formatVnClock,
  formatVnDateClock,
  formatVnd,
  getOriginLabel,
  isOutsideOperatingHours,
} from './format'
import { rank } from './rank'
import { PreorderDialog } from './PreorderDialog'
import { OrderHistory } from './OrderHistory'
import { StoreActivitySummary } from './StoreActivitySummary'
import { StoreDetails } from './StoreDetails'
import type {
  CampusNode,
  DiscoveryDataset,
  Filter,
  MenuItem,
  OrderMode,
  SortBy,
  ScheduledPreorder,
  Store,
  StoreActivity,
  WaitTable,
} from './types'

type DiscoveryControl = 'filters' | 'deadline'
type MapAccess = 'all' | 'route'
type FilterOptions = Pick<Filter, 'maxVnd' | 'category' | 'maxDistanceM' | 'maxWaitSec' | 'orderMode' | 'sortBy'>
type ClassOptions = { enabled: boolean; nextClass: string; period: string; eatMin: string; bufferMin: string }

const initialClassOptions: ClassOptions = {
  enabled: false,
  nextClass: 'D3',
  period: '',
  eatMin: '10',
  bufferMin: '2',
}

async function loadData<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`)
  return response.json() as Promise<T>
}

function createInitialFilter(): Filter {
  return {
    mode: 'live',
    run: 'quiet',
    asOfSec: 0,
    now: new Date(),
    origin: 'D3',
    query: '',
    maxVnd: null,
    category: null,
    maxDistanceM: null,
    maxWaitSec: null,
    orderMode: 'walk_in',
    sortBy: 'fastest',
  }
}

export function Explore() {
  const { t } = useI18n()
  const [data, setData] = useState<DiscoveryDataset | null>(null)
  const [waitTable, setWaitTable] = useState<WaitTable | null>(null)
  const [forecastFailed, setForecastFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const [filter, setFilter] = useState<Filter>(createInitialFilter)
  const [filterChanges, setFilterChanges] = useState<Partial<FilterOptions>>({})
  const filterDraft = { ...filter, ...filterChanges }
  const [preorders, setPreorders] = useState<ScheduledPreorder[]>([])
  const [ordering, setOrdering] = useState<{ store: Store; items: MenuItem[]; onPlaced?: () => void } | null>(null)
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null)
  const [mapAccess, setMapAccess] = useState<MapAccess | null>(null)
  const [returnMapAccess, setReturnMapAccess] = useState<MapAccess | null>(null)
  const [mapStoreId, setMapStoreId] = useState<string | null>(null)
  const [openControl, setOpenControl] = useState<DiscoveryControl | null>(null)
  const filterButton = useRef<HTMLButtonElement>(null)
  const deadlineButton = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const returnScrollRef = useRef(0)
  const gpsReqIdRef = useRef(0)
  const [gpsLocation, setGpsLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [gpsStatus, setGpsStatus] = useState<{
    kind: 'idle' | 'loading' | 'ok' | 'error'
    message: string | null
    matchedOrigin?: string
  }>({ kind: 'idle', message: null })

  useEffect(() => {
    return () => {
      gpsReqIdRef.current += 1
    }
  }, [])
  const [deadline, setDeadline] = useState<{ options: ClassOptions; startsAtMs: number | null }>({
    options: initialClassOptions,
    startsAtMs: null,
  })
  const [deadlineDraft, setDeadlineDraft] = useState(initialClassOptions)

  useEffect(() => {
    const controller = new AbortController()
    loadData<DiscoveryDataset>('/data/discovery.json', controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      setForecastFailed(true)
      controller.abort()
    }, 10_000)
    loadData<WaitTable>('/data/wait.json', controller.signal)
      .then((table) => {
        if (controller.signal.aborted) return
        if (!Number.isFinite(table?.slot_minutes) || table.slot_minutes <= 0 ||
          !Number.isFinite(table.slot_start) || !Number.isFinite(table.slot_count) ||
          !Number.isFinite(table.final_handoff_s) ||
          (table.state ? !table.state.queue_s || !table.state.noise_s ||
            !table.state.orders_15m || !table.state.busy_stations
            : !table.ready_s || !table.completed_s || !table.store_load_s)) {
          throw new Error('Invalid forecast table')
        }
        setWaitTable(table)
      })
      .catch(() => {
        if (!controller.signal.aborted) setForecastFailed(true)
      })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [])

  // Refresh forecasts using the current Vietnam time.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setFilter((prev) => ({ ...prev, now: new Date() }))
    }, 30000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const stream = new EventSource('/api/preorders/events')
    stream.onmessage = (event) => {
      setPreorders(JSON.parse(event.data) as ScheduledPreorder[])
      setFilter((previous) => ({ ...previous, now: new Date() }))
    }
    return () => stream.close()
  }, [])

  const preordersByStore = useMemo(() => {
    const grouped = new Map<string, ScheduledPreorder[]>()
    for (const order of preorders) {
      const orders = grouped.get(order.store) ?? []
      orders.push(order)
      grouped.set(order.store, orders)
    }
    return grouped
  }, [preorders])

  const origins = useMemo(() => {
    if (!data) return []
    return data.nodes.filter((n) => n.kind === 'CLASSROOM' || n.kind === 'GATE')
  }, [data])

  const routingData = useMemo(() => {
    if (!data || !gpsLocation) return data
    const anchor = data.nodes.find((node) => node.node === filter.origin)
    if (!anchor) return data
    const gpsNode: CampusNode = { node: 'browser-gps', label: 'GPS', kind: 'JUNCTION', ...gpsLocation }
    const meters = Math.round(haversineMeters(gpsNode.lat, gpsNode.lng, anchor.lat, anchor.lng))
    return {
      ...data,
      nodes: [...data.nodes, gpsNode],
      paths: [...data.paths, { node_a: gpsNode.node, node_b: anchor.node, meters }],
    }
  }, [data, gpsLocation, filter.origin])
  const routeOrigin = routingData !== data ? 'browser-gps' : filter.origin

  const nodesById = useMemo(() => {
    const map = new Map<string, CampusNode>()
    for (const node of routingData?.nodes ?? []) map.set(node.node, node)
    return map
  }, [routingData])

  const categories = useMemo(() => {
    if (!data) return []
    return Array.from(new Set(data.menu.map((item) => item.category))).sort((a, b) =>
      a.localeCompare(b, 'vi'),
    )
  }, [data])

  const menuByStore = useMemo(() => {
    const map = new Map<string, MenuItem[]>()
    if (!data) return map
    for (const item of data.menu) {
      const list = map.get(item.store) ?? []
      list.push(item)
      map.set(item.store, list)
    }
    return map
  }, [data])

  const result = useMemo(() => {
    if (!routingData) return null
    return rank(routingData, waitTable, { ...filter, origin: routeOrigin }, t, preordersByStore)
  }, [routingData, routeOrigin, waitTable, filter, t, preordersByStore])

  const unfilteredMap = mapAccess === 'all' || (selectedStoreId !== null && returnMapAccess === 'all')
  const mapResult = useMemo(() => {
    if (!unfilteredMap || !routingData) return result
    return rank(routingData, waitTable, {
      ...filter,
      origin: routeOrigin,
      query: '',
      maxVnd: null,
      category: null,
      maxDistanceM: null,
      maxWaitSec: null,
    }, t, preordersByStore)
  }, [unfilteredMap, routingData, routeOrigin, waitTable, result, filter, t, preordersByStore])
  const storeResult = selectedStoreId && returnMapAccess === 'all' ? mapResult : result

  const activityByStore = useMemo(() => {
    const activities = new Map<string, StoreActivity>()
    if (!data || !waitTable) return activities
    for (const store of data.stores) {
      const orders = preordersByStore.get(store.store)
      const load = orders ? { orders, lanes: store.lanes } : undefined
      const activity = estimateStoreActivity(waitTable, store.store, filter.now, load)
      if (activity) activities.set(store.store, activity)
    }
    return activities
  }, [data, waitTable, filter.now, preordersByStore])

  const outsideHours = waitTable ? isOutsideOperatingHours(waitTable, filter.now) : false

  const extraFilterCount =
    (filter.category !== null ? 1 : 0) +
    (filter.maxDistanceM !== null ? 1 : 0) +
    (filter.maxWaitSec !== null ? 1 : 0)

  const selectedStore = useMemo(() => {
    if (!data || !selectedStoreId) return null
    return data.stores.find((s) => s.store === selectedStoreId) ?? null
  }, [data, selectedStoreId])

  const selectedHit = useMemo(() => {
    if (!storeResult || !selectedStoreId) return null
    return storeResult.hits.find((h) => h.store.store === selectedStoreId) ?? null
  }, [storeResult, selectedStoreId])

  const selectedUnavailable = useMemo(() => {
    if (!storeResult || !selectedStoreId) return null
    return storeResult.unavailable.find((u) => u.store === selectedStoreId) ?? null
  }, [storeResult, selectedStoreId])

  const selectedFallback = useMemo(() => {
    if (!routingData || !selectedStore || selectedHit || selectedUnavailable) {
      return null
    }
    return {
      walk: route(routingData.paths, routeOrigin, selectedStore.node),
      trend10m: waitTable ? predictTrend10m(waitTable, selectedStore.store, filter.now, t) : null,
    }
  }, [routingData, routeOrigin, waitTable, selectedStore, selectedHit, selectedUnavailable, filter.now, t])

  const currentOriginNode = nodesById.get(filter.origin)
  const originDisplayLabel = currentOriginNode
    ? getOriginLabel(currentOriginNode)
    : filter.origin
  const gpsRoute = routeOrigin !== filter.origin
  const routeOriginLabel = gpsRoute ? t('Vị trí GPS', 'GPS location') : t(originDisplayLabel)
  const gpsRouteNote = gpsRoute ? t(
    `Đoạn từ GPS đến ${t(originDisplayLabel)} tính theo đường thẳng. Đường đi thực tế có thể dài hơn.`,
    `The GPS segment to ${t(originDisplayLabel)} uses straight-line distance. The actual walk may be longer.`,
  ) : null

  const nextClassNode = nodesById.get(deadline.options.nextClass)
  const nextClassDisplayLabel = nextClassNode
    ? getOriginLabel(nextClassNode)
    : deadline.options.nextClass

  const availableSec = deadline.startsAtMs === null ? null : (deadline.startsAtMs - filter.now.getTime()) / 1000
  const classStarted = availableSec !== null && availableSec <= 0
  const classIsTomorrow = availableSec !== null && !classStarted && nextClassStart(filter.now, deadline.options.period).tomorrow
  const draftIsTomorrow = deadlineDraft.period && nextClassStart(filter.now, deadlineDraft.period).tomorrow

  const deadlineResult = mapAccess ? mapResult : storeResult
  const deadlineByStore = useMemo(() => {
    const map = new Map<string, DeadlineResult>()
    if (availableSec === null || availableSec <= 0 || !data || !deadlineResult) return map
    const eatSec = Number(deadline.options.eatMin) * 60
    const bufferSec = Number(deadline.options.bufferMin) * 60
    for (const hit of deadlineResult.hits) {
      const back = route(data.paths, hit.store.node, deadline.options.nextClass)
      map.set(hit.store.store, evaluateDeadline(hit.timing, availableSec, eatSec, back, bufferSec, t))
    }
    return map
  }, [
    deadline.options,
    availableSec,
    data,
    deadlineResult,
    t,
  ])

  const selectedDeadline = selectedHit
    ? (deadlineByStore.get(selectedHit.store.store) ?? null)
    : null

  function toggleControl(control: DiscoveryControl) {
    if (openControl === control) {
      setOpenControl(null)
      return
    }
    if (control === 'filters') setFilterChanges({})
    else setDeadlineDraft(deadline.options)
    setOpenControl(control)
  }

  function openStoreDetails(storeId: string, fromMap: MapAccess | null = null) {
    if (!selectedStoreId) returnScrollRef.current = window.scrollY
    setReturnMapAccess(fromMap)
    setMapAccess(null)
    setSelectedStoreId(storeId)
    window.scrollTo({ top: 0 })
  }

  function handleBackToList() {
    setSelectedStoreId(null)
    setReturnMapAccess(null)
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: returnScrollRef.current })
      if (returnMapAccess) setMapAccess(returnMapAccess)
    })
  }

  function handleShowRouteOnMap(storeId: string) {
    setMapStoreId(storeId)
    setMapAccess('route')
  }

  function handleMapSearch(query: string) {
    setFilter((previous) => ({ ...previous, query }))
    setSelectedStoreId(null)
    setReturnMapAccess(null)
    setMapAccess(null)
    window.requestAnimationFrame(() => {
      const search = searchRef.current
      search?.focus()
      search?.setSelectionRange(query.length, query.length)
    })
  }

  function handleUseGps() {
    if (!data) return
    if (!window.isSecureContext) {
      setGpsStatus({
        kind: 'error',
        message: 'Mở trang bằng HTTPS để dùng GPS, hoặc chọn điểm xuất phát thủ công.',
      })
      return
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus({
        kind: 'error',
        message: 'Trình duyệt không hỗ trợ định vị GPS — hãy chọn điểm xuất phát thủ công.',
      })
      return
    }
    const reqId = ++gpsReqIdRef.current
    setGpsStatus({ kind: 'loading', message: 'Đang xác định vị trí GPS…' })
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (reqId !== gpsReqIdRef.current) return
        const matched = nearestOrigin(data.nodes, pos.coords.latitude, pos.coords.longitude, 1500)
        if (matched === null) {
          setGpsLocation(null)
          setGpsStatus({
            kind: 'error',
            message: 'Bạn đang ở ngoài khu vực Bách khoa — hãy chọn điểm xuất phát thủ công',
          })
          return
        }
        const matchedNode = data.nodes.find((n) => n.node === matched)
        setFilter((prev) => ({ ...prev, origin: matched }))
        setGpsLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setGpsStatus({
          kind: 'ok',
          message: null,
          matchedOrigin: matchedNode ? getOriginLabel(matchedNode) : matched,
        })
      },
      (err) => {
        if (reqId !== gpsReqIdRef.current) return
        setGpsLocation(null)
        const msg =
          err.code === 1
            ? 'Bạn đã từ chối quyền GPS — hãy chọn điểm xuất phát thủ công.'
            : 'Không thể lấy vị trí GPS — hãy chọn điểm xuất phát thủ công.'
        setGpsStatus({ kind: 'error', message: msg })
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 0 },
    )
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-width app-header-inner">
          <div className="app-brand">
            <img className="app-mark" src={hustLogo} width={183} height={275} alt="HUST" />
            <h1>Bách khoa Food Map</h1>
          </div>
          <div className="app-header-actions">
            <OrderHistory />
            <Settings />
          </div>
        </div>
      </header>

      <main className="app-width app-main">
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 shadow-xs">
            {t('Đang tải danh sách quán…', 'Loading food places…')}
          </div>
        )}

        {error && !loading && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            <p>{t('Chưa tải được danh sách quán. Vui lòng tải lại trang.', 'Food places could not be loaded. Please reload the page.')}</p>
          </div>
        )}

        {!loading && !error && data && result && (
          <>
            {!waitTable && (
              <p role="status" className="hours-notice text-sm">
                {forecastFailed
                  ? t('Tạm chưa có dự báo. Bạn vẫn có thể tìm quán và xem đường đi.', 'Forecasts are temporarily unavailable. You can still find places and walking routes.')
                  : t('Đang tải dự báo thời gian chờ…', 'Loading wait forecasts…')}
              </p>
            )}
            {gpsRouteNote && <p className="hours-notice text-sm">{gpsRouteNote}</p>}
            {selectedStore ? (
              <StoreDetails
                key={selectedStore.store}
                hit={selectedHit}
                unavailable={selectedUnavailable}
                fallbackWalk={selectedFallback?.walk ?? null}
                fallbackTrend10m={selectedFallback?.trend10m ?? null}
                store={selectedStore}
                activity={activityByStore.get(selectedStore.store)}
                menu={menuByStore.get(selectedStore.store) ?? []}
                orderMode={filter.orderMode}
                originLabel={routeOriginLabel}
                deadline={selectedDeadline}
                nextClassLabel={t(nextClassDisplayLabel)}
                backLabel={returnMapAccess ? t("Quay lại bản đồ") : t("Quay lại danh sách")}
                onBack={handleBackToList}
                onShowRoute={() => handleShowRouteOnMap(selectedStore.store)}
                onPreorder={!outsideHours && selectedUnavailable?.reason !== 'closed' &&
                  selectedUnavailable?.reason !== 'outside_hours' && selectedUnavailable?.reason !== 'sold_out'
                  ? (items, onPlaced) => setOrdering({ store: selectedStore, items, onPlaced })
                  : undefined}
              />
            ) : (
              <div className="discovery-layout">
                <section className="discovery-search" aria-labelledby="search-heading">
                  <h2 id="search-heading">{t("Tìm món quanh Bách khoa")}</h2>
                  <label className="search-field">
                    <span className="sr-only">{t("Tìm món hoặc quán")}</span>
                    <input
                      id="search-input"
                      ref={searchRef}
                      type="search"
                      placeholder={t("Tìm món hoặc quán")}
                      value={filter.query}
                      onChange={(e) => setFilter((prev) => ({ ...prev, query: e.target.value }))}
                    />
                  </label>
                </section>

                <aside className="discovery-controls" aria-label={t("Tùy chọn tìm quán")}>
                  <div className="control-panel location-panel">
                    <div className="min-w-0">
                      <label
                        htmlFor="origin-select"
                        className="field-label"
                      >
                        {t("Điểm xuất phát")}
                      </label>
                      <div className="location-field">
                        <select
                          id="origin-select"
                          aria-label={t("Điểm xuất phát")}
                          value={filter.origin}
                          onChange={(e) => {
                            gpsReqIdRef.current += 1
                            setGpsLocation(null)
                            setFilter((prev) => ({ ...prev, origin: e.target.value }))
                            setGpsStatus({ kind: 'idle', message: null })
                          }}
                          className="ui-field"
                        >
                          {origins.map((origin) => (
                            <option key={origin.node} value={origin.node}>
                              {t(getOriginLabel(origin))}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          data-testid="use-gps-btn"
                          disabled={gpsStatus.kind === 'loading'}
                          onClick={handleUseGps}
                          className="ui-button ui-button-secondary"
                        >
                          {gpsStatus.kind === 'loading' ? t("Đang tìm…") : t("Dùng GPS")}
                        </button>
                      </div>
                      {(gpsStatus.message || gpsStatus.matchedOrigin) && (
                        <p
                          role={gpsStatus.kind === 'error' ? 'alert' : 'status'}
                          data-testid="gps-status"
                          className={`mt-1 text-[11px] font-medium ${
                            gpsStatus.kind === 'error' ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          {gpsStatus.matchedOrigin
                            ? t(`Đã chọn điểm xuất phát gần bạn: ${t(gpsStatus.matchedOrigin)}.`, `Selected the nearest starting point: ${t(gpsStatus.matchedOrigin)}.`)
                            : t(gpsStatus.message ?? '')}
                        </p>
                      )}
                    </div>

                    <div className="budget-field">
                      <label htmlFor="budget-input" className="field-label">{t('Ngân sách (nghìn đồng)', 'Budget (thousand VND)')}</label>
                      <input
                        id="budget-input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        placeholder={t("Không giới hạn")}
                        value={filter.maxVnd === null ? '' : filter.maxVnd / 1000}
                        onChange={(e) => {
                          const raw = e.target.value.trim()
                          if (raw === '') {
                            setFilter((prev) => ({ ...prev, maxVnd: null }))
                            return
                          }
                          const parsed = Number(raw)
                          if (Number.isFinite(parsed)) {
                            setFilter((prev) => ({
                              ...prev,
                              maxVnd: Math.max(0, Math.round(parsed * 1000)),
                            }))
                          }
                        }}
                        className="ui-field tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="control-menu" role="group" aria-label={t("Công cụ tìm quán")}>
                    <button
                      ref={filterButton}
                      type="button"
                      className="ui-choice"
                      aria-expanded={openControl === 'filters'}
                      aria-controls="filter-options"
                      onClick={() => toggleControl('filters')}
                    >
                      <span>{t("Bộ lọc")}</span>
                      {extraFilterCount > 0 && <span className="control-summary">{t(`${extraFilterCount} đang bật`, `${extraFilterCount} active`)}</span>}
                    </button>
                    <button
                      ref={deadlineButton}
                      type="button"
                      className="ui-choice"
                      aria-expanded={openControl === 'deadline'}
                      aria-controls="deadline-options"
                      onClick={() => toggleControl('deadline')}
                    >
                      <span>{t('Kịp giờ học')}</span>
                      {deadline.startsAtMs !== null && (
                        <span className="control-summary">
                          {deadline.options.period}{classIsTomorrow && t(' · Ngày mai', ' · Tomorrow')}
                        </span>
                      )}
                    </button>
                  </div>

                  <form
                    id="filter-options"
                    className="control-panel"
                    aria-label={t("Bộ lọc và sắp xếp")}
                    hidden={openControl !== 'filters'}
                    onSubmit={(event) => {
                      event.preventDefault()
                      setFilter((previous) => ({ ...previous, ...filterChanges }))
                      setOpenControl(null)
                      filterButton.current?.focus()
                    }}
                  >
                    <div className="control-body">
                      <p className="field-label">{t("Ngân sách gồm phụ phí")}</p>
                      <div className="option-grid" role="group" aria-label={t("Chọn nhanh ngân sách")}>
                        {BUDGET_PRESETS.map((preset) => {
                          const active = filterDraft.maxVnd === preset.value
                          return (
                            <button
                              key={t(preset.label)}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setFilterChanges((prev) => ({ ...prev, maxVnd: preset.value }))
                              }
                              className="ui-choice"
                            >
                              {t(preset.label)}
                            </button>
                          )
                        })}
                      </div>
                      {/* Order mode preference + sort */}
                      <div className="filter-options">
                        <div
                          role="group"
                          aria-label={t("Ưu tiên xếp hạng")}
                          className="switch-control"
                        >
                          {(
                            [
                              { value: 'walk_in', label: t("Gọi tại quán") },
                              { value: 'pre_order', label: t("Đặt trước") },
                            ] as { value: OrderMode; label: string }[]
                          ).map((opt) => {
                            const active = filterDraft.orderMode === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setFilterChanges((prev) => ({ ...prev, orderMode: opt.value }))
                                }
                                className="ui-choice"
                              >
                                {t(opt.label)}
                              </button>
                            )
                          })}
                        </div>

                        <label className="block">
                          <span className="field-label">
                            {t("Sắp xếp")}
                          </span>
                          <select
                            aria-label={t("Sắp xếp theo")}
                            value={filterDraft.sortBy}
                            onChange={(e) =>
                              setFilterChanges((prev) => ({
                                ...prev,
                                sortBy: e.target.value as SortBy,
                              }))
                            }
                            className="ui-field"
                          >
                            <option value="fastest">{t("Nhanh nhất")}</option>
                            <option value="cheapest">{t("Rẻ nhất")}</option>
                            <option value="nearest">{t("Gần nhất")}</option>
                          </select>
                        </label>
                      </div>

                      <div className="filter-options">
                        <label className="block">
                          <span className="field-label">
                            {t("Loại món")}
                          </span>
                          <select
                            aria-label={t("Loại món")}
                            value={filterDraft.category ?? ''}
                            onChange={(e) =>
                              setFilterChanges((prev) => ({
                                ...prev,
                                category: e.target.value === '' ? null : e.target.value,
                              }))
                            }
                            className="ui-field"
                          >
                            <option value="">{t("Tất cả")}</option>
                            {categories.map((cat) => (
                              <option key={t(cat)} value={cat}>
                                {t(cat)}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block">
                          <span className="field-label">
                            {t("Khoảng cách tối đa")}
                          </span>
                          <select
                            aria-label={t("Khoảng cách tối đa")}
                            value={filterDraft.maxDistanceM ?? ''}
                            onChange={(e) =>
                              setFilterChanges((prev) => ({
                                ...prev,
                                maxDistanceM:
                                  e.target.value === '' ? null : Number(e.target.value),
                              }))
                            }
                            className="ui-field"
                          >
                            {DISTANCE_OPTIONS.map((opt) => (
                              <option key={t(opt.label)} value={opt.value}>
                                {t(opt.label)}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block">
                          <span className="field-label">
                            {t("Chờ tại quầy tối đa")}
                          </span>
                          <select
                            aria-label={t("Chờ tại quầy tối đa")}
                            value={filterDraft.maxWaitSec ?? ''}
                            onChange={(e) =>
                              setFilterChanges((prev) => ({
                                ...prev,
                                maxWaitSec:
                                  e.target.value === '' ? null : Number(e.target.value),
                              }))
                            }
                            className="ui-field"
                          >
                            {WAIT_OPTIONS.map((opt) => (
                              <option key={t(opt.label)} value={opt.value}>
                                {t(opt.label)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <button type="submit" className="ui-button ui-button-primary mt-3 w-full">
                        {t('Áp dụng bộ lọc', 'Apply filters')}
                      </button>
                    </div>
                  </form>

                  <form
                    id="deadline-options"
                    className="control-panel"
                    aria-label={t('Kịp giờ học')}
                    hidden={openControl !== 'deadline'}
                    onSubmit={(event) => {
                      event.preventDefault()
                      const now = new Date()
                      const startsAtMs = deadlineDraft.enabled
                        ? nextClassStart(now, deadlineDraft.period).startsAtMs
                        : null
                      setFilter((previous) => ({ ...previous, now }))
                      setDeadline({ options: deadlineDraft, startsAtMs })
                      setOpenControl(null)
                      deadlineButton.current?.focus()
                    }}
                  >
                    <div className="deadline-heading">
                      <span>{t('Tính giờ đến lớp', 'Check class arrival time')}</span>
                      <button
                        type="button"
                        data-testid="deadline-toggle"
                        aria-label={t('Tính giờ đến lớp', 'Check class arrival time')}
                        aria-pressed={deadlineDraft.enabled}
                        onClick={() => setDeadlineDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
                        className="ui-choice"
                      >
                        {deadlineDraft.enabled ? t("Đang bật") : t("Đang tắt")}
                      </button>
                    </div>
                    {deadlineDraft.enabled && (
                      <div className="control-body deadline-fields">
                        <label className="deadline-wide">
                          <span className="field-label">
                            {t("Giảng đường tiết sau")}
                          </span>
                          <select
                            aria-label={t("Giảng đường tiết tiếp theo")}
                            value={deadlineDraft.nextClass}
                            onChange={(e) =>
                              setDeadlineDraft((prev) => ({ ...prev, nextClass: e.target.value }))
                            }
                            className="ui-field"
                          >
                            {origins.map((origin) => (
                              <option key={origin.node} value={origin.node}>
                                {t(getOriginLabel(origin))}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="deadline-wide">
                          <span id="deadline-period-label" className="field-label">{t('Tiết tiếp theo', 'Next period')}</span>
                          <select
                            required
                            aria-labelledby="deadline-period-label"
                            value={deadlineDraft.period}
                            onChange={(event) => setDeadlineDraft((prev) => ({ ...prev, period: event.target.value }))}
                            className="ui-field"
                          >
                            <option value="" disabled>{t('Chọn tiết', 'Select a period')}</option>
                            <optgroup label={t('Buổi sáng', 'Morning')}>
                              {CLASS_PERIODS.morning.map((time, index) => (
                                <option key={time} value={time}>{t(`Tiết ${index + 1} · ${time}`, `Period ${index + 1} · ${time}`)}</option>
                              ))}
                            </optgroup>
                            <optgroup label={t('Buổi chiều', 'Afternoon')}>
                              {CLASS_PERIODS.afternoon.map((time, index) => (
                                <option key={time} value={time}>{t(`Tiết ${index + 1} · ${time}`, `Period ${index + 1} · ${time}`)}</option>
                              ))}
                            </optgroup>
                          </select>
                        </label>
                        <label className="block">
                          <span className="field-label">
                            {t("Ăn (phút)")}
                          </span>
                          <input
                            id="deadline-eat-min"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            aria-label={t("Thời gian ăn (phút)")}
                            value={deadlineDraft.eatMin}
                            onChange={(e) =>
                              setDeadlineDraft((prev) => ({
                                ...prev,
                                eatMin: e.target.value,
                              }))
                            }
                            className="ui-field tabular-nums"
                          />
                        </label>
                        <label className="block">
                          <span className="field-label">
                            {t("Dự phòng (phút)")}
                          </span>
                          <input
                            id="deadline-buffer-min"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            aria-label={t("Thời gian dự phòng (phút)")}
                            value={deadlineDraft.bufferMin}
                            onChange={(e) =>
                              setDeadlineDraft((prev) => ({
                                ...prev,
                                bufferMin: e.target.value,
                              }))
                            }
                            className="ui-field tabular-nums"
                          />
                        </label>
                        {draftIsTomorrow && (
                          <p className="deadline-wide control-caption" role="status">
                            {t('Tiết đã chọn bắt đầu vào ngày mai.', 'The selected period starts tomorrow.')}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="control-body">
                      <button type="submit" className="ui-button ui-button-primary w-full">
                        {t('Xác nhận', 'Confirm')}
                      </button>
                    </div>
                  </form>

                </aside>

                <div className="discovery-results">
                  <div className="results-toolbar">
                    <div className="results-meta">
                      <h2>{t('Kết quả', 'Results')}</h2>
                      <p>{formatVnDateClock(filter.now)} · {t('Giờ Việt Nam', 'Vietnam time')}</p>
                    </div>
                  </div>

                  {classStarted && (
                    <p role="status" className="hours-notice text-sm">
                      {t('Tiết bạn chọn đã bắt đầu.', 'Your selected period has started.')}
                    </p>
                  )}

                  {outsideHours && (
                    <p role="status" className="hours-notice text-sm">
                      {t('Hiện chưa có ước tính thời gian chờ.', 'Wait estimates are currently unavailable.')}
                    </p>
                  )}

                  {result.hits.length > 0 ? (
                    <div className="store-list">
                      {result.hits.map((hit) => {
                        const loadInfo = LOAD_META[hit.loadLevel]
                        const trendInfo = TREND_META[hit.trend10m.direction]
                        const pre = hit.timing.preOrder
                        const walkIn = hit.timing.walkIn

                        return (
                          <article
                            key={hit.store.store}
                            data-testid={`store-card-${hit.store.store}`}
                            className="store-card"
                          >
                            {/* Header row */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="store-title">{hit.store.name}</h3>
                                <p className="store-distance">
                                  {hit.store.address ?? t(hit.store.store_type)} · {hit.walk.meters} m (~
                                  {formatDuration(hit.walk.walkSec, t)})
                                </p>
                              </div>
                              <span
                                className="store-status"
                              >
                                {t(loadInfo.label)}
                              </span>
                            </div>

                            <StoreActivitySummary activity={activityByStore.get(hit.store.store)} />

                            {/* Matched item + price */}
                            <div className="store-item">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="min-w-0 text-sm font-semibold">
                                  {hit.item.name}
                                </span>
                                <span className="store-price">
                                  {formatVnd(hit.totalPriceVnd, t)}
                                </span>
                              </div>
                              {hit.item.required_vnd > 0 && (
                                <p className="mt-0.5 text-[11px] text-amber-800 tabular-nums">
                                  {t(
                                    `Giá gốc ${formatVnd(hit.item.price_vnd, t)} + ${formatVnd(hit.item.required_vnd, t)} phụ phí bắt buộc`,
                                    `${formatVnd(hit.item.price_vnd, t)} + ${formatVnd(hit.item.required_vnd, t)} required fee`,
                                  )}
                                </p>
                              )}
                            </div>

                            {/* Side-by-side comparison */}
                            <div className="forecast-grid">
                              {/* Pre-order block */}
                              <div
                                className="forecast-option"
                                data-priority={filter.orderMode === 'pre_order'}
                              >
                                <p className="forecast-label">
                                  {t('Đặt trước ngay · 1 phần', 'Pre-order now · 1 portion')}
                                </p>
                                <p className="forecast-time">
                                  {formatVnClock(pre.readyAtUtcSec)}
                                </p>
                                <p className="forecast-detail">
                                  {pre.leaveInSec <= 0
                                    ? t("Xuất phát ngay")
                                    : t(
                                        `Xuất phát sau ${formatDuration(pre.leaveInSec, t)} (${formatVnClock(pre.leaveAtUtcSec)})`,
                                        `Leave in ${formatDuration(pre.leaveInSec, t)} (${formatVnClock(pre.leaveAtUtcSec)})`,
                                      )}
                                </p>
                                <p className="forecast-detail forecast-caption">
                                  {pre.leaveInSec > 0
                                    ? t("Chờ nếu đi đúng giờ: 0 phút")
                                    : t("Chờ quầy: 0 phút")}
                                </p>
                              </div>

                              {/* Walk-in block */}
                              <div
                                className="forecast-option"
                                data-priority={filter.orderMode === 'walk_in'}
                              >
                                <p className="forecast-label">
                                  {t('Gọi tại quán · 1 phần', 'Order at the shop · 1 portion')}
                                </p>
                                <p className="forecast-time">
                                  {formatVnClock(walkIn.readyAtUtcSec)}
                                </p>
                                <p className="forecast-detail tabular-nums">
                                  {t('Đi bộ', 'Walk')} {formatDurationCompact(hit.timing.walkSec, t)} ·{' '}
                                  {t('Chờ tại quầy', 'Counter wait')} {formatDurationCompact(walkIn.waitAtStoreSec, t)}
                                </p>
                                <p className="forecast-detail forecast-caption">
                                  {t("Tổng:", "Total:")} {formatDuration(walkIn.totalSec, t)}
                                </p>
                              </div>
                            </div>

                            {/* Comparison reason */}
                            {hit.comparisonReason && (
                              <p className="store-reason">
                                {hit.comparisonReason}
                              </p>
                            )}

                            {/* Class deadline badge */}
                            {deadlineByStore.has(hit.store.store) && (() => {
                              const dl = deadlineByStore.get(hit.store.store)!
                              return (
                                <div
                                  data-testid={`deadline-badge-${hit.store.store}`}
                                  className="deadline-verdicts"
                                >
                                  <span
                                    className="deadline-verdict"
                                  >
                                    {t("Đặt trước")}: {dl.preOrder.label}
                                  </span>
                                  <span
                                    className="deadline-verdict"
                                  >
                                    {t("Gọi tại quán")}: {dl.walkIn.label}
                                  </span>
                                </div>
                              )
                            })()}

                            {/* Bottom row: 10m trend + route/details CTAs */}
                            <div className="store-footer">
                              <span
                                className="store-trend"
                              >
                                <span aria-hidden="true">{trendInfo.icon}</span>
                                <span>{hit.trend10m.label}</span>
                              </span>
                              <div className="store-actions">
                                <button
                                  type="button"
                                  onClick={() => handleShowRouteOnMap(hit.store.store)}
                                  className="ui-button ui-button-secondary"
                                >
                                  {t("Bản đồ")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openStoreDetails(hit.store.store)}
                                  className="ui-button ui-button-secondary"
                                >
                                  {t("Chi tiết & thực đơn")}
                                </button>
                                <button
                                  type="button"
                                  className="ui-button ui-button-primary store-order-action"
                                  onClick={() => setOrdering({ store: hit.store, items: [hit.item] })}
                                >
                                  {t('Đặt trước')}
                                </button>
                              </div>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  ) : !outsideHours && (waitTable || !result.unavailable.some((entry) => entry.reason === 'missing_snapshot')) ? (
                    <section
                      data-testid="empty-state"
                      className="surface-panel"
                    >
                      <h3 className="text-base font-bold text-slate-900">
                        {t("Không có quán nào khớp bộ lọc hiện tại")}
                      </h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
                        {result.emptyReasons.map((reason, idx) => (
                          <li key={`${reason.code}-${idx}`}>{reason.message}</li>
                        ))}
                      </ul>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {filter.maxVnd !== null && (
                          <button
                            type="button"
                            onClick={() => setFilter((prev) => ({ ...prev, maxVnd: null }))}
                            className="ui-button ui-button-secondary"
                          >
                            {t("Bỏ giới hạn ngân sách")}
                          </button>
                        )}
                        {filter.maxVnd !== null && filter.maxVnd < 35000 && (
                          <button
                            type="button"
                            onClick={() => setFilter((prev) => ({ ...prev, maxVnd: 35000 }))}
                            className="ui-button ui-button-secondary"
                          >
                            {t("Nới ngân sách lên 35.000đ")}
                          </button>
                        )}
                        {filter.query.trim() !== '' && (
                          <button
                            type="button"
                            onClick={() => setFilter((prev) => ({ ...prev, query: '' }))}
                            className="ui-button ui-button-secondary"
                          >
                            {t("Xóa từ khóa tìm kiếm")}
                          </button>
                        )}
                        {filter.category !== null && (
                          <button
                            type="button"
                            onClick={() => setFilter((prev) => ({ ...prev, category: null }))}
                            className="ui-button ui-button-secondary"
                          >
                            {t("Hiện tất cả loại món")}
                          </button>
                        )}
                        {filter.maxDistanceM !== null && (
                          <button
                            type="button"
                            onClick={() =>
                              setFilter((prev) => ({ ...prev, maxDistanceM: null }))
                            }
                            className="ui-button ui-button-secondary"
                          >
                            {t("Bỏ giới hạn khoảng cách")}
                          </button>
                        )}
                        {filter.maxWaitSec !== null && (
                          <button
                            type="button"
                            onClick={() =>
                              setFilter((prev) => ({ ...prev, maxWaitSec: null }))
                            }
                            className="ui-button ui-button-secondary"
                          >
                            {t("Bỏ giới hạn thời gian chờ")}
                          </button>
                        )}
                      </div>
                    </section>
                  ) : null}

                  {/* Unavailable stores distinguishing sold_out vs closed vs over_budget etc. */}
                  {result.unavailable.length > 0 && (
                    <section
                      data-testid="unavailable-section"
                      aria-label={waitTable && !outsideHours
                        ? t('Các quán tạm chưa khả dụng')
                        : t('Địa điểm quanh Bách khoa', 'Places near Bách khoa')}
                      className="surface-panel"
                    >
                      <h3 className="text-sm font-bold">
                        {outsideHours || !waitTable
                          ? t('Địa điểm quanh Bách khoa', 'Places near Bách khoa')
                          : t("Chưa khả dụng", "Unavailable")} ({result.unavailable.length})
                      </h3>
                      <ul className="mt-2 divide-y divide-slate-100">
                        {result.unavailable.map((u) => {
                          const meta = UNAVAILABLE_META[u.reason]
                          return (
                            <li
                              key={u.store}
                              className="flex flex-wrap items-start justify-between gap-2 py-2 first:pt-0 last:pb-0"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-slate-800">
                                    {u.name}
                                  </span>
                                  {!outsideHours && (
                                    <span className="store-status">
                                      {u.reason === 'outside_hours' ? t('Ngoài giờ dự báo', 'Outside forecast hours') : t(meta.badge)}
                                    </span>
                                  )}
                                </div>
                                {u.address && <p className="store-distance">{u.address}</p>}
                                {!waitTable && u.walk && (
                                  <p className="store-distance">{u.walk.meters} m · ~{formatDuration(u.walk.walkSec, t)}</p>
                                )}
                                {!outsideHours && u.detail && (
                                  <p className="mt-0.5 text-xs text-slate-600">{u.detail}</p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => openStoreDetails(u.store)}
                                className="ui-button ui-button-secondary"
                              >
                                {t("Xem quán")}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {!selectedStore && data && result && (
        <button
          type="button"
          className="map-launcher"
          aria-label={t('Mở bản đồ tất cả quán', 'Open map of all places')}
          title={t('Bản đồ')}
          aria-haspopup="dialog"
          onClick={() => {
            setMapStoreId(null)
            setMapAccess('all')
          }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
          </svg>
        </button>
      )}

      {ordering && (
        <PreorderDialog
          store={ordering.store}
          items={menuByStore.get(ordering.store.store) ?? ordering.items}
          initialItems={ordering.items}
          classTrip={deadline.startsAtMs === null ? undefined : {
            startsAtMs: deadline.startsAtMs,
            nowMs: filter.now.getTime(),
            walk: routingData ? route(routingData.paths, routeOrigin, ordering.store.node) : null,
            back: data ? route(data.paths, ordering.store.node, deadline.options.nextClass) : null,
            eatSec: Number(deadline.options.eatMin) * 60,
            bufferSec: Number(deadline.options.bufferMin) * 60,
            routeNote: gpsRouteNote,
          }}
          onPlaced={ordering.onPlaced}
          onClose={() => setOrdering(null)}
        />
      )}

      {mapAccess && routingData && mapResult && (
        <MapDialog query={filter.query} onSearch={handleMapSearch} onClose={() => setMapAccess(null)}>
          <MapView
            data={routingData}
            nodesById={nodesById}
            origin={routeOrigin}
            originLabel={routeOriginLabel}
            gpsRouteNote={gpsRouteNote}
            result={mapResult}
            activityByStore={activityByStore}
            selectedStoreId={mapStoreId}
            deadlineByStore={deadlineByStore}
            nextClassLabel={t(nextClassDisplayLabel)}
            onSelectStore={setMapStoreId}
            onOpenDetails={(storeId) => openStoreDetails(storeId, mapAccess)}
          />
        </MapDialog>
      )}
    </div>
  )
}
