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
  FoodGroup,
  Store,
  RankResult,
  StoreHit,
  UnavailableStore,
} from '../discovery/types'
import { route } from './route'

const HUST_CENTER: L.LatLngExpression = [21.0049, 105.8448]
const DEFAULT_ZOOM = 16
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

export interface MapViewProps {
  data: DiscoveryDataset
  nodesById: Map<string, CampusNode>
  origin: string
  originLabel: string
  gpsRouteNote?: string | null
  result: RankResult
  selectedStoreId: string | null
  deadlineByStore?: Map<string, DeadlineResult>
  nextClassLabel?: string
  onSelectStore: (storeId: string | null) => void
  onOpenDetails: (storeId: string) => void
}

function makeOriginMarkerElement(label: string, t: Translate): HTMLSpanElement {
  const marker = document.createElement('span')
  marker.dataset.testid = 'map-origin-marker'
  marker.className = 'map-origin-pin'
  marker.setAttribute('role', 'img')
  marker.setAttribute('aria-label', `${t('Điểm xuất phát')}: ${label}`)
  marker.textContent = '+'
  return marker
}

interface StoreMarkerEntry {
  marker: L.Marker
  btn: HTMLButtonElement
}

const FOOD_MARKS: Record<FoodGroup, string> = {
  rice: 'M4 12h16a8 8 0 0 1-16 0Zm5 8h6M6 12a6 6 0 0 1 12 0m-8-4 2-2m1 4 2-2',
  noodles: 'M4 12h16a8 8 0 0 1-16 0Zm5 8h6M9 12c-2-2 2-3 0-5m4 5c-2-2 2-3 0-5m3 1 4-4m-5 2 3-3',
  street: 'M7 19a4 4 0 0 1-3-7l8-8a4 4 0 1 1 6 6l-8 8a4 4 0 0 1-3 1Zm2-11 3 3m0-6 3 3m-9 3 3 3',
  drinks: 'M4 8h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm12 1h2a2.5 2.5 0 0 1 0 5h-2M3 21h15M8 4h5',
}

function makeFoodMark(group: FoodGroup) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.7')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', FOOD_MARKS[group])
  svg.append(path)
  return svg
}

function createStoreMarkerEntry(store: Store, onClick: () => void): StoreMarkerEntry {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.dataset.testid = `map-store-marker-${store.store}`
  btn.className = 'map-store-pin'
  const group = store.food_group ?? (store.store_type === 'Quán cà phê' ? 'drinks' : 'rice')
  btn.dataset.foodGroup = group
  btn.append(makeFoodMark(group))
  L.DomEvent.disableClickPropagation(btn)
  btn.addEventListener('click', onClick)

  const icon = L.divIcon({
    className: 'hust-map-pin',
    html: btn,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })
  return { marker: L.marker(HUST_CENTER, { icon, keyboard: false }), btn }
}

function applyStoreMarkerState(
  entry: StoreMarkerEntry,
  params: { storeName: string; statusText: string; isHit: boolean; isSelected: boolean; walkMeters: number | null },
  t: Translate,
): void {
  const { storeName, statusText, isHit, isSelected, walkMeters } = params
  const { marker, btn } = entry
  btn.setAttribute('aria-pressed', String(isSelected))
  btn.dataset.match = String(isHit)
  btn.title = storeName
  const distance = walkMeters === null ? '' : t(` – cách ${walkMeters} m`, ` – ${walkMeters} m away`)
  btn.setAttribute('aria-label', `${storeName} (${statusText})${distance}`)
  marker.setZIndexOffset(isSelected ? 1000 : isHit ? 500 : 100)
}

