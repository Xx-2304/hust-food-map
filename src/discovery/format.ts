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

export const LOAD_META: Record<LoadLevel, { label: string; className: string }> = {
  low: {
    label: 'Thoáng',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  medium: {
    label: 'Vừa phải',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  high: {
    label: 'Đông',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  closed: {
    label: 'Đóng cửa',
    className: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  },
}

export const TREND_META: Record<TrendDirection, { icon: string; className: string }> = {
  rising: {
    icon: '↗',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  easing: {
    icon: '↘',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  steady: {
    icon: '→',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  closed: {
    icon: '•',
    className: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  },
}

export const UNAVAILABLE_META: Record<
  UnavailableReason,
  { badge: string; className: string }
> = {
  sold_out: {
    badge: 'Hết món',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  closed: {
    badge: 'Tạm đóng',
    className: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  },
  outside_hours: {
    badge: 'Ngoài giờ',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  over_budget: {
    badge: 'Vượt ngân sách',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  too_far: {
    badge: 'Quá xa',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  too_long: {
    badge: 'Chờ quá lâu',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  no_route: {
    badge: 'Không có đường',
    className: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  },
  missing_snapshot: {
    badge: 'Thiếu dữ liệu',
    className: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  },
}
