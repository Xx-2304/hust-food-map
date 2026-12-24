import { useEffect, useMemo, useRef, useState } from 'react'
import { haversineMeters, nearestOrigin, nearestWalkNode } from '../map/route'
import { getOriginLabel } from './format'
import type { CampusNode, DiscoveryDataset } from './types'

const MAX_GPS_RADIUS_M = 1500
const MAX_ACCEPTABLE_ACCURACY_M = 1000
const NEAR_BUILDING_THRESHOLD_M = 250

export interface GpsStatus {
  kind: 'idle' | 'loading' | 'ok' | 'error'
  message: string | null
  matchedOrigin?: string
  distanceMeters?: number
  accuracyMeters?: number
}

export function useGpsOrigin(
  data: DiscoveryDataset | null,
  onOriginMatched: (originNode: string) => void,
) {
  const reqIdRef = useRef(0)
  const [gpsLocation, setGpsLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>({ kind: 'idle', message: null })

  useEffect(() => {
    return () => {
      reqIdRef.current += 1
    }
  }, [])

  function clearGps() {
    reqIdRef.current += 1
    setGpsLocation(null)
    setGpsStatus({ kind: 'idle', message: null })
  }

  function requestGps() {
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

    const reqId = ++reqIdRef.current
    setGpsStatus({ kind: 'loading', message: 'Đang xác định vị trí GPS…' })

    const handleSuccess = (pos: GeolocationPosition) => {
      if (reqId !== reqIdRef.current) return
      const { latitude, longitude, accuracy } = pos.coords
      const accuracyMeters = Number.isFinite(accuracy) && accuracy > 0 ? Math.round(accuracy) : undefined

      if (accuracyMeters !== undefined && accuracyMeters > MAX_ACCEPTABLE_ACCURACY_M) {
        setGpsLocation(null)
        setGpsStatus({
          kind: 'error',
          message: `Tín hiệu định vị quá yếu (sai số ±${accuracyMeters} m) — hãy bật định vị chính xác trên điện thoại hoặc chọn tòa thủ công.`,
        })
        return
      }

      const matched = nearestOrigin(data.nodes, latitude, longitude, MAX_GPS_RADIUS_M)
      if (matched === null) {
        setGpsLocation(null)
        setGpsStatus({
          kind: 'error',
          message: 'Bạn đang ở ngoài khu vực Bách khoa — hãy chọn điểm xuất phát thủ công',
        })
        return
      }

      const matchedNode = data.nodes.find((n) => n.node === matched)
      const distanceMeters = matchedNode
        ? Math.round(haversineMeters(latitude, longitude, matchedNode.lat, matchedNode.lng))
        : 0
      const matchedLabel = matchedNode ? getOriginLabel(matchedNode) : matched
      onOriginMatched(matched)
      setGpsLocation({ lat: latitude, lng: longitude })
      setGpsStatus({
        kind: 'ok',
        message: null,
        matchedOrigin: matchedLabel,
        distanceMeters,
        accuracyMeters,
      })
    }

    const handleFinalError = (err: GeolocationPositionError) => {
      if (reqId !== reqIdRef.current) return
      setGpsLocation(null)
      const msg =
        err.code === 1
          ? 'Bạn đã từ chối quyền GPS — hãy chọn điểm xuất phát thủ công.'
          : err.code === 3
            ? 'Hết thời gian chờ tín hiệu GPS — thử lại ở nơi thoáng hơn hoặc chọn thủ công.'
            : 'Không thể lấy vị trí GPS — hãy chọn điểm xuất phát thủ công.'
      setGpsStatus({ kind: 'error', message: msg })
    }

    navigator.geolocation.getCurrentPosition(
      handleSuccess,
      (err) => {
        if (reqId !== reqIdRef.current) return
        if (err.code === 1) {
          handleFinalError(err)
          return
        }
        navigator.geolocation.getCurrentPosition(
          handleSuccess,
          handleFinalError,
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 30_000 },
        )
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    )
  }

  // Connect GPS directly to the nearest walk-graph node (including all junctions)
  // so routes don't detour backwards through a coarse landmark.
  const routingData = useMemo(() => {
    if (!data || !gpsLocation) return data
    const snapped = nearestWalkNode(data.nodes, data.paths, gpsLocation.lat, gpsLocation.lng, MAX_GPS_RADIUS_M)
    if (!snapped) return data
    const gpsNode: CampusNode = { node: 'browser-gps', label: 'GPS', kind: 'JUNCTION', ...gpsLocation }
    return {
      ...data,
      nodes: [...data.nodes, gpsNode],
      paths: [...data.paths, { node_a: gpsNode.node, node_b: snapped.node.node, meters: snapped.meters }],
    }
  }, [data, gpsLocation])

  return {
    gpsLocation,
    gpsStatus,
    routingData,
    requestGps,
    clearGps,
    nearBuildingThresholdM: NEAR_BUILDING_THRESHOLD_M,
  }
}
