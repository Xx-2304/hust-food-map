import { useI18n } from '../i18n'
import { formatDurationCompact } from './formatValues'
import type { StoreActivity } from './types'

export function StoreActivitySummary({ activity }: { activity?: StoreActivity }) {
  const { t } = useI18n()
  if (!activity) return null

  return (
    <dl className="store-activity" aria-label={t('Tình trạng quán ước tính', 'Estimated shop activity')}>
      <div>
        <dt>{t('Lượt đến (15 phút)', 'Arrivals (15 min)')}</dt>
        <dd>{activity.arrivals}</dd>
      </div>
      <div>
        <dt>{t('Đang đợi', 'In line')}</dt>
        <dd>{activity.waiting}</dd>
      </div>
      <div>
        <dt>{t('Chờ hiện tại', 'Wait now')}</dt>
        <dd>{formatDurationCompact(activity.waitSec, t)}</dd>
      </div>
      {activity.activePreorders > 0 && (
        <div className="active-preorders">
          <dt>{t('Đơn đặt trước đang xử lý', 'Active pre-orders')}</dt>
          <dd>{activity.activePreorders}</dd>
        </div>
      )}
    </dl>
  )
}
