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
  CampusNode,
  Filter,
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
  filteredOut?: boolean
  fallbackWalk?: Walk | null
  fallbackTrend10m?: Trend10m | null
  store: Store
  menu: MenuItem[]
  mode: Filter['mode']
  orderMode?: Filter['orderMode']
  originLabel?: string
  nodesById?: Map<string, CampusNode>
  soldOutIds?: Set<string>
  routePreviewOpen?: boolean
  deadline?: DeadlineResult | null
  nextClassLabel?: string
  backLabel?: string
  onBack: () => void
  onShowRoute: () => void
}

export function StoreDetails({
  hit,
  unavailable = null,
  filteredOut = false,
  fallbackWalk = null,
  fallbackTrend10m = null,
  store,
  menu,
  mode,
  orderMode = 'walk_in',
  originLabel = 'Điểm xuất phát',
  nodesById,
  soldOutIds,
  routePreviewOpen = false,
  deadline = null,
  nextClassLabel = 'Lớp tiếp theo',
  backLabel = 'Quay lại danh sách',
  onBack,
  onShowRoute,
}: StoreDetailsProps) {
  const walk = hit?.walk ?? unavailable?.walk ?? fallbackWalk
  const isFilteredOutOpen = !hit && !unavailable && filteredOut
  const loadLevel = hit?.loadLevel ?? unavailable?.loadLevel ?? 'closed'
  const trend10m = hit?.trend10m ?? unavailable?.trend10m ?? fallbackTrend10m
  const badgeInfo = isFilteredOutOpen
    ? {
        label: 'Ngoài lọc hiện tại',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
      }
    : LOAD_META[loadLevel]
  const trendInfo = trend10m ? TREND_META[trend10m.direction] : null
  const unavailableInfo = unavailable ? UNAVAILABLE_META[unavailable.reason] : null

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition hover:border-slate-400 hover:bg-slate-50 active:bg-slate-100"
      >
        <span aria-hidden="true">←</span>
        <span>{backLabel}</span>
      </button>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {store.store_type} · {store.lanes} quầy phục vụ
            </p>
            <h2 className="mt-0.5 text-xl font-bold text-slate-900">{store.name}</h2>
          </div>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${badgeInfo.className}`}
          >
            {badgeInfo.label}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-600">
          <span className="tabular-nums">
            Giờ mở cửa:{' '}
            <strong className="font-semibold text-slate-800">
              {store.opens_local}–{store.closes_local}
            </strong>
          </span>
          {walk && (
            <span className="tabular-nums">
              Đi bộ từ {originLabel}:{' '}
              <strong className="font-semibold text-slate-800">
                {walk.meters} m (~{formatDuration(walk.walkSec)})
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
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-red-800 active:bg-red-900 sm:w-auto"
          >
            <span>Xem đường đi</span>
          </button>
        </div>

        {routePreviewOpen && (
          <div
            data-testid="route-preview"
            className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950"
          >
            {walk ? (
              <div className="space-y-1.5">
                <p className="font-semibold">
                  Lộ trình đi bộ từ {originLabel} → {store.name} ({walk.meters} m · ~
                  {formatDuration(walk.walkSec)})
                </p>
                <p className="text-xs leading-relaxed text-sky-900">
                  {walk.nodes
                    .map((nodeId) => nodesById?.get(nodeId)?.label ?? nodeId)
                    .join(' → ')}
                </p>
                <p className="text-xs text-sky-800">Tốc độ đi bộ ước tính: 1,2 m/s.</p>
              </div>
            ) : (
              <p className="text-xs font-medium text-sky-900">
                Hiện chưa tìm thấy đường đi bộ nối từ {originLabel} đến {store.name}.
              </p>
            )}
          </div>
        )}
      </section>

      {hit ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Đối chiếu 2 cách lấy món: {hit.item.name}
            </h3>
            <span className="text-sm font-bold tabular-nums text-slate-900">
              {formatVnd(hit.totalPriceVnd)}
            </span>
          </div>

          {hit.item.required_vnd > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              Bao gồm giá niêm yết {formatVnd(hit.item.price_vnd)} + phụ phí bắt buộc{' '}
              {formatVnd(hit.item.required_vnd)}.
            </p>
          )}

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div
              className={`rounded-xl border p-3 ${
                orderMode === 'pre_order'
                  ? 'border-emerald-400 bg-emerald-50/80 ring-1 ring-emerald-300'
                  : 'border-emerald-200 bg-emerald-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                  Đặt trước ngay
                </p>
                {orderMode === 'pre_order' && (
                  <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                    Đang ưu tiên
                  </span>
                )}
              </div>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-950">
                {formatVnClock(hit.timing.preOrder.readyAtUtcSec)}
              </p>
              <p className="text-xs text-emerald-900">
                Tổng thời gian: {formatDuration(hit.timing.preOrder.totalSec)}
              </p>
              <dl className="mt-2.5 space-y-1 border-t border-emerald-200/80 pt-2 text-xs text-emerald-950">
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">Gợi ý xuất phát</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    {hit.timing.preOrder.leaveInSec <= 0
                      ? 'Xuất phát ngay'
                      : `Sau ${formatDuration(hit.timing.preOrder.leaveInSec)} (${formatVnClock(hit.timing.preOrder.leaveAtUtcSec)})`}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">Bếp sẵn sàng sau</dt>
                  <dd className="font-medium tabular-nums">
                    {formatDuration(hit.timing.preOrder.kitchenReadySec)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">Chờ nếu đi đúng giờ</dt>
                  <dd className="font-semibold tabular-nums">0 phút</dd>
                </div>
                {hit.timing.preOrder.waitIfLeaveNowSec > 0 && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-emerald-800">Chờ nếu đi ngay</dt>
                    <dd className="tabular-nums">
                      {formatDuration(hit.timing.preOrder.waitIfLeaveNowSec)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-800">Trao món cuối</dt>
                  <dd className="tabular-nums">{hit.timing.finalHandoffSec} giây</dd>
                </div>
              </dl>
            </div>

            <div
              className={`rounded-xl border p-3 ${
                orderMode === 'walk_in'
                  ? 'border-red-300 bg-slate-50 ring-1 ring-red-200'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Đến quán mới gọi
                </p>
                {orderMode === 'walk_in' && (
                  <span className="rounded-full bg-red-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                    Đang ưu tiên
                  </span>
                )}
              </div>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {formatVnClock(hit.timing.walkIn.readyAtUtcSec)}
              </p>
              <p className="text-xs text-slate-700">
                Tổng thời gian: {formatDuration(hit.timing.walkIn.totalSec)}
              </p>
              <dl className="mt-2.5 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-800">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Đi bộ tới quán</dt>
                  <dd className="font-medium tabular-nums">
                    {formatDuration(hit.timing.walkSec)}
                  </dd>
                </div>
                {hit.timing.source === 'demo_snapshot' ? (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-600">Chờ hàng đợi tại quầy</dt>
                      <dd className="font-medium tabular-nums">
                        {formatDuration(hit.timing.walkIn.waitAtStoreSec)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-600">Làm món & trao món</dt>
                      <dd className="font-medium tabular-nums">
                        {formatDuration(hit.timing.walkIn.serviceSec)}
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-600">Tổng thời gian tại quầy</dt>
                      <dd className="font-medium tabular-nums">
                        {formatDuration(hit.timing.walkIn.atCounterSec)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-600">Ước tính chờ thêm</dt>
                      <dd className="tabular-nums">
                        ~{formatDuration(hit.timing.walkIn.waitAtStoreSec)}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </div>
          </div>

          {(hit.comparisonReason || hit.timing.savedWaitSec > 0) && (
            <p className="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800">
              {hit.comparisonReason ??
                `Nếu chọn đặt trước và xuất phát đúng giờ, bạn tránh chờ ${formatDuration(hit.timing.savedWaitSec)} tại quầy.`}
            </p>
          )}

          <p className="mt-2 text-[11px] text-slate-500">
            Nguồn dự báo:{' '}
            {hit.timing.source === 'live_ml'
              ? 'Mô hình học máy trực tiếp từ 100.000 đơn giả lập'
              : 'Ảnh chụp trạng thái quầy theo kịch bản demo giả lập'}
            {mode === 'live' ? ' (chế độ Hiện tại).' : '.'}
          </p>

          {deadline && (
            <div
              data-testid="details-deadline"
              className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Kiểm tra kịp giờ về lớp ({nextClassLabel})
                </h4>
                <span className="text-[11px] tabular-nums text-slate-600">
                  Còn {formatDuration(deadline.availableSec)} · ăn {formatDuration(deadline.eatSec)}{' '}
                  · dự phòng {formatDuration(deadline.bufferSec)}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                {deadline.back
                  ? `Quãng về lớp: ${deadline.back.meters} m (~${formatDuration(deadline.back.walkSec)})`
                  : 'Chưa xác định được đường về lớp'}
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
                  <p className="text-[11px] font-semibold">Đặt trước ngay</p>
                  <p className="mt-0.5 font-bold">{deadline.preOrder.label}</p>
                  {deadline.preOrder.roundTripSec !== null && (
                    <p className="mt-0.5 text-[11px] opacity-90 tabular-nums">
                      Tổng khứ hồi: {formatDuration(deadline.preOrder.roundTripSec)}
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
                  <p className="text-[11px] font-semibold">Đến quán mới gọi</p>
                  <p className="mt-0.5 font-bold">{deadline.walkIn.label}</p>
                  {deadline.walkIn.roundTripSec !== null && (
                    <p className="mt-0.5 text-[11px] opacity-90 tabular-nums">
                      Tổng khứ hồi: {formatDuration(deadline.walkIn.roundTripSec)}
                    </p>
                  )}
                </div>
              </div>

              {deadline.preOrderSavesDeadline && (
                <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-1.5 text-xs font-medium text-emerald-900">
                  Đặt trước giúp bạn kịp giờ về lớp trong khi đến quán mới gọi sẽ trễ.
                </p>
              )}
            </div>
          )}

          {hit.snapshot && (
            <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center text-xs">
              <div>
                <p className="text-slate-500">Đơn đang chờ</p>
                <p className="font-bold tabular-nums text-slate-900">
                  {hit.snapshot.queued_orders}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Bếp đang bận</p>
                <p className="font-bold tabular-nums text-slate-900">
                  {hit.snapshot.busy_stations}/{hit.snapshot.active_stations}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Hàng đợi ước tính</p>
                <p className="font-bold tabular-nums text-slate-900">
                  {formatDuration(hit.snapshot.estimated_queue_s)}
                </p>
              </div>
            </div>
          )}
        </section>
      ) : unavailable ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            {unavailableInfo && (
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${unavailableInfo.className}`}
              >
                {unavailableInfo.badge}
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
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {isFilteredOutOpen ? 'Ngoài lọc hiện tại' : 'Đóng cửa & ngoài lọc'}
            </span>
            <h3 className="text-sm font-semibold text-slate-900">
              {isFilteredOutOpen ? 'Không khớp bộ lọc hiện tại' : 'Quán hiện không mở bán'}
            </h3>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            {isFilteredOutOpen
              ? 'Quán đang mở nhưng không khớp bộ lọc hiện tại (ví dụ từ khóa hoặc loại món).'
              : 'Quán hiện đang tạm đóng hoặc ngoài giờ phục vụ và cũng không khớp bộ lọc hiện tại.'}
          </p>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900">Thực đơn đầy đủ</h3>
          <span className="text-xs text-slate-500">{menu.length} món</span>
        </div>

        <ul className="mt-3 divide-y divide-slate-100">
          {menu.map((item) => {
            const total = item.price_vnd + item.required_vnd
            const isSoldOut = mode === 'demo' && (soldOutIds?.has(item.item) ?? false)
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
                    <span
                      className={`text-sm font-semibold ${
                        isSoldOut ? 'text-slate-400 line-through' : 'text-slate-900'
                      }`}
                    >
                      {item.name}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {item.category}
                    </span>
                    {isSoldOut && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        Hết món
                      </span>
                    )}
                    {isHighlighted && (
                      <span className="rounded-full bg-red-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                        Đang khớp
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    Chuẩn bị cơ bản: ~{formatDuration(item.service_s)}
                    {item.required_vnd > 0 && (
                      <span className="ml-1.5 font-medium text-amber-800">
                        · Giá gốc {formatVnd(item.price_vnd)} + phụ phí bắt buộc{' '}
                        {formatVnd(item.required_vnd)}
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-sm font-bold tabular-nums ${
                    isSoldOut ? 'text-slate-400' : 'text-slate-900'
                  }`}
                >
                  {formatVnd(total)}
                </span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
