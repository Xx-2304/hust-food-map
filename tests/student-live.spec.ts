import { expect, test } from '@playwright/test'

test('recalculates class arrival for the entire demo order', async ({ page }) => {
  const now = Date.parse('2026-12-21T06:10:00Z')
  await page.clock.setFixedTime(now)
  await page.route('**/api/preorders/estimate', (route) => {
    const { items } = route.request().postDataJSON()
    const readyAtMs = now + (items[0].quantity === 1 ? 2 : 70) * 60_000
    return route.fulfill({ json: { estimatedAtMs: now, readyAtMs } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Kịp giờ học/ }).click()
  await page.getByTestId('deadline-toggle').click()
  await page.getByLabel('Tiết tiếp theo', { exact: true }).selectOption('14:10')
  await page.getByRole('button', { name: 'Xác nhận', exact: true }).click()
  const card = page.getByTestId('store-card-osm-way-708550660')
  await card.getByRole('button', { name: 'Đặt trước', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/Kịp giờ học · Kịp/)).toBeVisible()
  await dialog.getByRole('spinbutton').fill('12')
  await expect(dialog.getByText(/Kịp giờ học · Trễ/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Xem lại đơn thử' }).click()
  await expect(dialog.getByText(/Kịp giờ học · Trễ/)).toBeVisible()
})

for (const width of [360, 1280]) {
  test.describe(`Current forecasts at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } })

    test('keeps forecast results and pre-orders available across midnight', async ({ page }) => {
      await page.clock.install({ time: new Date('2026-12-21T16:58:00Z') })
      await page.goto('/')
      await expect(page.getByText('23:58 · Giờ Việt Nam')).toBeVisible()
      const card = page.getByTestId('store-card-osm-way-708550660')
      await expect(card).toBeVisible()

      await page.clock.fastForward(3 * 60 * 1000)
      await expect(page.getByText('00:01 · Giờ Việt Nam')).toBeVisible()
      await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(20)
      await card.getByRole('button', { name: 'Đặt trước', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Xem lại đơn thử' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    })

    test('uses the confirmed class period as the deadline and updates as time passes', async ({ page }) => {
      await page.clock.install({ time: new Date('2026-12-21T06:10:00Z') }) // 13:10 in Vietnam.
      await page.goto('/')
      const card = page.getByTestId('store-card-osm-way-708550660')
      const verdict = page.getByTestId('deadline-badge-osm-way-708550660')
      await expect(verdict).toHaveCount(0)

      await page.getByRole('button', { name: /^Kịp giờ học/ }).click()
      await page.getByTestId('deadline-toggle').click()
      const period = page.getByLabel('Tiết tiếp theo', { exact: true })
      await expect(period.locator('optgroup[label="Buổi sáng"] option')).toHaveText([
        'Tiết 1 · 06:45', 'Tiết 2 · 07:30', 'Tiết 3 · 08:25', 'Tiết 4 · 09:20', 'Tiết 5 · 10:05', 'Tiết 6 · 11:00',
      ])
      await expect(period.locator('optgroup[label="Buổi chiều"] option')).toHaveText([
        'Tiết 1 · 12:30', 'Tiết 2 · 13:15', 'Tiết 3 · 14:10', 'Tiết 4 · 14:55', 'Tiết 5 · 16:00', 'Tiết 6 · 16:45',
      ])
      const eat = page.getByLabel('Thời gian ăn (phút)')
      const buffer = page.getByLabel('Thời gian dự phòng (phút)')
      const fields = await Promise.all([eat.boundingBox(), buffer.boundingBox()])
      expect(fields.every((field) => field && field.y === fields[0]?.y && field.height === fields[0]?.height)).toBe(true)
      await period.selectOption('12:30')
      await expect(page.getByRole('status')).toContainText('Tiết đã chọn bắt đầu vào ngày mai.')
      await period.selectOption('14:10')
      await expect(verdict).toHaveCount(0)
      await page.getByRole('button', { name: 'Xác nhận', exact: true }).click()
      await expect(period).toBeHidden()
      await expect(verdict).toContainText('Đặt trước: Kịp')
      await expect(verdict).toContainText('Gọi tại quán: Kịp')
      await card.getByRole('button', { name: 'Chi tiết & thực đơn' }).click()
      await expect(page.getByTestId('details-deadline')).toContainText('Kịp')
      await page.getByRole('button', { name: 'Quay lại danh sách' }).click()
      await page.clock.fastForward(61 * 60 * 1000)
      await expect(page.getByRole('status')).toContainText('Tiết bạn chọn đã bắt đầu.')
      await expect(verdict).toHaveCount(0)
    })
  })
}
