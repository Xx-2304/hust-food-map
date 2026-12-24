import { useI18n } from '../i18n'
import type { DeadlineResult } from './deadline'
import {
  LOAD_META,
  TREND_META,
  formatDuration,
  formatDurationCompact,
  formatVnClock,
  formatVnd,
} from './format'
import { StoreActivitySummary } from './StoreActivitySummary'
import type { MenuItem, OrderMode, Store, StoreActivity, StoreHit } from './types'

export interface StoreCardProps {
  hit: StoreHit
  activity?: StoreActivity
  orderMode: OrderMode
  deadline?: DeadlineResult
  onShowMap: (storeId: string) => void
  onOpenDetails: (storeId: string) => void
  onPreorder: (store: Store, item: MenuItem) => void
}

export function StoreCard({
  hit,
  activity,
  orderMode,
  deadline,
  onShowMap,
  onOpenDetails,
  onPreorder,
}: StoreCardProps) {
  const { t } = useI18n()
  const loadInfo = LOAD_META[hit.loadLevel]
  const trendInfo = TREND_META[hit.trend10m.direction]
  const pre = hit.timing.preOrder
  const walkIn = hit.timing.walkIn

  return (
    <article
      data-testid={`store-card-${hit.store.store}`}
      className="store-card"
    >
      <div className="store-card-header">
        <div className="min-w-0">
          <h3 className="store-title">{hit.store.name}</h3>
          <p className="store-distance">
            {hit.store.address ?? t(hit.store.store_type)} · {hit.walk.meters} m (~
            {formatDuration(hit.walk.walkSec, t)})
          </p>
        </div>
        <span className="store-status" data-load={hit.loadLevel}>
          {t(loadInfo.label)}
        </span>
      </div>

      <StoreActivitySummary activity={activity} compact />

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
          <p className="mt-0.5 text-xs text-amber-800 tabular-nums">
            {t(
              `Giá gốc ${formatVnd(hit.item.price_vnd, t)} + ${formatVnd(hit.item.required_vnd, t)} phụ phí bắt buộc`,
              `${formatVnd(hit.item.price_vnd, t)} + ${formatVnd(hit.item.required_vnd, t)} required fee`,
            )}
          </p>
        )}
      </div>

      <div className="forecast-grid">
        <div className="forecast-option" data-priority={orderMode === 'pre_order'}>
          <p className="forecast-label">
            {t('Đặt trước ngay · 1 phần', 'Pre-order now · 1 portion')}
          </p>
          <p className="forecast-time">
            {formatVnClock(pre.readyAtUtcSec)}
          </p>
          <p className="forecast-detail">
            {pre.leaveInSec <= 0
              ? t('Xuất phát ngay')
              : t(
                  `Đi sau ${formatDurationCompact(pre.leaveInSec, t)} (${formatVnClock(pre.leaveAtUtcSec)})`,
                  `Leave in ${formatDurationCompact(pre.leaveInSec, t)} (${formatVnClock(pre.leaveAtUtcSec)})`,
                )}
          </p>
          <p className="forecast-detail forecast-caption">
            {pre.leaveInSec > 0
              ? t('Chờ nếu đi đúng giờ: 0 phút')
              : t('Chờ quầy: 0 phút')}
          </p>
        </div>

        <div className="forecast-option" data-priority={orderMode === 'walk_in'}>
          <p className="forecast-label">
            {t('Gọi tại quán · 1 phần', 'Order at the shop · 1 portion')}
          </p>
          <p className="forecast-time">
            {formatVnClock(walkIn.readyAtUtcSec)}
          </p>
          <p className="forecast-detail tabular-nums">
            {t('Đi bộ', 'Walk')} {formatDurationCompact(hit.timing.walkSec, t)} ·{' '}
            {t('Chờ', 'Wait')} {formatDurationCompact(walkIn.waitAtStoreSec, t)}
          </p>
          <p className="forecast-detail forecast-caption">
            {t('Tổng:', 'Total:')} {formatDuration(walkIn.totalSec, t)}
          </p>
        </div>
      </div>

      {hit.comparisonReason && (
        <p className="store-reason">
          {hit.comparisonReason}
        </p>
      )}

      {deadline && (
        <div
          data-testid={`deadline-badge-${hit.store.store}`}
          className="deadline-verdicts"
        >
          <span className="deadline-verdict" data-ontime={deadline.preOrder.onTime ?? undefined}>
            {t('Đặt trước')}: {deadline.preOrder.label}
          </span>
          <span className="deadline-verdict" data-ontime={deadline.walkIn.onTime ?? undefined}>
            {t('Gọi tại quán')}: {deadline.walkIn.label}
          </span>
        </div>
      )}

      <div className="store-footer">
        <span className="store-trend">
          <span aria-hidden="true">{trendInfo.icon}</span>
          <span>{hit.trend10m.label}</span>
        </span>
        <div className="store-actions">
          <button
            type="button"
            onClick={() => onShowMap(hit.store.store)}
            className="ui-button ui-button-secondary"
          >
            {t('Bản đồ')}
          </button>
          <button
            type="button"
            onClick={() => onOpenDetails(hit.store.store)}
            className="ui-button ui-button-secondary"
          >
            {t('Chi tiết & thực đơn')}
          </button>
          <button
            type="button"
            className="ui-button ui-button-primary store-order-action"
            onClick={() => onPreorder(hit.store, hit.item)}
          >
            {t('Đặt trước')}
          </button>
        </div>
      </div>
    </article>
  )
}
