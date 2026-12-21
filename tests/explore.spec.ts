import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 } })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:15:00Z')) // 19:15 in Vietnam.
})

test('shows real places with simulated menu and forecasts after the old closing time', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('19:15 · Giờ Việt Nam')).toBeVisible()
  const cards = page.locator('[data-testid^="store-card-"]')
  await expect(cards).toHaveCount(20)
  await expect(cards.first()).toContainText('Đặt trước ngay')
  await expect(cards.first()).toContainText('Đến quán mới gọi')
  const activity = cards.first().getByRole('definition').first()
  await expect(activity).toHaveText(/^[0-9]+$/)
  await expect(cards.first()).toContainText('Đang đợi')
  await expect(cards.first()).toContainText('Chờ hiện tại')
  await expect(page.getByText(/100\.000 đơn hàng|sai số trung bình|ca trưa 11:30/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('searches real shop names and addresses and preserves filters after details', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })
  const budget = page.getByLabel('Ngân sách tối đa (VND)')
  await search.fill('46 tran dai nghia')
  const cards = page.locator('[data-testid^="store-card-"]')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('46 Trần Đại Nghĩa')
  await budget.fill('60000')
  await cards.first().getByRole('button', { name: 'Chi tiết & thực đơn' }).click()
  await expect(page.getByRole('heading', { name: 'Kombo', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '46 Trần Đại Nghĩa' })).toHaveAttribute(
    'href', 'https://www.openstreetmap.org/way/708550660',
  )
  await expect(page.getByRole('heading', { name: 'Thực đơn mô phỏng' })).toBeVisible()
  await page.getByRole('button', { name: 'Quay lại danh sách' }).click()
  await expect(search).toHaveValue('46 tran dai nghia')
  await expect(budget).toHaveValue('60000')
})

test('shows no matches and allows relaxing a budget constraint', async ({ page }) => {
  await page.goto('/')
  const budget = page.getByLabel('Ngân sách tối đa (VND)')
  await budget.fill('1000')
  await expect(page.getByTestId('empty-state')).toBeVisible()
  await expect(budget).toHaveValue('1000')
  await page.getByRole('button', { name: 'Bỏ giới hạn ngân sách' }).click()
  await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(20)
})

test('has a settings gear and remembers the selected language after reload', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('img', { name: 'HUST' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
  const settings = page.getByRole('button', { name: 'Cài đặt' })
  await expect(settings.locator('svg')).toBeVisible()
  await settings.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Ngôn ngữ')).toHaveValue('vi')
  await dialog.getByLabel('Ngôn ngữ').selectOption('en')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('searchbox', { name: 'Search for a dish or place' })).toBeVisible()

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'Settings' }).click()
  await dialog.getByLabel('Language').selectOption('vi')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })).toBeVisible()
})

test('shows a demo QR and submits the order only after payment confirmation', async ({ page }) => {
  let submissions = 0
  await page.route('**/api/preorders', async (route) => {
    const order = route.request().postDataJSON()
    expect(order).toMatchObject({ store: 'osm-way-708550660', quantity: 2 })
    expect(order.id).toMatch(/^[a-f0-9]{32}$/)
    submissions += 1
    await route.fulfill({ status: 201, json: { readyAtMs: Date.parse('2026-12-21T12:20:00Z') } })
  })
  await page.goto('/')
  const card = page.getByTestId('store-card-osm-way-708550660')
  await card.getByRole('button', { name: 'Đặt trước', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Số phần').selectOption('2')
  await dialog.getByRole('button', { name: 'Hiện mã QR' }).click()
  await expect(dialog.getByRole('img', { name: /Mã QR demo/ })).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Mở liên kết QR' })).toHaveAttribute(
    'href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  )
  expect(submissions).toBe(0)
  await dialog.getByRole('button', { name: 'Xác nhận thanh toán mô phỏng' }).click()
  await expect(dialog.getByRole('heading', { name: 'Đặt trước thành công' })).toBeVisible()
  await expect(dialog).toContainText('19:20')
  expect(submissions).toBe(1)
})
