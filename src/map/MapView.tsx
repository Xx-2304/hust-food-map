import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import type { DeadlineResult } from '../discovery/deadline'
import {
  LOAD_META,
  UNAVAILABLE_META,
  formatDuration,
  formatVnClock,
} from '../discovery/format'
import type {
  CampusNode,
  DiscoveryDataset,
  LoadLevel,
  RankResult,
  StoreHit,
  UnavailableStore,
} from '../discovery/types'
import { route } from './route'

const HUST_CENTER: L.LatLngExpression = [21.0049, 105.8448]
const DEFAULT_ZOOM = 16
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

const LOAD_COLOR: Record<LoadLevel, string> = {
  low: '#059669',
  medium: '#d97706',
  high: '#dc2626',
  closed: '#71717a',
}

export interface MapViewProps {
  data: DiscoveryDataset
  nodesById: Map<string, CampusNode>
  origin: string
  originLabel: string
  result: RankResult
  selectedStoreId: string | null
  deadlineByStore?: Map<string, DeadlineResult>
  nextClassLabel?: string
  onSelectStore: (storeId: string | null) => void
  onOpenDetails: (storeId: string) => void
  onBackToList: () => void
}

function makeOriginMarkerElement(label: string): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.dataset.testid = 'map-origin-marker'
  btn.setAttribute('aria-label', `Điểm xuất phát: ${label}`)
  btn.style.cssText = [
    'display:inline-flex',
    'align-items:center',
    'gap:4px',
    'transform:translate(-50%,-50%)',
    'white-space:nowrap',
    'border-radius:9999px',
    'border:2px solid #ffffff',
    'background:#0f172a',
    'color:#ffffff',
    'padding:3px 8px',
    'font-size:11px',
    'font-weight:700',
    'line-height:1.1',
    'box-shadow:0 2px 6px rgba(15,23,42,0.35)',
    'cursor:default',
  ].join(';')

  const dot = document.createElement('span')
  dot.setAttribute('aria-hidden', 'true')
  dot.style.cssText =
    'display:inline-block;width:7px;height:7px;border-radius:9999px;background:#f87171;'

  const text = document.createElement('span')
  text.textContent = 'Xuất phát'

  btn.append(dot, text)
  L.DomEvent.disableClickPropagation(btn)
  return btn
}

interface StoreMarkerEntry {
  marker: L.Marker
  btn: HTMLButtonElement
  dot: HTMLSpanElement
  status: HTMLSpanElement
}

function createStoreMarkerEntry(storeId: string, onClick: () => void): StoreMarkerEntry {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.dataset.testid = `map-store-marker-${storeId}`
  btn.style.cssText = [
    'display:inline-flex',
    'align-items:center',
    'gap:4px',
    'transform:translate(-50%,-50%)',
    'white-space:nowrap',
    'border-radius:9999px',
    'color:#0f172a',
    'padding:3px 7px',
    'font-size:10px',
    'font-weight:700',
    'line-height:1.15',
    'cursor:pointer',
  ].join(';')

  const dot = document.createElement('span')
  dot.setAttribute('aria-hidden', 'true')
  dot.style.cssText =
    'display:inline-block;width:7px;height:7px;border-radius:9999px;flex-shrink:0;'

  const code = document.createElement('span')
  code.textContent = storeId

  const status = document.createElement('span')
  status.style.cssText = 'font-weight:600;font-size:9px;'

  btn.append(dot, code, status)
  L.DomEvent.disableClickPropagation(btn)
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation()
    onClick()
  })

  const icon = L.divIcon({
    className: 'hust-map-pin',
    html: btn,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })

  const marker = L.marker(HUST_CENTER, { icon, keyboard: false })
  return { marker, btn, dot, status }
}

