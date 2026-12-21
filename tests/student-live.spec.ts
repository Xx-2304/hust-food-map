import { expect, test } from '@playwright/test'

for (const width of [360, 1280]) {
  test.describe(`Current forecasts at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } })

    test('updates at the Vietnam midnight boundary and keeps real places browsable', async ({ page }) => {
      await page.clock.install({ time: new Date('2026-12-21T16:50:00Z') })
      await page.goto('/')
      await expect(page.getByText('23:50 · Giờ Việt Nam')).toBeVisible()
      await expect(page.getByTestId('store-card-osm-way-708550660')).toBeVisible()

      await page.clock.fastForward(11 * 60 * 1000)
      await expect(page.getByRole('status')).toContainText('07:00 đến 00:00')
      await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(0)
      await expect(page.getByText('46 Trần Đại Nghĩa')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    })

    test('shows timing for the next class only when a valid deadline is entered', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-21T12:15:00Z'))
      await page.goto('/')
      const card = page.getByTestId('store-card-osm-way-708550660')
      const verdict = page.getByTestId('deadline-badge-osm-way-708550660')
      await expect(verdict).toHaveCount(0)

      await page.getByRole('button', { name: /^Kịp giờ học/ }).click()
      await page.getByTestId('deadline-toggle').click()
      const remaining = page.getByLabel('Số phút còn lại')
      const eat = page.getByLabel('Thời gian ăn (phút)')
      const buffer = page.getByLabel('Thời gian dự phòng (phút)')
      const fields = await Promise.all([remaining.boundingBox(), eat.boundingBox(), buffer.boundingBox()])
      expect(fields.every((field) => field && field.y === fields[0]?.y && field.height === fields[0]?.height)).toBe(true)
      await remaining.fill('35')
      await expect(verdict).toContainText('Đặt trước: Kịp')
      await expect(verdict).toContainText('Gọi tại quán: Kịp')
      await page.getByLabel('Số phút còn lại').fill('')
      await expect(page.getByTestId('deadline-available-hint')).toBeVisible()
      await expect(verdict).toHaveCount(0)
      await page.getByLabel('Số phút còn lại').fill('35')
      await card.getByRole('button', { name: 'Chi tiết & thực đơn' }).click()
      await expect(page.getByTestId('details-deadline')).toContainText('Kịp')
    })
  })
}
