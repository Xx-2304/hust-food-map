import { vietnamese, type Translate } from '../translations'

export function formatVnd(amount: number, t: Translate = vietnamese): string {
  const rounded = Math.round(amount)
  return t(`${rounded.toLocaleString('vi-VN')}đ`, `${rounded.toLocaleString('en')} VND`)
}

export function formatDuration(seconds: number, t: Translate = vietnamese): string {
  const safe = Math.max(0, Math.round(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  const minutes = t(`${mins} phút`, `${mins} min`)
  const secondsLabel = t(`${secs} giây`, `${secs} sec`)
  if (mins === 0) return secondsLabel
  if (secs === 0) return minutes
  return `${minutes} ${secondsLabel}`
}

export function formatDurationCompact(seconds: number, t: Translate = vietnamese): string {
  const safe = Math.max(0, Math.round(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  if (mins === 0) return `${secs}s`
  const minutes = t(`${mins}p`, `${mins}m`)
  if (secs === 0) return minutes
  return `${minutes}${String(secs).padStart(2, '0')}s`
}