function applyStoreMarkerState(
  entry: StoreMarkerEntry,
  params: {
    storeName: string
    dotColor: string
    statusText: string
    isHit: boolean
    isSelected: boolean
    walkMeters: number | null
  },
): void {
  const { storeName, dotColor, statusText, isHit, isSelected, walkMeters } = params
  const { marker, btn, dot, status } = entry

  btn.setAttribute('aria-pressed', String(isSelected))
  btn.setAttribute(
    'aria-label',
    `${storeName} (${statusText})${walkMeters !== null ? ` – cách ${walkMeters} m` : ''}`,
  )

  const borderColor = isSelected ? '#b91c1c' : isHit ? dotColor : '#94a3b8'
  btn.style.border = `${isSelected ? '2.5px' : '1.5px'} solid ${borderColor}`
  btn.style.background = isSelected ? '#fef2f2' : '#ffffff'
  btn.style.boxShadow = isSelected
    ? '0 0 0 3px rgba(185,28,28,0.28), 0 3px 8px rgba(15,23,42,0.28)'
    : '0 1px 4px rgba(15,23,42,0.22)'
  btn.style.opacity = isHit || isSelected ? '1' : '0.82'

  dot.style.background = dotColor
  status.textContent = statusText
  status.style.color = isHit ? '#334155' : '#64748b'
  marker.setZIndexOffset(isSelected ? 1000 : isHit ? 500 : 100)
}

