import { toVietnamTime } from './predict'

export { formatVnd, formatDuration, formatDurationCompact } from './formatValues'
import type {
  CampusNode,
  LoadLevel,
  TrendDirection,
  UnavailableReason,
  WaitTable,
} from './types'

const VN_OFFSET_MS = 7 * 3600 * 1000

export const BUDGET_PRESETS = [
  { value: null, label: 'Tất cả' },
  { value: 25000, label: '25k' },
  { value: 28000, label: '28k' },
  { value: 30000, label: '30k' },
  { value: 35000, label: '35k' },
  { value: 40000, label: '40k' },
] as const

export const DISTANCE_OPTIONS = [
  { value: '', label: 'Không giới hạn' },
  { value: '150', label: 'Tối đa 150 m' },
  { value: '250', label: 'Tối đa 250 m' },
  { value: '400', label: 'Tối đa 400 m' },
  { value: '600', label: 'Tối đa 600 m' },
] as const

export const WAIT_OPTIONS = [
  { value: '', label: 'Không giới hạn' },
  { value: '0', label: 'Không chờ (0 phút)' },
  { value: '180', label: 'Tối đa 3 phút' },
  { value: '300', label: 'Tối đa 5 phút' },
  { value: '600', label: 'Tối đa 10 phút' },
] as const

export function formatVnClock(utcSec: number): string {
  const vn = new Date(utcSec * 1000 + VN_OFFSET_MS)
  const hh = String(vn.getUTCHours()).padStart(2, '0')
  const mm = String(vn.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatVnDateClock(date: Date): string {
  return formatVnClock(Math.floor(date.getTime() / 1000))
}

export function isOutsideOperatingHours(waitTable: WaitTable, now: Date): boolean {
  const openMin = waitTable.slot_start * waitTable.slot_minutes
  const closeMin = (waitTable.slot_start + waitTable.slot_count) * waitTable.slot_minutes
  const { minuteOfDay } = toVietnamTime(now)
  return minuteOfDay < openMin || minuteOfDay >= closeMin
}

export function getOriginLabel(node: CampusNode): string {
  const shortMap: Record<string, string> = {
    D3: 'D3 – Giảng đường D3',
    LIBRARY: 'Thư viện TQB',
    C1: 'C1 – Đại Cồ Việt',
    B1: 'B1 – KTX Bách Khoa',
    GATE: 'Cổng Parabol',
  }
  return shortMap[node.node] ?? node.label
}

export const LOAD_META: Record<LoadLevel, { label: string }> = {
  low: {
    label: 'Thoáng',
  },
  medium: {
    label: 'Vừa phải',
  },
  high: {
    label: 'Đông',
  },
  closed: {
    label: 'Đóng cửa',
  },
}

export const TREND_META: Record<TrendDirection, { icon: string }> = {
  rising: {
    icon: '↗',
  },
  easing: {
    icon: '↘',
  },
  steady: {
    icon: '→',
  },
  closed: {
    icon: '•',
  },
}

export const UNAVAILABLE_META: Record<
  UnavailableReason,
  { badge: string }
> = {
  sold_out: {
    badge: 'Hết món',
  },
  closed: {
    badge: 'Tạm đóng',
  },
  outside_hours: {
    badge: 'Ngoài giờ',
  },
  over_budget: {
    badge: 'Vượt ngân sách',
  },
  too_far: {
    badge: 'Quá xa',
  },
  too_long: {
    badge: 'Chờ quá lâu',
  },
  no_route: {
    badge: 'Không có đường',
  },
  missing_snapshot: {
    badge: 'Chưa có thời gian chờ',
  },
}
