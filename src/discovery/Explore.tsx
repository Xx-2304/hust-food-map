import { useEffect, useMemo, useRef, useState } from 'react'
import { MapView } from '../map/MapView'
import { nearestOrigin, route } from '../map/route'
import {
  evaluateDeadline,
  type DeadlineResult,
} from './deadline'
import { predictTrend10m } from './predict'
import {
  BUDGET_PRESETS,
  DEMO_TIMESTAMPS,
  DISTANCE_OPTIONS,
  LOAD_META,
  SCENARIO_OPTIONS,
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
import { StoreDetails } from './StoreDetails'
import type {
  CampusNode,
  DiscoveryDataset,
  Filter,
  MenuItem,
  OrderMode,
  SortBy,
  WaitTable,
} from './types'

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

function parseDeadlineInt(raw: string, min: number): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed < min) return null
  return Math.round(parsed)
}

export function Explore() {
  const [data, setData] = useState<DiscoveryDataset | null>(null)
  const [waitTable, setWaitTable] = useState<WaitTable | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [filter, setFilter] = useState<Filter>(createInitialFilter)
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list')
  const [returnView, setReturnView] = useState<'list' | 'map'>('list')
  const [mapStoreId, setMapStoreId] = useState<string | null>(null)
  const gpsReqIdRef = useRef(0)
  const [gpsStatus, setGpsStatus] = useState<{
    kind: 'idle' | 'loading' | 'ok' | 'error'
    message: string | null
  }>({ kind: 'idle', message: null })

  useEffect(() => {
    return () => {
      gpsReqIdRef.current += 1
    }
  }, [])
  const [deadline, setDeadline] = useState<{ enabled: boolean; nextClass: string }>({
    enabled: false,
    nextClass: 'D3',
  })
  const [deadlineDraft, setDeadlineDraft] = useState<{
    availableMin: string
    eatMin: string
    bufferMin: string
  }>({
    availableMin: '20',
    eatMin: '10',
    bufferMin: '2',
  })

  useEffect(() => {
    let active = true
    Promise.all([
      fetch('/data/discovery.json').then((res) => {
        if (!res.ok) throw new Error(`Không tải được danh mục quán (${res.status})`)
        return res.json() as Promise<DiscoveryDataset>
      }),
      fetch('/data/wait.json').then((res) => {
        if (!res.ok) throw new Error(`Không tải được bảng dự báo (${res.status})`)
        return res.json() as Promise<WaitTable>
      }),
    ])
      .then(([discoveryData, waitData]) => {
        if (!active) return
        setData(discoveryData)
        setWaitTable(waitData)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu không xác định')
        setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  // Keep live clock updated every 30s only when in live mode.
  useEffect(() => {
    if (filter.mode !== 'live') return
    const timer = window.setInterval(() => {
      setFilter((prev) => (prev.mode === 'live' ? { ...prev, now: new Date() } : prev))
    }, 30000)
    return () => window.clearInterval(timer)
  }, [filter.mode])

  const origins = useMemo(() => {
    if (!data) return []
    return data.nodes.filter((n) => n.kind === 'CLASSROOM' || n.kind === 'GATE')
  }, [data])

  const nodesById = useMemo(() => {
    const map = new Map<string, CampusNode>()
    if (!data) return map
    for (const node of data.nodes) map.set(node.node, node)
    return map
  }, [data])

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

  const soldOutIds = useMemo(() => {
    const set = new Set<string>()
    if (!data || filter.mode !== 'demo') return set
    for (const s of data.sold_out) {
      if (s.run === filter.run) set.add(s.item)
    }
    return set
  }, [data, filter.mode, filter.run])

  const result = useMemo(() => {
    if (!data || !waitTable) return null
    return rank(data, waitTable, filter)
  }, [data, waitTable, filter])

  const outsideHoursLive = useMemo(() => {
    if (!waitTable || filter.mode !== 'live') return false
    return isOutsideOperatingHours(waitTable, filter.now)
  }, [waitTable, filter.mode, filter.now])

  const activeScenario = useMemo(
    () => SCENARIO_OPTIONS.find((s) => s.run === filter.run) ?? SCENARIO_OPTIONS[0],
    [filter.run],
  )

  const activeTimestampLabel = useMemo(
    () =>
      DEMO_TIMESTAMPS.find((t) => t.asOfSec === filter.asOfSec)?.label ??
      `${Math.round(filter.asOfSec / 60)}p`,
    [filter.asOfSec],
  )

  const extraFilterCount =
    (filter.category !== null ? 1 : 0) +
    (filter.maxDistanceM !== null ? 1 : 0) +
    (filter.maxWaitSec !== null ? 1 : 0)

  const selectedStore = useMemo(() => {
    if (!data || !selectedStoreId) return null
    return data.stores.find((s) => s.store === selectedStoreId) ?? null
  }, [data, selectedStoreId])

  const selectedHit = useMemo(() => {
    if (!result || !selectedStoreId) return null
    return result.hits.find((h) => h.store.store === selectedStoreId) ?? null
  }, [result, selectedStoreId])

  const selectedUnavailable = useMemo(() => {
    if (!result || !selectedStoreId) return null
    return result.unavailable.find((u) => u.store === selectedStoreId) ?? null
  }, [result, selectedStoreId])

  const selectedFallback = useMemo(() => {
    if (!data || !waitTable || !selectedStore || selectedHit || selectedUnavailable) {
      return null
    }
    const runInfo = data.runs.find((r) => r.run === filter.run)
    const runStartUtc = runInfo ? runInfo.start_utc : Math.floor(filter.now.getTime() / 1000)
    const asOfUtcSec =
      filter.mode === 'demo'
        ? runStartUtc + filter.asOfSec
        : Math.floor(filter.now.getTime() / 1000)
    const effectiveNow = filter.mode === 'demo' ? new Date(asOfUtcSec * 1000) : filter.now
    const isDemoClosed =
      filter.mode === 'demo' &&
      data.conditions.some(
        (c) => c.run === filter.run && c.store === selectedStore.store && c.is_open === 0,
      )
    const isClosed = isDemoClosed || (filter.mode === 'live' && outsideHoursLive)
    const walk = route(data.paths, filter.origin, selectedStore.node)
    const trend10m = isDemoClosed
      ? ({ direction: 'closed', deltaSec: 0, label: 'Quán tạm đóng' } as const)
      : isClosed
        ? ({ direction: 'closed', deltaSec: 0, label: 'Sắp đóng cửa / Ngoài giờ bán' } as const)
        : predictTrend10m(waitTable, selectedStore.store, effectiveNow)

    return {
      walk,
      trend10m,
      filteredOut: !isClosed,
    }
  }, [
    data,
    waitTable,
    selectedStore,
    selectedHit,
    selectedUnavailable,
    filter.run,
    filter.mode,
    filter.asOfSec,
    filter.now,
    filter.origin,
    outsideHoursLive,
  ])

  const currentOriginNode = nodesById.get(filter.origin)
  const originDisplayLabel = currentOriginNode
    ? getOriginLabel(currentOriginNode)
    : filter.origin

  const nextClassNode = nodesById.get(deadline.nextClass)
  const nextClassDisplayLabel = nextClassNode
    ? getOriginLabel(nextClassNode)
    : deadline.nextClass

  const parsedAvailableMin = parseDeadlineInt(deadlineDraft.availableMin, 1)
  const parsedEatMin = parseDeadlineInt(deadlineDraft.eatMin, 0) ?? 0
  const parsedBufferMin = parseDeadlineInt(deadlineDraft.bufferMin, 0) ?? 0
  const isDeadlineAvailableValid = parsedAvailableMin !== null

  const deadlineByStore = useMemo(() => {
    const map = new Map<string, DeadlineResult>()
    if (!deadline.enabled || parsedAvailableMin === null || !data || !result) return map
    const availableSec = parsedAvailableMin * 60
    const eatSec = parsedEatMin * 60
    const bufferSec = parsedBufferMin * 60
    for (const hit of result.hits) {
      const back = route(data.paths, hit.store.node, deadline.nextClass)
      map.set(hit.store.store, evaluateDeadline(hit.timing, availableSec, eatSec, back, bufferSec))
    }
    return map
  }, [
    deadline.enabled,
    deadline.nextClass,
    parsedAvailableMin,
    parsedEatMin,
    parsedBufferMin,
    data,
    result,
  ])

  const selectedDeadline = selectedHit
    ? (deadlineByStore.get(selectedHit.store.store) ?? null)
    : null

  function switchToLive() {
    setFilter((prev) => ({ ...prev, mode: 'live', now: new Date() }))
  }

  function switchToDemo(run: string, asOfSec?: number) {
    setFilter((prev) => ({
      ...prev,
      mode: 'demo',
      run,
      asOfSec: asOfSec ?? prev.asOfSec,
    }))
  }

  function openStoreDetails(storeId: string, fromView: 'list' | 'map' = viewMode) {
    setReturnView(fromView)
    setSelectedStoreId(storeId)
    window.scrollTo({ top: 0 })
  }

  function handleBackToList() {
    setSelectedStoreId(null)
    setViewMode(returnView)
  }

  function handleShowRouteOnMap(storeId: string) {
    setSelectedStoreId(null)
    setMapStoreId(storeId)
    setViewMode('map')
    window.scrollTo({ top: 0 })
  }

  function handleUseGps() {
    if (!data) return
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
          setGpsStatus({
            kind: 'error',
            message: 'Bạn đang ở ngoài khu vực Bách khoa — hãy chọn điểm xuất phát thủ công',
          })
          return
        }
        const matchedNode = data.nodes.find((n) => n.node === matched)
        setFilter((prev) => ({ ...prev, origin: matched }))
        setGpsStatus({
          kind: 'ok',
          message: `Đã chọn điểm xuất phát gần bạn: ${matchedNode ? getOriginLabel(matchedNode) : matched}.`,
        })
      },
      (err) => {
        if (reqId !== gpsReqIdRef.current) return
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
    <div className="min-h-screen bg-[#f4f5f7] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-4xl px-3 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-700 text-xs font-extrabold text-white"
                >
                  BK
                </span>
                <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">
                  Bách khoa Food Map
                </h1>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                So sánh Đặt trước &amp; Đến quán mới gọi · Xu hướng 10 phút tới
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium tabular-nums text-slate-700">
              {filter.mode === 'live'
                ? `${formatVnDateClock(filter.now)} VN`
                : `${activeTimestampLabel} Demo`}
            </span>
          </div>

          <div
            role="note"
            className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-xs font-medium text-amber-950"
          >
            Dữ liệu quán &amp; dự báo là giả lập · Bản đồ nền OpenStreetMap
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-3 py-3 sm:px-5 sm:py-5">
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 shadow-xs">
            Đang tải dữ liệu quán ăn và mô hình dự báo…
          </div>
        )}

        {error && !loading && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            <p className="font-semibold">Không thể tải dữ liệu</p>
            <p className="mt-1 text-xs">{error}</p>
          </div>
        )}

        {!loading && !error && data && waitTable && result && (
          <>
            {selectedStore ? (
              <StoreDetails
                hit={selectedHit}
                unavailable={selectedUnavailable}
                filteredOut={selectedFallback?.filteredOut ?? false}
                fallbackWalk={selectedFallback?.walk ?? null}
                fallbackTrend10m={selectedFallback?.trend10m ?? null}
                store={selectedStore}
                menu={menuByStore.get(selectedStore.store) ?? []}
                mode={filter.mode}
                orderMode={filter.orderMode}
                originLabel={originDisplayLabel}
                nodesById={nodesById}
                soldOutIds={soldOutIds}
                deadline={selectedDeadline}
                nextClassLabel={nextClassDisplayLabel}
                backLabel={returnView === 'map' ? 'Quay lại bản đồ' : 'Quay lại danh sách'}
                onBack={handleBackToList}
                onShowRoute={() => handleShowRouteOnMap(selectedStore.store)}
              />
            ) : (
              <div className="space-y-3">
                {/* Operating hours banner in live mode */}
                {outsideHoursLive && (
                  <section
                    role="status"
                    className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-red-950 shadow-xs"
                  >
                    <p className="text-sm font-semibold">
                      Ngoài giờ phục vụ (07:00–18:00 giờ Việt Nam)
                    </p>
                    <p className="mt-1 text-xs text-red-900">
                      Hiện là {formatVnDateClock(filter.now)}. Dự báo trực tiếp chỉ hoạt động
                      trong khung 07:00–18:00 — bạn có thể xem thử kịch bản ca trưa để trải
                      nghiệm đầy đủ.
                    </p>
                    <button
                      type="button"
                      onClick={() => switchToDemo('quiet', 0)}
                      className="mt-2.5 inline-flex items-center rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-red-800 active:bg-red-900"
                    >
                      Xem thử ca trưa 11:30
                    </button>
                  </section>
                )}

                {/* Compact scenario switcher */}
                <section
                  aria-label="Kịch bản demo"
                  data-testid="scenario-switcher"
                  className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">Chế độ dữ liệu</span>
                    <span className="text-[11px] text-slate-500">
                      {filter.mode === 'live'
                        ? `Trực tiếp · ${formatVnDateClock(filter.now)}`
                        : `${activeScenario.description} · ${activeTimestampLabel}`}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      data-testid="scenario-live"
                      aria-pressed={filter.mode === 'live'}
                      onClick={switchToLive}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                        filter.mode === 'live'
                          ? 'border-red-700 bg-red-700 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Hiện tại
                    </button>
                    {SCENARIO_OPTIONS.map((scenario) => {
                      const active = filter.mode === 'demo' && filter.run === scenario.run
                      return (
                        <button
                          key={scenario.run}
                          type="button"
                          data-testid={`scenario-${scenario.run}`}
                          aria-pressed={active}
                          onClick={() => switchToDemo(scenario.run)}
                          className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? 'border-red-700 bg-red-700 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {scenario.label}{' '}
                          <span
                            className={`font-mono text-[10px] ${
                              active ? 'text-red-100' : 'text-slate-400'
                            }`}
                          >
                            {scenario.run}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {filter.mode === 'demo' && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                      <span className="mr-1 text-[11px] font-medium text-slate-500">
                        Mốc demo:
                      </span>
                      {DEMO_TIMESTAMPS.map((ts) => {
                        const active = filter.asOfSec === ts.asOfSec
                        return (
                          <button
                            key={ts.asOfSec}
                            type="button"
                            data-testid={`time-${ts.asOfSec}`}
                            aria-pressed={active}
                            onClick={() =>
                              setFilter((prev) => ({
                                ...prev,
                                mode: 'demo',
                                asOfSec: ts.asOfSec,
                              }))
                            }
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                              active
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {ts.label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </section>

                {/* Filter controls */}
                <section
                  aria-label="Bộ lọc tìm quán"
                  className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs"
                >
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label
                        htmlFor="origin-select"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Điểm xuất phát
                      </label>
                      <div className="flex items-center gap-1.5">
                        <select
                          id="origin-select"
                          aria-label="Điểm xuất phát"
                          value={filter.origin}
                          onChange={(e) => {
                            gpsReqIdRef.current += 1
                            setFilter((prev) => ({ ...prev, origin: e.target.value }))
                            setGpsStatus({ kind: 'idle', message: null })
                          }}
                          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100"
                        >
                          {origins.map((origin) => (
                            <option key={origin.node} value={origin.node}>
                              {getOriginLabel(origin)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          data-testid="use-gps-btn"
                          disabled={gpsStatus.kind === 'loading'}
                          onClick={handleUseGps}
                          className="shrink-0 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-60"
                        >
                          {gpsStatus.kind === 'loading' ? 'Đang tìm…' : 'Dùng GPS'}
                        </button>
                      </div>
                      {gpsStatus.message && (
                        <p
                          role={gpsStatus.kind === 'error' ? 'alert' : 'status'}
                          data-testid="gps-status"
                          className={`mt-1 text-[11px] font-medium ${
                            gpsStatus.kind === 'error' ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          {gpsStatus.message}
                        </p>
                      )}
                    </div>

                    <label className="block min-w-0">
                      <span className="mb-1 block text-xs font-semibold text-slate-700">
                        Tìm món hoặc quán
                      </span>
                      <input
                        id="search-input"
                        type="search"
                        aria-label="Tìm món hoặc quán"
                        placeholder="Tìm món hoặc quán (vd: com ga)..."
                        value={filter.query}
                        onChange={(e) =>
                          setFilter((prev) => ({ ...prev, query: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100"
                      />
                    </label>
                  </div>

                  {/* Budget presets + custom input */}
                  <div className="mt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="budget-input"
                        className="text-xs font-semibold text-slate-700"
                      >
                        Ngân sách tối đa (VND)
                      </label>
                      <span className="text-[11px] tabular-nums text-slate-500">
                        {filter.maxVnd !== null
                          ? `≤ ${formatVnd(filter.maxVnd)} (gồm phụ phí)`
                          : 'Không giới hạn'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {BUDGET_PRESETS.map((preset) => {
                        const active = filter.maxVnd === preset.value
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setFilter((prev) => ({ ...prev, maxVnd: preset.value }))
                            }
                            className={`rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums transition ${
                              active
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        )
                      })}
                      <input
                        id="budget-input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1000}
                        aria-label="Ngân sách tối đa (VND)"
                        placeholder="Nhập VND..."
                        value={filter.maxVnd ?? ''}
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
                              maxVnd: Math.max(0, Math.round(parsed)),
                            }))
                          }
                        }}
                        className="w-28 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100"
                      />
                    </div>
                  </div>

                  {/* Order mode preference + sort */}
                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                    <div
                      role="group"
                      aria-label="Ưu tiên xếp hạng"
                      className="grid grid-cols-2 rounded-xl bg-slate-100 p-1"
                    >
                      {(
                        [
                          { value: 'walk_in', label: 'Đến quán mới gọi' },
                          { value: 'pre_order', label: 'Đặt trước' },
                        ] as { value: OrderMode; label: string }[]
                      ).map((opt) => {
                        const active = filter.orderMode === opt.value
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setFilter((prev) => ({ ...prev, orderMode: opt.value }))
                            }
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                              active
                                ? 'bg-white text-red-700 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>

                    <label className="flex items-center gap-2 sm:justify-end">
                      <span className="shrink-0 text-xs font-semibold text-slate-700">
                        Sắp xếp
                      </span>
                      <select
                        aria-label="Sắp xếp theo"
                        value={filter.sortBy}
                        onChange={(e) =>
                          setFilter((prev) => ({
                            ...prev,
                            sortBy: e.target.value as SortBy,
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100 sm:w-auto"
                      >
                        <option value="fastest">Nhanh nhất</option>
                        <option value="cheapest">Rẻ nhất</option>
                        <option value="nearest">Gần nhất</option>
                      </select>
                    </label>
                  </div>

                  {/* Next class deadline checker */}
                  <div className="mt-2.5 border-t border-slate-100 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        data-testid="deadline-toggle"
                        aria-pressed={deadline.enabled}
                        onClick={() =>
                          setDeadline((prev) => ({ ...prev, enabled: !prev.enabled }))
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                          deadline.enabled
                            ? 'border-red-700 bg-red-700 text-white'
                            : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>Tiết học tiếp theo</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                            deadline.enabled
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {deadline.enabled ? 'Đang bật' : 'Tắt'}
                        </span>
                      </button>
                      {deadline.enabled && (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {isDeadlineAvailableValid
                            ? `Về ${nextClassDisplayLabel} trong ${parsedAvailableMin}p`
                            : 'Nhập số phút còn lại hợp lệ (≥ 1 phút)'}
                        </span>
                      )}
                    </div>

                    {deadline.enabled && (
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                            Giảng đường tiết sau
                          </span>
                          <select
                            aria-label="Giảng đường tiết tiếp theo"
                            value={deadline.nextClass}
                            onChange={(e) =>
                              setDeadline((prev) => ({ ...prev, nextClass: e.target.value }))
                            }
                            className="w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                          >
                            {origins.map((origin) => (
                              <option key={origin.node} value={origin.node}>
                                {getOriginLabel(origin)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                            Còn (phút)
                          </span>
                          <input
                            id="deadline-available-min"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            aria-label="Số phút còn lại"
                            aria-invalid={!isDeadlineAvailableValid}
                            value={deadlineDraft.availableMin}
                            onChange={(e) =>
                              setDeadlineDraft((prev) => ({
                                ...prev,
                                availableMin: e.target.value,
                              }))
                            }
                            className={`w-full rounded-xl border bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900 ${
                              isDeadlineAvailableValid ? 'border-slate-300' : 'border-rose-400'
                            }`}
                          />
                          {!isDeadlineAvailableValid && (
                            <span
                              role="alert"
                              data-testid="deadline-available-hint"
                              className="mt-1 block text-[11px] font-medium text-rose-700"
                            >
                              Nhập ít nhất 1 phút
                            </span>
                          )}
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                            Ăn (phút)
                          </span>
                          <input
                            id="deadline-eat-min"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            aria-label="Thời gian ăn (phút)"
                            value={deadlineDraft.eatMin}
                            onChange={(e) =>
                              setDeadlineDraft((prev) => ({
                                ...prev,
                                eatMin: e.target.value,
                              }))
                            }
                            className="w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                            Dự phòng (phút)
                          </span>
                          <input
                            id="deadline-buffer-min"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            aria-label="Thời gian dự phòng (phút)"
                            value={deadlineDraft.bufferMin}
                            onChange={(e) =>
                              setDeadlineDraft((prev) => ({
                                ...prev,
                                bufferMin: e.target.value,
                              }))
                            }
                            className="w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Additional filters collapsed by default for clean 360px layout */}
                  <details className="mt-2.5 border-t border-slate-100 pt-2">
                    <summary className="flex cursor-pointer select-none items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900">
                      <span>Bộ lọc thêm (loại món, khoảng cách, chờ)</span>
                      {extraFilterCount > 0 && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                          {extraFilterCount} đang bật
                        </span>
                      )}
                    </summary>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">
                          Loại món
                        </span>
                        <select
                          aria-label="Loại món"
                          value={filter.category ?? ''}
                          onChange={(e) =>
                            setFilter((prev) => ({
                              ...prev,
                              category: e.target.value === '' ? null : e.target.value,
                            }))
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          <option value="">Tất cả</option>
                          {categories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">
                          Khoảng cách tối đa
                        </span>
                        <select
                          aria-label="Khoảng cách tối đa"
                          value={filter.maxDistanceM ?? ''}
                          onChange={(e) =>
                            setFilter((prev) => ({
                              ...prev,
                              maxDistanceM:
                                e.target.value === '' ? null : Number(e.target.value),
                            }))
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          {DISTANCE_OPTIONS.map((opt) => (
                            <option key={opt.label} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">
                          Chờ tại quầy tối đa
                        </span>
                        <select
                          aria-label="Chờ tại quầy tối đa"
                          value={filter.maxWaitSec ?? ''}
                          onChange={(e) =>
                            setFilter((prev) => ({
                              ...prev,
                              maxWaitSec:
                                e.target.value === '' ? null : Number(e.target.value),
                            }))
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          {WAIT_OPTIONS.map((opt) => (
                            <option key={opt.label} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </details>
                </section>

                {/* View mode toggle + Results header */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-slate-600">
                  <p>
                    Tìm thấy{' '}
                    <strong className="font-bold tabular-nums text-slate-900">
                      {result.hits.length}
                    </strong>{' '}
                    quán phù hợp từ <strong className="text-slate-800">{originDisplayLabel}</strong>
                  </p>
                  <div
                    role="group"
                    aria-label="Chế độ hiển thị"
                    className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5"
                  >
                    <button
                      type="button"
                      data-testid="view-list"
                      aria-pressed={viewMode === 'list'}
                      onClick={() => setViewMode('list')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        viewMode === 'list'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Danh sách
                    </button>
                    <button
                      type="button"
                      data-testid="view-map"
                      aria-pressed={viewMode === 'map'}
                      onClick={() => setViewMode('map')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        viewMode === 'map'
                          ? 'bg-white text-red-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Bản đồ
                    </button>
                  </div>
                </div>

                {viewMode === 'map' ? (
                  <MapView
                    data={data}
                    nodesById={nodesById}
                    origin={filter.origin}
                    originLabel={originDisplayLabel}
                    result={result}
                    selectedStoreId={mapStoreId}
                    deadlineByStore={
                      deadline.enabled && isDeadlineAvailableValid ? deadlineByStore : undefined
                    }
                    nextClassLabel={nextClassDisplayLabel}
                    onSelectStore={setMapStoreId}
                    onOpenDetails={(storeId) => openStoreDetails(storeId, 'map')}
                    onBackToList={() => setViewMode('list')}
                  />
                ) : result.hits.length > 0 ? (
                  <div className="space-y-3">
                    {result.hits.map((hit, idx) => {
                      const loadInfo = LOAD_META[hit.loadLevel]
                      const trendInfo = TREND_META[hit.trend10m.direction]
                      const pre = hit.timing.preOrder
                      const walkIn = hit.timing.walkIn

                      return (
                        <article
                          key={hit.store.store}
                          data-testid={`store-card-${hit.store.store}`}
                          className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs transition hover:border-slate-300"
                        >
                          {/* Header row */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-slate-900 px-1.5 text-[11px] font-bold tabular-nums text-white">
                                  #{idx + 1}
                                </span>
                                <h2 className="truncate text-base font-bold text-slate-900">
                                  {hit.store.name}
                                </h2>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                {hit.store.store_type} · {hit.walk.meters} m (~
                                {formatDuration(hit.walk.walkSec)})
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${loadInfo.className}`}
                            >
                              {loadInfo.label}
                            </span>
                          </div>

                          {/* Matched item + price */}
                          <div className="mt-2 rounded-xl bg-slate-50 px-2.5 py-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="min-w-0 truncate text-sm font-semibold text-slate-900">
                                {hit.item.name}
                              </span>
                              <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
                                {formatVnd(hit.totalPriceVnd)}
                              </span>
                            </div>
                            {hit.item.required_vnd > 0 && (
                              <p className="mt-0.5 text-[11px] text-amber-800 tabular-nums">
                                Giá gốc {formatVnd(hit.item.price_vnd)} +{' '}
                                {formatVnd(hit.item.required_vnd)} phụ phí bắt buộc
                              </p>
                            )}
                          </div>

                          {/* Side-by-side comparison */}
                          <div className="mt-2.5 grid grid-cols-2 gap-2">
                            {/* Pre-order block */}
                            <div
                              className={`min-w-0 rounded-xl border p-2 ${
                                filter.orderMode === 'pre_order'
                                  ? 'border-emerald-400 bg-emerald-50/90 ring-1 ring-emerald-200'
                                  : 'border-emerald-200 bg-emerald-50/50'
                              }`}
                            >
                              <p className="text-[11px] font-bold text-emerald-900">
                                Đặt trước ngay
                              </p>
                              <p className="mt-0.5 text-lg font-bold leading-tight tabular-nums text-emerald-950">
                                {formatVnClock(pre.readyAtUtcSec)}
                              </p>
                              <p className="mt-0.5 text-[11px] leading-snug text-emerald-900">
                                {pre.leaveInSec <= 0
                                  ? 'Xuất phát ngay'
                                  : `Xuất phát sau ${formatDuration(pre.leaveInSec)} (${formatVnClock(pre.leaveAtUtcSec)})`}
                              </p>
                              <p className="mt-1 text-[11px] font-semibold text-emerald-800 tabular-nums">
                                {pre.leaveInSec > 0
                                  ? 'Chờ nếu đi đúng giờ: 0 phút'
                                  : 'Chờ quầy: 0 phút'}
                              </p>
                            </div>

                            {/* Walk-in block */}
                            <div
                              className={`min-w-0 rounded-xl border p-2 ${
                                filter.orderMode === 'walk_in'
                                  ? 'border-red-300 bg-slate-50 ring-1 ring-red-100'
                                  : 'border-slate-200 bg-slate-50/80'
                              }`}
                            >
                              <p className="text-[11px] font-bold text-slate-800">
                                Đến quán mới gọi
                              </p>
                              <p className="mt-0.5 text-lg font-bold leading-tight tabular-nums text-slate-900">
                                {formatVnClock(walkIn.readyAtUtcSec)}
                              </p>
                              {hit.timing.source === 'demo_snapshot' ? (
                                <p className="mt-0.5 text-[11px] leading-snug text-slate-700 tabular-nums">
                                  Đi {formatDurationCompact(hit.timing.walkSec)} + chờ{' '}
                                  {formatDurationCompact(walkIn.waitAtStoreSec)} + làm{' '}
                                  {formatDurationCompact(walkIn.serviceSec)}
                                </p>
                              ) : (
                                <p className="mt-0.5 text-[11px] leading-snug text-slate-700 tabular-nums">
                                  Đi {formatDurationCompact(hit.timing.walkSec)} + tại quầy{' '}
                                  {formatDurationCompact(walkIn.atCounterSec)}
                                </p>
                              )}
                              <p className="mt-1 text-[11px] font-medium text-slate-600 tabular-nums">
                                Tổng: {formatDuration(walkIn.totalSec)}
                              </p>
                            </div>
                          </div>

                          {/* Comparison reason */}
                          {hit.comparisonReason && (
                            <p className="mt-2 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-800">
                              {hit.comparisonReason}
                            </p>
                          )}

                          {/* Class deadline badge */}
                          {deadline.enabled && deadlineByStore.has(hit.store.store) && (() => {
                            const dl = deadlineByStore.get(hit.store.store)!
                            return (
                              <div
                                data-testid={`deadline-badge-${hit.store.store}`}
                                className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums"
                              >
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-semibold ${
                                    dl.preOrder.onTime === true
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : dl.preOrder.onTime === false
                                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                                        : 'border-slate-200 bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  Đặt trước: {dl.preOrder.label}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-semibold ${
                                    dl.walkIn.onTime === true
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : dl.walkIn.onTime === false
                                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                                        : 'border-slate-200 bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  Đến quán: {dl.walkIn.label}
                                </span>
                              </div>
                            )
                          })()}

                          {/* Bottom row: 10m trend + route/details CTAs */}
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${trendInfo.className}`}
                            >
                              <span aria-hidden="true">{trendInfo.icon}</span>
                              <span>{hit.trend10m.label}</span>
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleShowRouteOnMap(hit.store.store)}
                                className="rounded-lg bg-red-700 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-red-800 active:bg-red-900"
                              >
                                Xem đường đi
                              </button>
                              <button
                                type="button"
                                onClick={() => openStoreDetails(hit.store.store, 'list')}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 transition hover:border-slate-400 hover:bg-slate-50 active:bg-slate-100"
                              >
                                Chi tiết &amp; thực đơn
                              </button>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                ) : (
                  <section
                    data-testid="empty-state"
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <h2 className="text-base font-bold text-slate-900">
                      {outsideHoursLive
                        ? 'Hiện đang ngoài khung giờ phục vụ (07:00–18:00)'
                        : 'Không có quán nào khớp bộ lọc hiện tại'}
                    </h2>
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
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Bỏ giới hạn ngân sách
                        </button>
                      )}
                      {filter.maxVnd !== null && filter.maxVnd < 35000 && (
                        <button
                          type="button"
                          onClick={() => setFilter((prev) => ({ ...prev, maxVnd: 35000 }))}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Nới ngân sách lên 35.000đ
                        </button>
                      )}
                      {filter.query.trim() !== '' && (
                        <button
                          type="button"
                          onClick={() => setFilter((prev) => ({ ...prev, query: '' }))}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Xóa từ khóa tìm kiếm
                        </button>
                      )}
                      {filter.category !== null && (
                        <button
                          type="button"
                          onClick={() => setFilter((prev) => ({ ...prev, category: null }))}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Hiện tất cả loại món
                        </button>
                      )}
                      {filter.maxDistanceM !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            setFilter((prev) => ({ ...prev, maxDistanceM: null }))
                          }
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Bỏ giới hạn khoảng cách
                        </button>
                      )}
                      {filter.maxWaitSec !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            setFilter((prev) => ({ ...prev, maxWaitSec: null }))
                          }
                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Bỏ giới hạn thời gian chờ
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {/* Unavailable stores distinguishing sold_out vs closed vs over_budget etc. */}
                {viewMode === 'list' && result.unavailable.length > 0 && (
                  <section
                    data-testid="unavailable-section"
                    aria-label="Các quán tạm chưa khả dụng"
                    className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs"
                  >
                    <h2 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Chưa khả dụng ({result.unavailable.length})
                    </h2>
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
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.className}`}
                                >
                                  {meta.badge}
                                </span>
                              </div>
                              {u.detail && (
                                <p className="mt-0.5 text-xs text-slate-600">{u.detail}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => openStoreDetails(u.store)}
                              className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Xem quán
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <footer className="mx-auto max-w-4xl px-3 pb-6 pt-2 text-center text-[11px] text-slate-500 sm:px-5">
        <p>
          Dữ liệu 10 quán &amp; 100.000 đơn hàng là giả lập ·{' '}
          {data?.meta.map_attribution ?? '© OpenStreetMap contributors'}
        </p>
        {waitTable && (
          <p className="mt-0.5 tabular-nums">
            Mô hình dự báo trực tiếp: sai số trung bình tập kiểm tra ~
            {Math.round(waitTable.metrics.test_mae_s)} giây ({waitTable.metrics.test_within_180s_pct}%
            đơn lệch ≤ 3 phút).
          </p>
        )}
      </footer>
    </div>
  )
}
