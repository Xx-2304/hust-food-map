import { useI18n } from '../i18n'
import { formatDurationCompact, formatVnClock } from './format'
import type { StoreActivity } from './types'

export function StoreActivitySummary({ activity, compact = false }: { activity?: StoreActivity; compact?: boolean }) {
  const { t } = useI18n()
  if (!activity) return null

  return (
    <dl
      className={compact ? 'store-activity store-activity-compact' : 'store-activity'}
      aria-label={t('Tình trạng quán ước tính', 'Estimated shop activity')}
    >
      <div>
        <dt>{t('Lượt đến (15 phút)', 'Arrivals (15 min)')}</dt>
        <dd>{activity.arrivals}</dd>
      </div>
      <div>
        <dt>{t('Đang đợi', 'In line')}</dt>
        <dd>{activity.waiting}</dd>
      </div>
      <div>
        <dt>{t('Chờ đơn mới', 'Wait for a new order')}</dt>
        <dd>{formatDurationCompact(activity.waitSec, t)}</dd>
      </div>
      {activity.latestPreorder && (
        <div className="active-preorders">
          <dt>{t('Đơn đặt trước đang xử lý', 'Active pre-orders')}</dt>
          <dd>{activity.activePreorders}</dd>
          <dt>{t('Giờ xong đơn muộn nhất', 'Latest order ready at')}</dt>
          <dd>
            {formatVnClock(activity.latestPreorder.readyAtMs / 1000)}
            {' · '}{t('còn', 'in')} {formatDurationCompact(activity.latestPreorder.remainingSec, t)}
          </dd>
          <dt>{t('Chờ thêm do các đơn này', 'Extra wait from these orders')}</dt>
          <dd>+{formatDurationCompact(activity.preorderDelaySec, t)}</dd>
        </div>
      )}
    </dl>
  )
}
