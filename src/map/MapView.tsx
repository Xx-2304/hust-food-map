import { useI18n } from '../i18n'
import type { Translate } from '../translations'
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
}

function makeOriginMarkerElement(label: string, t: Translate): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.dataset.testid = 'map-origin-marker'
  btn.className = 'map-origin-pin'
  btn.setAttribute('aria-label', `${t("Điểm xuất phát")}: ${label}`)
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
  text.className = 'map-origin-label'
  text.textContent = t("Xuất phát")

  btn.append(dot, text)
  L.DomEvent.disableClickPropagation(btn)
  return btn
}

interface StoreMarkerEntry {
  marker: L.Marker
  btn: HTMLButtonElement
  dot: HTMLSpanElement
}

function createStoreMarkerEntry(storeId: string, onClick: () => void): StoreMarkerEntry {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.dataset.testid = `map-store-marker-${storeId}`
  btn.className = 'map-store-pin'
  btn.style.cssText = [
    'display:inline-flex',
    'align-items:center',
    'gap:4px',
    'transform:translate(-50%,-50%)',
    'white-space:nowrap',
    'border-radius:9999px',
    'color:#0f172a',
    'padding:3px 7px',
    'font-weight:700',
    'line-height:1.15',
    'cursor:pointer',
  ].join(';')

  const dot = document.createElement('span')
  dot.setAttribute('aria-hidden', 'true')
  dot.style.cssText =
    'display:inline-block;width:7px;height:7px;border-radius:9999px;flex-shrink:0;'

  btn.append(dot)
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
  return { marker, btn, dot }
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
  t: Translate,
): void {
  const { storeName, dotColor, statusText, isHit, isSelected, walkMeters } = params
  const { marker, btn, dot } = entry

  btn.setAttribute('aria-pressed', String(isSelected))
  btn.title = storeName
  btn.setAttribute(
    'aria-label',
    `${storeName} (${statusText})${walkMeters !== null ? t(` – cách ${walkMeters} m`, ` – ${walkMeters} m away`) : ''}`,
  )

  const borderColor = isSelected ? '#b91c1c' : isHit ? dotColor : '#94a3b8'
  btn.style.border = `${isSelected ? '2.5px' : '1.5px'} solid ${borderColor}`
  btn.style.background = isSelected ? '#fef2f2' : '#ffffff'
  btn.style.boxShadow = isSelected
    ? '0 0 0 3px rgba(185,28,28,0.28), 0 3px 8px rgba(15,23,42,0.28)'
    : '0 1px 4px rgba(15,23,42,0.22)'
  btn.style.opacity = isHit || isSelected ? '1' : '0.82'

  dot.style.background = dotColor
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
}: MapViewProps) {
  const { t } = useI18n()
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
      zoomAnimation: false,
    })

    L.tileLayer(OSM_TILE_URL, {
      attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).addTo(map)

    const routeLayer = L.layerGroup().addTo(map)
    const storesLayer = L.layerGroup().addTo(map)
    const originLayer = L.layerGroup().addTo(map)

    mapRef.current = map
    routeLayerRef.current = routeLayer
    storesLayerRef.current = storesLayer
    originLayerRef.current = originLayer

    const places = data.stores.flatMap((store): L.LatLngTuple[] => {
      const point = nodesById.get(store.node)
      return point ? [[point.lat, point.lng]] : []
    })
    if (places.length > 0) {
      map.fitBounds(L.latLngBounds(places), { padding: [28, 32], maxZoom: 17, animate: false })
    }

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)

    return () => {
      window.clearTimeout(resizeTimer)
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
      storesLayerRef.current = null
      storeMarkersRef.current.clear()
      originLayerRef.current = null
    }
  }, [data.stores, nodesById])

  // Render origin marker.
  useEffect(() => {
    const layer = originLayerRef.current
    if (!layer) return
    layer.clearLayers()

    const originNode = nodesById.get(origin)
    if (!originNode) return

    const icon = L.divIcon({
      className: 'hust-map-pin',
      html: makeOriginMarkerElement(originLabel, t),
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    })
    L.marker([originNode.lat, originNode.lng], {
      icon,
      interactive: false,
      zIndexOffset: 900,
    }).addTo(layer)
  }, [nodesById, origin, originLabel, t])

  // Keep store markers mounted and update style/ARIA in place so keyboard focus persists.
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
      let statusText = t("Ngoài lọc")
      let walkMeters: number | null = null

      if (hit) {
        dotColor = LOAD_COLOR[hit.loadLevel]
        statusText = t(LOAD_META[hit.loadLevel].label)
        walkMeters = hit.walk.meters
      } else if (unavailable) {
        dotColor =
          unavailable.reason === 'closed' ||
          unavailable.reason === 'outside_hours' ||
          unavailable.reason === 'missing_snapshot'
            ? LOAD_COLOR.closed
            : LOAD_COLOR[unavailable.loadLevel]
        statusText = unavailable.reason === 'outside_hours'
          ? t('Ngoài giờ dự báo', 'Outside forecast hours')
          : t(UNAVAILABLE_META[unavailable.reason].badge)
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
      }, t)
    }

    for (const [id, entry] of markerMap.entries()) {
      if (!activeIds.has(id)) {
        layer.removeLayer(entry.marker)
        markerMap.delete(id)
      }
    }
  }, [data.stores, nodesById, hitByStore, unavailableByStore, selectedStoreId, t])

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

      map.fitBounds(routeLine.getBounds(), { padding: [46, 46], maxZoom: 18, animate: false })
    } else if (coords.length === 1) {
      map.setView(coords[0], 17, { animate: false })
    }
  }, [nodesById, selectedRouteKey])

  return (
    <section
      aria-label={t("Bản đồ OpenStreetMap")}
      data-testid="osm-map-section"
      className="map-panel"
    >
      {/* Fixed banner + compact color/text legend */}
      <div className="map-legend">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
            {t("Thoáng")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-600" aria-hidden="true" />
            {t("Vừa phải")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
            {t("Đông")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-zinc-500" aria-hidden="true" />
            {t('Ngoài giờ dự báo', 'Outside forecast hours')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden="true" />
            {t("Ngoài lọc")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-900" aria-hidden="true" />
            {t("Xuất phát")}
          </span>
        </div>
      </div>

      {/* Real Leaflet OpenStreetMap container */}
      <div
        ref={containerRef}
        className="map-canvas"
        aria-label={t("Khung bản đồ tương tác khu vực Bách khoa")}
      />

      {/* Accessible route summary & action panel */}
      {selectedStore ? (
        <div
          data-testid="route-preview"
          className="map-route text-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="field-label">
                {t('Lộ trình đi bộ từ', 'Walking route from')} {originLabel}
              </p>
              <h2 className="store-title">{selectedStore.name}</h2>
              {selectedStore.address && <p className="store-distance">{selectedStore.address}</p>}
            </div>
            {selectedWalk && (
              <span className="store-price">
                {selectedWalk.meters} m · ~{formatDuration(selectedWalk.walkSec, t)}
              </span>
            )}
          </div>

          {!selectedWalk && (
            <p className="mt-1.5 text-sm">
              {t('Chưa có tuyến đi bộ.', 'Walking route unavailable.')}
            </p>
          )}

          {selectedHit && (
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2 py-1.5">
                <span className="block text-[10px] font-semibold text-emerald-900">
                  {t("Đặt trước ngay")}
                </span>
                <span className="font-bold tabular-nums text-emerald-950">
                  {t("Nhận", "Ready at")} {formatVnClock(selectedHit.timing.preOrder.readyAtUtcSec)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                <span className="block text-[10px] font-semibold text-slate-700">
                  {t("Đến quán mới gọi")}
                </span>
                <span className="font-bold tabular-nums text-slate-900">
                  {t("Nhận", "Ready at")} {formatVnClock(selectedHit.timing.walkIn.readyAtUtcSec)}
                </span>
              </div>
            </div>
          )}

          {selectedDeadline && (
            <div className="mt-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
              <p className="font-semibold text-slate-700">
                {t("Về lớp")} {nextClassLabel ?? ''}:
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
                  {t("Đặt trước")}: {selectedDeadline.preOrder.label}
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
                  {t("Đến quán", "Order on arrival")}: {selectedDeadline.walkIn.label}
                </span>
              </div>
            </div>
          )}

          <div className="map-actions">
            <button
              type="button"
              onClick={() => onOpenDetails(selectedStore.store)}
              className="ui-button ui-button-primary"
            >
              {t("Chi tiết & thực đơn")}
            </button>
            <button
              type="button"
              onClick={() => onSelectStore(null)}
              className="ui-button ui-button-secondary"
            >
              {t("Bỏ chọn")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
