import { vietnamese, type Translate } from '../translations'
import { formatDuration } from './format'
import { toVietnamTime } from './predict'
import type { DualTiming, Walk } from './types'

export const CLASS_PERIODS = {
  morning: ['06:45', '07:30', '08:25', '09:20', '10:05', '11:00'],
  afternoon: ['12:30', '13:15', '14:10', '14:55', '16:00', '16:45'],
}

export function nextClassStart(now: Date, period: string): { startsAtMs: number; tomorrow: boolean } {
  const [hour, minute] = period.split(':').map(Number)
  const remainingMs = Math.round((hour * 60 + minute - toVietnamTime(now).minuteOfDay) * 60_000)
  const tomorrow = remainingMs <= 0
  return { startsAtMs: now.getTime() + remainingMs + (tomorrow ? 86_400_000 : 0), tomorrow }
}

export interface ModeDeadline {
  roundTripSec: number | null
  slackSec: number | null
  onTime: boolean | null
  label: string
}

export interface DeadlineResult {
  availableSec: number
  eatSec: number
  bufferSec: number
  back: Walk | null
  walkIn: ModeDeadline
  preOrder: ModeDeadline
  preOrderSavesDeadline: boolean
}

export function roundTripSec(
  totalSec: number,
  eatSec: number,
  back: Walk | null,
  bufferSec: number,
): number | null {
  if (back === null) return null
  if (
    !Number.isFinite(totalSec) ||
    !Number.isFinite(eatSec) ||
    !Number.isFinite(bufferSec) ||
    !Number.isFinite(back.walkSec)
  ) {
    return null
  }
  return Math.round(totalSec + eatSec + back.walkSec + bufferSec)
}

export function evaluateDeadlineMode(
  totalSec: number,
  availableSec: number,
  eatSec: number,
  back: Walk | null,
  bufferSec: number,
  t: Translate,
): ModeDeadline {
  const trip = roundTripSec(totalSec, eatSec, back, bufferSec)
  if (trip === null) {
    return {
      roundTripSec: null,
      slackSec: null,
      onTime: null,
      label: t("Chưa xác định được đường về lớp"),
    }
  }
  const slackSec = Math.round(availableSec - trip)
  if (slackSec >= 0) {
    return {
      roundTripSec: trip,
      slackSec,
      onTime: true,
      label: slackSec === 0 ? t("Kịp vừa khít") : t(`Kịp (dư ${formatDuration(slackSec, t)})`, `On time (${formatDuration(slackSec, t)} to spare)`),
    }
  }
  return {
    roundTripSec: trip,
    slackSec,
    onTime: false,
    label: t(`Trễ ${formatDuration(Math.abs(slackSec), t)}`, `Late by ${formatDuration(Math.abs(slackSec), t)}`),
  }
}

export function evaluateDeadline(
  timing: DualTiming,
  availableSec: number,
  eatSec: number,
  back: Walk | null,
  bufferSec: number,
  t: Translate = vietnamese,
): DeadlineResult {
  const safeAvailable = Math.max(0, Math.round(availableSec))
  const safeEat = Math.max(0, Math.round(eatSec))
  const safeBuffer = Math.max(0, Math.round(bufferSec))
  const walkIn = evaluateDeadlineMode(timing.walkIn.totalSec, safeAvailable, safeEat, back, safeBuffer, t)
  const preOrder = evaluateDeadlineMode(timing.preOrder.totalSec, safeAvailable, safeEat, back, safeBuffer, t)

  return {
    availableSec: safeAvailable,
    eatSec: safeEat,
    bufferSec: safeBuffer,
    back,
    walkIn,
    preOrder,
    preOrderSavesDeadline: walkIn.onTime === false && preOrder.onTime === true,
  }
}