export function MapView({
  data,
  nodesById,
  origin,
  originLabel,
  result,
  selectedStoreId,
  deadlineByStore,
  nextClassLabel,
  onSelectStore,
  onOpenDetails,
  onBackToList,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const storesLayerRef = useRef<L.LayerGroup | null>(null)
  const storeMarkersRef = useRef<Map<string, StoreMarkerEntry>>(new Map())
  const originLayerRef = useRef<L.LayerGroup | null>(null)
  const onSelectStoreRef = useRef(onSelectStore)

  useEffect(() => {
    onSelectStoreRef.current = onSelectStore
  }, [onSelectStore])

  const hitByStore = useMemo(() => {
    const map = new Map<string, StoreHit>()
    for (const hit of result.hits) map.set(hit.store.store, hit)
    return map
  }, [result.hits])

  const unavailableByStore = useMemo(() => {
    const map = new Map<string, UnavailableStore>()
    for (const item of result.unavailable) map.set(item.store, item)
    return map
  }, [result.unavailable])

  const selectedStore = useMemo(
    () => (selectedStoreId ? data.stores.find((s) => s.store === selectedStoreId) ?? null : null),
    [data.stores, selectedStoreId],
  )

  const selectedHit = selectedStore ? (hitByStore.get(selectedStore.store) ?? null) : null
  const selectedUnavailable = selectedStore
    ? (unavailableByStore.get(selectedStore.store) ?? null)
    : null
  const selectedDeadline = selectedStore
    ? (deadlineByStore?.get(selectedStore.store) ?? null)
    : null

  const selectedWalk = useMemo(() => {
    if (!selectedStore) return null
    if (selectedHit) return selectedHit.walk
    if (selectedUnavailable?.walk) return selectedUnavailable.walk
    return route(data.paths, origin, selectedStore.node)
  }, [data.paths, origin, selectedStore, selectedHit, selectedUnavailable])

  const selectedRouteKey = selectedWalk ? selectedWalk.nodes.join('->') : ''

  // Initialize Leaflet map once and tear it down cleanly on unmount (StrictMode safe).
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const map = L.map(container, {
      center: HUST_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
    })

    L.tileLayer(OSM_TILE_URL, {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map)

    const routeLayer = L.layerGroup().addTo(map)
    const storesLayer = L.layerGroup().addTo(map)
    const originLayer = L.layerGroup().addTo(map)

    mapRef.current = map
    routeLayerRef.current = routeLayer
    storesLayerRef.current = storesLayer
    originLayerRef.current = originLayer

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize()
    }, 0)

    return () => {
      window.clearTimeout(resizeTimer)
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
      storesLayerRef.current = null
      storeMarkersRef.current.clear()
      originLayerRef.current = null
    }
  }, [])

  // Render origin marker.
  useEffect(() => {
    const layer = originLayerRef.current
    if (!layer) return
    layer.clearLayers()

    const originNode = nodesById.get(origin)
    if (!originNode) return

    const icon = L.divIcon({
      className: 'hust-map-pin',
      html: makeOriginMarkerElement(originLabel),
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    })
    L.marker([originNode.lat, originNode.lng], {
      icon,
      interactive: false,
      zIndexOffset: 900,
    }).addTo(layer)
  }, [nodesById, origin, originLabel])

  // Keep all 10 store markers mounted and update style/ARIA in place so keyboard focus persists.
  useEffect(() => {
    const layer = storesLayerRef.current
    if (!layer) return
    const markerMap = storeMarkersRef.current
    const activeIds = new Set<string>()

    for (const store of data.stores) {
      const storeNode = nodesById.get(store.node)
      if (!storeNode) continue
      activeIds.add(store.store)

      const hit = hitByStore.get(store.store)
      const unavailable = unavailableByStore.get(store.store)
      const isSelected = store.store === selectedStoreId

      let dotColor = '#64748b'
      let statusText = 'Ngoài lọc'
      let walkMeters: number | null = null

      if (hit) {
        dotColor = LOAD_COLOR[hit.loadLevel]
        statusText = LOAD_META[hit.loadLevel].label
        walkMeters = hit.walk.meters
      } else if (unavailable) {
        dotColor =
          unavailable.reason === 'closed' ||
          unavailable.reason === 'outside_hours' ||
          unavailable.reason === 'missing_snapshot'
            ? LOAD_COLOR.closed
            : LOAD_COLOR[unavailable.loadLevel]
        statusText = UNAVAILABLE_META[unavailable.reason].badge
        walkMeters = unavailable.walk?.meters ?? null
      }

      let entry = markerMap.get(store.store)
      if (!entry) {
        entry = createStoreMarkerEntry(store.store, () => onSelectStoreRef.current(store.store))
        entry.marker.setLatLng([storeNode.lat, storeNode.lng])
        entry.marker.addTo(layer)
        markerMap.set(store.store, entry)
      } else {
        entry.marker.setLatLng([storeNode.lat, storeNode.lng])
      }

      applyStoreMarkerState(entry, {
        storeName: store.name,
        dotColor,
        statusText,
        isHit: Boolean(hit),
        isSelected,
        walkMeters,
      })
    }

    for (const [id, entry] of markerMap.entries()) {
      if (!activeIds.has(id)) {
        layer.removeLayer(entry.marker)
        markerMap.delete(id)
      }
    }
  }, [data.stores, nodesById, hitByStore, unavailableByStore, selectedStoreId])

  // Draw walking polyline along Walk.nodes and fit bounds only when the actual route path changes.
  useEffect(() => {
    const map = mapRef.current
    const layer = routeLayerRef.current
    if (!map || !layer) return
    layer.clearLayers()

    if (!selectedRouteKey) return

    const coords: L.LatLngTuple[] = []
    for (const nodeId of selectedRouteKey.split('->')) {
      const node = nodesById.get(nodeId)
      if (node) coords.push([node.lat, node.lng])
    }

    if (coords.length >= 2) {
      L.polyline(coords, {
        color: '#ffffff',
        weight: 8,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(layer)

      const routeLine = L.polyline(coords, {
        color: '#b91c1c',
        weight: 4.5,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(layer)

      map.fitBounds(routeLine.getBounds(), { padding: [46, 46], maxZoom: 18 })
    } else if (coords.length === 1) {
      map.setView(coords[0], 17)
    }
  }, [nodesById, selectedRouteKey])

  return (
    <section
      aria-label="Bản đồ OpenStreetMap"
      data-testid="osm-map-section"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
    >
      {/* Fixed banner + compact color/text legend */}
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-red-900">
            Bản đồ OpenStreetMap · 10 quán giả lập
          </span>
          <span className="text-[11px] text-slate-500">
            Khớp lọc: <strong className="tabular-nums text-slate-800">{result.hits.length}</strong>/10 quán
          </span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
            Thoáng
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-600" aria-hidden="true" />
            Vừa phải
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
            Đông
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-zinc-500" aria-hidden="true" />
            Đóng cửa
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden="true" />
            Ngoài lọc
          </span>
        </div>
      </div>

      {/* Real Leaflet OpenStreetMap container */}
      <div
        ref={containerRef}
        className="relative z-0 h-[380px] w-full sm:h-[440px]"
        aria-label="Khung bản đồ tương tác khu vực Bách khoa"
      />

      {/* Accessible route summary & action panel */}
      {selectedStore ? (
        <div
          data-testid="route-preview"
          className="border-t border-sky-200 bg-sky-50/70 p-3 text-sm text-slate-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-sky-900">
                Lộ trình đi bộ từ {originLabel}
              </p>
              <h2 className="mt-0.5 text-base font-bold text-slate-900">
                {selectedStore.name}{' '}
                <span className="font-mono text-xs font-semibold text-slate-500">
                  ({selectedStore.store})
                </span>
              </h2>
            </div>
            {selectedWalk && (
              <span className="shrink-0 rounded-full border border-sky-300 bg-white px-2.5 py-0.5 text-xs font-bold tabular-nums text-sky-950">
                {selectedWalk.meters} m · ~{formatDuration(selectedWalk.walkSec)}
              </span>
            )}
          </div>

          {selectedWalk ? (
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
              {selectedWalk.nodes
                .map((nodeId) => nodesById.get(nodeId)?.label ?? nodeId)
                .join(' → ')}
            </p>
          ) : (
            <p className="mt-1.5 text-xs font-medium text-amber-900">
              Hiện chưa tìm thấy đường đi bộ nối từ {originLabel} đến {selectedStore.name}.
            </p>
          )}

          {selectedHit && (
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2 py-1.5">
                <span className="block text-[10px] font-semibold text-emerald-900">
                  Đặt trước ngay
                </span>
                <span className="font-bold tabular-nums text-emerald-950">
                  Nhận {formatVnClock(selectedHit.timing.preOrder.readyAtUtcSec)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                <span className="block text-[10px] font-semibold text-slate-700">
                  Đến quán mới gọi
                </span>
                <span className="font-bold tabular-nums text-slate-900">
                  Nhận {formatVnClock(selectedHit.timing.walkIn.readyAtUtcSec)}
                </span>
              </div>
            </div>
          )}

          {selectedDeadline && (
            <div className="mt-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
              <p className="font-semibold text-slate-700">
                Về lớp {nextClassLabel ?? ''}:
              </p>
              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                <span
                  className={
                    selectedDeadline.preOrder.onTime === true
                      ? 'font-semibold text-emerald-800'
                      : selectedDeadline.preOrder.onTime === false
                        ? 'font-semibold text-rose-700'
                        : 'text-slate-600'
                  }
                >
                  Đặt trước: {selectedDeadline.preOrder.label}
                </span>
                <span
                  className={
                    selectedDeadline.walkIn.onTime === true
                      ? 'font-semibold text-emerald-800'
                      : selectedDeadline.walkIn.onTime === false
                        ? 'font-semibold text-rose-700'
                        : 'text-slate-600'
                  }
                >
                  Đến quán: {selectedDeadline.walkIn.label}
                </span>
              </div>
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenDetails(selectedStore.store)}
              className="rounded-xl bg-red-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-800 active:bg-red-900"
            >
              Chi tiết &amp; thực đơn
            </button>
            <button
              type="button"
              onClick={onBackToList}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              Quay lại danh sách
            </button>
            <button
              type="button"
              onClick={() => onSelectStore(null)}
              className="rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
            >
              Bỏ chọn
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span>Bấm vào ghim quán trên bản đồ để xem lộ trình đi bộ (tốc độ 1,2 m/s).</span>
          <button
            type="button"
            onClick={onBackToList}
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            Quay lại danh sách
          </button>
        </div>
      )}
    </section>
  )
}
