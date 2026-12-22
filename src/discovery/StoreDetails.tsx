import { useState } from 'react'
import { useI18n } from '../i18n'
import { StoreActivitySummary } from './StoreActivitySummary'
import type { DeadlineResult } from './deadline'
import {
  LOAD_META,
  TREND_META,
  UNAVAILABLE_META,
  formatDuration,
  formatVnClock,
  formatVnd,
} from './format'
import type {
  MenuItem,
  Store,
  StoreActivity,
  StoreHit,
  Trend10m,
  UnavailableStore,
  Walk,
} from './types'

export interface StoreDetailsProps {
  hit: StoreHit | null
  unavailable?: UnavailableStore | null
  fallbackWalk?: Walk | null
  fallbackTrend10m?: Trend10m | null
  store: Store
  activity?: StoreActivity
  menu: MenuItem[]
  orderMode?: 'pre_order' | 'walk_in'
  originLabel?: string
  deadline?: DeadlineResult | null
  nextClassLabel?: string
  backLabel?: string
  onBack: () => void
  onShowRoute: () => void
  onPreorder?: (items: MenuItem[], onPlaced?: () => void) => void
}

export function StoreDetails({
  hit,
  unavailable = null,
  fallbackWalk = null,
  fallbackTrend10m = null,
  store,
  activity,
  menu,
  orderMode = 'walk_in',
  originLabel = "Điểm xuất phát",
  deadline = null,
  nextClassLabel = "Lớp tiếp theo",
  backLabel = "Quay lại danh sách",
  onBack,
  onShowRoute,
  onPreorder,
}: StoreDetailsProps) {
  const { t } = useI18n()
  const [selectedItems, setSelectedItems] = useState<string[]>([])
  const selectedDishes = menu.filter((item) => selectedItems.includes(item.item))
  const walk = hit?.walk ?? unavailable?.walk ?? fallbackWalk
  const isFilteredOut = !hit && !unavailable
  const loadLevel = hit?.loadLevel ?? unavailable?.loadLevel ?? 'closed'
  const trend10m = hit?.trend10m ?? (unavailable?.reason === 'missing_snapshot' ? null : unavailable?.trend10m) ?? fallbackTrend10m
  const statusLabel = isFilteredOut
    ? t('Ngoài lọc hiện tại')
    : unavailable?.reason === 'outside_hours'
      ? t('Ngoài giờ dự báo', 'Outside forecast hours')
      : unavailable?.reason === 'missing_snapshot'
        ? unavailable.label
        : t(LOAD_META[loadLevel].label)
  const trendInfo = trend10m ? TREND_META[trend10m.direction] : null
  const unavailableInfo = unavailable ? UNAVAILABLE_META[unavailable.reason] : null

  function openPreorder() {
    if (selectedDishes.length) onPreorder?.(selectedDishes, () => setSelectedItems([]))
    else if (hit) onPreorder?.([hit.item])
  }

  return (
    <div className="store-details">
      <button
        type="button"
        onClick={onBack}
        className="ui-button ui-button-secondary store-details-back gap-2"
      >
        <span aria-hidden="true">←</span>
        <span>{t(backLabel)}</span>
      </button>

      <section className="surface-panel">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="store-details-title mt-1">{store.name}</h2>
          </div>
          <span
            className="store-status"
          >
            {statusLabel}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-600">
          {store.address && (
            <a className="underline underline-offset-2" href={store.source_url} target="_blank" rel="noreferrer">
              {store.address}
            </a>
          )}
          {walk && (
            <span className="tabular-nums">
              {t(`Đi bộ từ ${t(originLabel)}:`, `Walk from ${t(originLabel)}:`)}{' '}
              <strong className="font-semibold text-slate-800">
                {walk.meters} m (~{formatDuration(walk.walkSec, t)})
              </strong>
            </span>
          )}
        </div>

        {trend10m && trendInfo && (
          <div className="mt-3">
            <span
              className="store-trend"
            >
              <span aria-hidden="true">{trendInfo.icon}</span>
              <span>{trend10m.label}</span>
            </span>
          </div>
        )}

        <StoreActivitySummary activity={activity} />

        <div className="details-actions mt-4">
          <button type="button" onClick={onShowRoute} className="ui-button ui-button-secondary">
            {t('Xem đường đi')}
          </button>
          {onPreorder && (hit || selectedDishes.length > 0) && (
            <button type="button" onClick={openPreorder} className="ui-button ui-button-primary">
              {t('Đặt trước')}
            </button>
          )}
        </div>

      </section>

      {hit ? (
        <section className="surface-panel">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="menu-heading">
              {t('Giờ nhận 1 phần', 'Pickup time for 1 portion')} · {hit.item.name}
            </h3>
            <span className="text-sm font-bold tabular-nums text-slate-900">
              {formatVnd(hit.totalPriceVnd, t)}
            </span>
          </div>

          {hit.item.required_vnd > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              {t(
                `Bao gồm giá niêm yết ${formatVnd(hit.item.price_vnd, t)} + phụ phí bắt buộc ${formatVnd(hit.item.required_vnd, t)}.`,
                `Includes ${formatVnd(hit.item.price_vnd, t)} plus a ${formatVnd(hit.item.required_vnd, t)} required fee.`,
              )}
            </p>
          )}

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div
              className="forecast-option p-3"
              data-priority={orderMode === 'pre_order'}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="forecast-label">
                  {t("Đặt trước ngay")}
                </p>
                {orderMode === 'pre_order' && (
                  <span className="store-status">
                    {t("Đang ưu tiên")}
                  </span>
                )}
              </div>
              <p className="forecast-time mt-2">
                {formatVnClock(hit.timing.preOrder.readyAtUtcSec)}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {t("Tổng thời gian:", "Total time:")} {formatDuration(hit.timing.preOrder.totalSec, t)}
              </p>
              <dl className="mt-2.5 space-y-1 border-t border-[var(--line)] pt-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">{t("Gợi ý xuất phát")}</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    {hit.timing.preOrder.leaveInSec <= 0
                      ? t("Xuất phát ngay")
                      : t('Sau', 'In') + ` ${formatDuration(hit.timing.preOrder.leaveInSec, t)} (${formatVnClock(hit.timing.preOrder.leaveAtUtcSec)})`}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">{t("Bếp sẵn sàng sau")}</dt>
                  <dd className="font-medium tabular-nums">
                    {formatDuration(hit.timing.preOrder.kitchenReadySec, t)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">{t("Chờ nếu đi đúng giờ")}</dt>
                  <dd className="font-semibold tabular-nums">{t("0 phút")}</dd>
                </div>
                {hit.timing.preOrder.waitIfLeaveNowSec > 0 && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--muted)]">{t("Chờ nếu đi ngay")}</dt>
                    <dd className="tabular-nums">
                      {formatDuration(hit.timing.preOrder.waitIfLeaveNowSec, t)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--muted)]">{t("Trao món cuối")}</dt>
                  <dd className="tabular-nums">{formatDuration(hit.timing.finalHandoffSec, t)}</dd>
                </div>
              </dl>
            </div>

            <div
              className="forecast-option p-3"
              data-priority={orderMode === 'walk_in'}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="forecast-label">
                  {t("Gọi tại quán")}
                </p>
                {orderMode === 'walk_in' && (
                  <span className="store-status">
                    {t("Đang ưu tiên")}
                  </span>
                )}
              </div>
              <p className="forecast-time mt-2">
                {formatVnClock(hit.timing.walkIn.readyAtUtcSec)}
              </p>
              <p className="text-xs text-slate-700">
                {t("Tổng thời gian:", "Total time:")} {formatDuration(hit.timing.walkIn.totalSec, t)}
              </p>
              <dl className="mt-2.5 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-800">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">{t("Đi bộ tới quán")}</dt>
                  <dd className="font-medium tabular-nums">
                    {formatDuration(hit.timing.walkSec, t)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{t('Chờ tại quầy', 'Counter wait')}</dt>
                  <dd className="font-medium tabular-nums">{formatDuration(hit.timing.walkIn.waitAtStoreSec, t)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{t('Chuẩn bị món', 'Preparation')}</dt>
                  <dd className="font-medium tabular-nums">{formatDuration(hit.timing.walkIn.serviceSec, t)}</dd>
                </div>
              </dl>
            </div>
          </div>

          {(hit.comparisonReason || hit.timing.savedWaitSec > 0) && (
            <p className="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800">
              {hit.comparisonReason ??
                t(
                  `Nếu chọn đặt trước và xuất phát đúng giờ, bạn tránh chờ ${formatDuration(hit.timing.savedWaitSec, t)} tại quầy.`,
                  `Pre-order and leave on time to save ${formatDuration(hit.timing.savedWaitSec, t)} at the counter.`,
                )}
            </p>
          )}

          {deadline && (
            <div
              data-testid="details-deadline"
              className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="forecast-label">
                  {t('Tính giờ đến lớp', 'Check class arrival time')} ({t(nextClassLabel)})
                </h4>
                <span className="text-[11px] tabular-nums text-slate-600">
                  {t('Còn', 'Left')} {formatDuration(deadline.availableSec, t)} · {t('ăn', 'eating')}{' '}
                  {formatDuration(deadline.eatSec, t)} · {t('dự phòng', 'buffer')} {formatDuration(deadline.bufferSec, t)}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                {deadline.back
                  ? `${t('Quãng về lớp:', 'Walk back to class:')} ${deadline.back.meters} m (~${formatDuration(deadline.back.walkSec, t)})`
                  : t("Chưa xác định được đường về lớp")}
              </p>

              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div
                  className="forecast-option text-xs"
                >
                  <p className="text-[11px] font-semibold">{t("Đặt trước ngay")}</p>
                  <p className="mt-0.5 font-bold">{deadline.preOrder.label}</p>
                  {deadline.preOrder.roundTripSec !== null && (
                    <p className="mt-0.5 text-[11px] opacity-90 tabular-nums">
                      {t("Tổng khứ hồi:", "Round trip:")} {formatDuration(deadline.preOrder.roundTripSec, t)}
                    </p>
                  )}
                </div>

                <div
                  className="forecast-option text-xs"
                >
                  <p className="text-[11px] font-semibold">{t("Gọi tại quán")}</p>
                  <p className="mt-0.5 font-bold">{deadline.walkIn.label}</p>
                  {deadline.walkIn.roundTripSec !== null && (
                    <p className="mt-0.5 text-[11px] opacity-90 tabular-nums">
                      {t("Tổng khứ hồi:", "Round trip:")} {formatDuration(deadline.walkIn.roundTripSec, t)}
                    </p>
                  )}
                </div>
              </div>

              {deadline.preOrderSavesDeadline && (
                <p className="store-reason">
                  {t("Nên đặt trước để kịp giờ học.")}
                </p>
              )}
            </div>
          )}

        </section>
      ) : unavailable ? (
        <section className="surface-panel">
          <div className="flex flex-wrap items-center gap-2">
            {unavailableInfo && (
              <span
                className="store-status"
              >
                {t(unavailableInfo.badge)}
              </span>
            )}
            <h3 className="text-sm font-semibold text-slate-900">{unavailable.label}</h3>
          </div>
          {unavailable.detail && (
            <p className="mt-1.5 text-sm text-slate-600">{unavailable.detail}</p>
          )}
        </section>
      ) : (
        <section
          data-testid="filtered-out-note"
          className="surface-panel"
        >
          <p className="text-sm">{t('Không khớp bộ lọc hiện tại')}</p>
        </section>
      )}

      <section className="surface-panel" aria-labelledby="store-menu-heading">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="store-menu-heading" className="menu-heading">{t('Thực đơn', 'Menu')}</h3>
          <span className="text-xs text-slate-500">{t(`${menu.length} món`, `${menu.length} dishes`)}</span>
        </div>

        <ul className="mt-3 divide-y divide-[var(--line)]">
          {menu.map((item) => {
            const total = item.price_vnd + item.required_vnd
            const selected = selectedItems.includes(item.item)
            return (
              <li key={item.item} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <span className="text-sm font-semibold">{item.name}</span>
                  {item.required_vnd > 0 && (
                    <p className="mt-0.5 text-xs text-amber-800">
                      {t('Gồm phụ phí', 'Includes required fee')}: {formatVnd(item.required_vnd, t)}
                    </p>
                  )}
                </div>
                <div className="menu-item-actions">
                  <span className="shrink-0 text-sm font-bold tabular-nums">{formatVnd(total, t)}</span>
                  {onPreorder && (
                    <button
                      type="button"
                      className="ui-choice"
                      aria-pressed={selected}
                      aria-label={t(`Chọn ${item.name}`, `Select ${item.name}`)}
                      onClick={() => setSelectedItems((current) => current.includes(item.item)
                        ? current.filter((key) => key !== item.item)
                        : [...current, item.item])}
                    >
                      {selected ? t('Đã chọn', 'Selected') : t('Thêm', 'Add')}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        {onPreorder && selectedDishes.length > 0 && (
          <div className="menu-order-action">
            <button type="button" onClick={openPreorder} className="ui-button ui-button-primary w-full">
              {t(`Đặt ${selectedDishes.length} món`, `Order ${selectedDishes.length} ${selectedDishes.length === 1 ? 'dish' : 'dishes'}`)}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