export function MapView({
  data,
  nodesById,
  origin,
  originLabel,
  gpsRouteNote,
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
  const initialFitDoneRef = useRef(false)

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
  const originNode = nodesById.get(origin)
  const originCoordKey = originNode ? `${originNode.lat.toFixed(6)},${originNode.lng.toFixed(6)}` : ''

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

    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(container)

    return () => {
      observer.disconnect()
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
      storesLayerRef.current = null
      storeMarkersRef.current.clear()
      originLayerRef.current = null
      initialFitDoneRef.current = false
    }
  }, [])

  // Fit map bounds once when stores load, without tearing down the map on GPS/origin updates.
  useEffect(() => {
    const map = mapRef.current
    if (!map || initialFitDoneRef.current || selectedRouteKey) return
    const places = data.stores.flatMap((store): L.LatLngTuple[] => {
      const point = nodesById.get(store.node)
      return point ? [[point.lat, point.lng]] : []
    })
    if (places.length > 0) {
      map.fitBounds(L.latLngBounds(places), { padding: [28, 32], maxZoom: 17, animate: false })
      initialFitDoneRef.current = true
    }
  }, [data.stores, nodesById, selectedRouteKey])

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

      let statusText = t("Ngoài lọc")
      let walkMeters: number | null = null

      if (hit) {
        statusText = t(LOAD_META[hit.loadLevel].label)
        walkMeters = hit.walk.meters
      } else if (unavailable) {
        statusText = unavailable.reason === 'outside_hours'
          ? t('Ngoài giờ dự báo', 'Outside forecast hours')
          : t(UNAVAILABLE_META[unavailable.reason].badge)
        walkMeters = unavailable.walk?.meters ?? null
      }

      let entry = markerMap.get(store.store)
      if (!entry) {
        entry = createStoreMarkerEntry(store, () => onSelectStoreRef.current(store.store))
        entry.marker.setLatLng([storeNode.lat, storeNode.lng])
        entry.marker.addTo(layer)
        markerMap.set(store.store, entry)
      } else {
        entry.marker.setLatLng([storeNode.lat, storeNode.lng])
      }

      applyStoreMarkerState(entry, {
        storeName: store.name,
        statusText,
        isHit: Boolean(hit || unavailable?.reason === 'missing_snapshot'),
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

    map.invalidateSize({ pan: false })
    if (coords.length >= 2) {
      const hasGpsSegment = Boolean(gpsRouteNote)
      const streetCoords = hasGpsSegment ? coords.slice(1) : coords
      if (hasGpsSegment) {
        L.polyline(coords.slice(0, 2), {
          color: '#b91c1c', weight: 4, dashArray: '6 6', interactive: false,
        }).addTo(layer)
      }
      if (streetCoords.length >= 2) {
        L.polyline(streetCoords, {
          color: '#ffffff',
          weight: 8,
          opacity: 0.92,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(layer)

        L.polyline(streetCoords, {
          color: '#b91c1c',
          weight: 4.5,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(layer)
      }

      map.fitBounds(L.latLngBounds(coords), { padding: [46, 46], maxZoom: 18, animate: false })
      initialFitDoneRef.current = true
    } else if (coords.length === 1) {
      map.setView(coords[0], 17, { animate: false })
      initialFitDoneRef.current = true
    }
  }, [nodesById, selectedRouteKey, gpsRouteNote, originCoordKey])

  return (
    <section
      aria-label={t("Bản đồ OpenStreetMap")}
      data-testid="osm-map-section"
      className="map-panel"
    >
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
          <div className="map-route-details">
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
            {gpsRouteNote && selectedWalk && <p className="store-distance">{gpsRouteNote}</p>}

            {selectedHit && (
              <div className="mt-2 forecast-grid text-xs">
                <div className="forecast-option">
                  <span className="block forecast-label">
                    {t('Đặt trước ngay · 1 phần', 'Pre-order now · 1 portion')}
                  </span>
                  <span className="block font-bold tabular-nums">
                    {t("Nhận", "Ready at")} {formatVnClock(selectedHit.timing.preOrder.readyAtUtcSec)}
                  </span>
                </div>
                <div className="forecast-option">
                  <span className="block forecast-label">
                    {t('Gọi tại quán · 1 phần', 'Order at the shop · 1 portion')}
                  </span>
                  <span className="block font-bold tabular-nums">
                    {t("Nhận", "Ready at")} {formatVnClock(selectedHit.timing.walkIn.readyAtUtcSec)}
                  </span>
                </div>
              </div>
            )}

            {selectedDeadline && (
              <div className="deadline-verdicts">
                <span>{t('Kịp giờ học')} {nextClassLabel ?? ''}:</span>
                <span className="deadline-verdict">{t('Đặt trước')}: {selectedDeadline.preOrder.label}</span>
                <span className="deadline-verdict">{t('Gọi tại quán')}: {selectedDeadline.walkIn.label}</span>
              </div>
            )}

          </div>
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
