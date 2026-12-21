import { useI18n } from '../i18n'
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
  menu: MenuItem[]
  orderMode?: 'pre_order' | 'walk_in'
  originLabel?: string
  deadline?: DeadlineResult | null
  nextClassLabel?: string
  backLabel?: string
  onBack: () => void
  onShowRoute: () => void
}

export function StoreDetails({
  hit,
  unavailable = null,
  fallbackWalk = null,
  fallbackTrend10m = null,
  store,
  menu,
  orderMode = 'walk_in',
  originLabel = "Điểm xuất phát",
  deadline = null,
  nextClassLabel = "Lớp tiếp theo",
  backLabel = "Quay lại danh sách",
  onBack,
  onShowRoute,
}: StoreDetailsProps) {
  const { t } = useI18n()
  const walk = hit?.walk ?? unavailable?.walk ?? fallbackWalk
  const isFilteredOut = !hit && !unavailable
  const loadLevel = hit?.loadLevel ?? unavailable?.loadLevel ?? 'closed'
  const trend10m = hit?.trend10m ?? unavailable?.trend10m ?? fallbackTrend10m
  const badgeInfo = isFilteredOut || unavailable?.reason === 'outside_hours'
    ? {
        label: isFilteredOut ? t('Ngoài lọc hiện tại') : t('Ngoài giờ dự báo', 'Outside forecast hours'),
        className: 'bg-slate-100 text-slate-700 border-slate-300',
      }
    : LOAD_META[loadLevel]
  const trendInfo = trend10m ? TREND_META[trend10m.direction] : null
  const unavailableInfo = unavailable ? UNAVAILABLE_META[unavailable.reason] : null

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
            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${badgeInfo.className}`}
          >
            {t(badgeInfo.label)}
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
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium ${trendInfo.className}`}
            >
              <span aria-hidden="true">{trendInfo.icon}</span>
              <span>{trend10m.label}</span>
            </span>
          </div>
        )}

        <div className="mt-4">
          <button
            type="button"
            onClick={onShowRoute}
            className="ui-button ui-button-primary w-full sm:w-auto"
          >
            <span>{t("Xem đường đi")}</span>
          </button>
        </div>

      </section>

      {hit ? (
        <section className="surface-panel">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="menu-heading">
              {t("Đối chiếu 2 cách lấy món:", "Compare pickup options:")} {hit.item.name}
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
                  <span className="text-xs font-semibold text-[var(--accent-dark)]">
                    {t("Đang ưu tiên")}
                  </span>
                )}
              </div>
              <p className="forecast-time mt-2">
                {formatVnClock(hit.timing.preOrder.readyAtUtcSec)}
              </p>
              <p className="text-xs text-emerald-900">
                {t("Tổng thời gian:", "Total time:")} {formatDuration(hit.timing.preOrder.totalSec, t)}
              </p>
              <dl className="mt-2.5 space-y-1 border-t border-emerald-200/80 pt-2 text-xs text-emerald-950">
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">{t("Gợi ý xuất phát")}</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    {hit.timing.preOrder.leaveInSec <= 0
                      ? t("Xuất phát ngay")
                      : t('Sau', 'In') + ` ${formatDuration(hit.timing.preOrder.leaveInSec, t)} (${formatVnClock(hit.timing.preOrder.leaveAtUtcSec)})`}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">{t("Bếp sẵn sàng sau")}</dt>
                  <dd className="font-medium tabular-nums">
                    {formatDuration(hit.timing.preOrder.kitchenReadySec, t)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">{t("Chờ nếu đi đúng giờ")}</dt>
                  <dd className="font-semibold tabular-nums">{t("0 phút")}</dd>
                </div>
                {hit.timing.preOrder.waitIfLeaveNowSec > 0 && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-emerald-800">{t("Chờ nếu đi ngay")}</dt>
                    <dd className="tabular-nums">
                      {formatDuration(hit.timing.preOrder.waitIfLeaveNowSec, t)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">{t("Trao món cuối")}</dt>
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
                  {t("Đến quán mới gọi")}
                </p>
                {orderMode === 'walk_in' && (
                  <span className="text-xs font-semibold text-[var(--accent-dark)]">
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
                  {t("Kiểm tra kịp giờ về lớp", "Class timing")} ({t(nextClassLabel)})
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
                  className={`rounded-lg border px-2.5 py-2 text-xs ${
                    deadline.preOrder.onTime === true
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : deadline.preOrder.onTime === false
                        ? 'border-rose-200 bg-rose-50 text-rose-950'
                        : 'border-slate-200 bg-white text-slate-700'
                  }`}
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
                  className={`rounded-lg border px-2.5 py-2 text-xs ${
                    deadline.walkIn.onTime === true
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : deadline.walkIn.onTime === false
                        ? 'border-rose-200 bg-rose-50 text-rose-950'
                        : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <p className="text-[11px] font-semibold">{t("Đến quán mới gọi")}</p>
                  <p className="mt-0.5 font-bold">{deadline.walkIn.label}</p>
                  {deadline.walkIn.roundTripSec !== null && (
                    <p className="mt-0.5 text-[11px] opacity-90 tabular-nums">
                      {t("Tổng khứ hồi:", "Round trip:")} {formatDuration(deadline.walkIn.roundTripSec, t)}
                    </p>
                  )}
                </div>
              </div>

              {deadline.preOrderSavesDeadline && (
                <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-1.5 text-xs font-medium text-emerald-900">
                  {t("Đặt trước giúp bạn kịp giờ về lớp trong khi đến quán mới gọi sẽ trễ.")}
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
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${unavailableInfo.className}`}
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

      <section className="surface-panel">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="menu-heading">{t('Thực đơn mô phỏng', 'Simulated menu')}</h3>
          <span className="text-xs text-slate-500">{t(`${menu.length} món`, `${menu.length} dishes`)}</span>
        </div>

        <ul className="mt-3 divide-y divide-[var(--line)]">
          {menu.map((item) => {
            const total = item.price_vnd + item.required_vnd
            const isHighlighted = hit?.item.item === item.item
            return (
              <li
                key={item.item}
                className={`flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0 ${
                  isHighlighted ? '-mx-2 rounded-lg bg-red-50/60 px-2' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold">{item.name}</span>
                    {isHighlighted && (
                      <span className="text-xs font-semibold text-[var(--accent-dark)]">
                        {t("Đang khớp")}
                      </span>
                    )}
                  </div>
                  {item.required_vnd > 0 && (
                    <p className="mt-0.5 text-xs text-amber-800">
                      {t('Gồm phụ phí', 'Includes required fee')}: {formatVnd(item.required_vnd, t)}
                    </p>
                  )}
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums">
                  {formatVnd(total, t)}
                </span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
