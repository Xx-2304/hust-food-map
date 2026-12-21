import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 } })

test.describe('Explore student discovery UI', () => {
  test('shows disclaimer, handles default mode and operating hours, and renders 10 stores cleanly at 360px', async ({ page }) => {
    await page.goto('/')

    await expect(
      page.getByText('Dữ liệu quán & dự báo là giả lập · Bản đồ nền OpenStreetMap'),
    ).toBeVisible()

    // Wait until either the live operating-hours banner or store cards finish loading.
    const tryLunchBtn = page
      .getByRole('status')
      .getByRole('button', { name: 'Xem thử ca trưa 11:30' })
    const cards = page.locator('[data-testid^="store-card-"]')
    await expect(tryLunchBtn.or(cards.first())).toBeVisible()

    if (await tryLunchBtn.isVisible()) {
      await expect(page.getByText('Ngoài giờ phục vụ (07:00–18:00 giờ Việt Nam)')).toBeVisible()
      await tryLunchBtn.click()
    }

    await expect(cards).toHaveCount(10)

    // Ensure no horizontal overflow on 360px mobile viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflow).toBe(false)
  })

  test('compares pre-order vs walk-in, reranks in rush, enforces mandatory fee, and preserves filters after details', async ({ page }) => {
    await page.goto('/')

    // Switch to demo quiet 11:30
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()

    // Search "com ga" and set budget 35.000
    const searchInput = page.getByLabel('Tìm món hoặc quán')
    await searchInput.fill('com ga')
    const budgetInput = page.getByLabel('Ngân sách tối đa (VND)')
    await budgetInput.fill('35000')

    const cards = page.locator('[data-testid^="store-card-"]')
    await expect(cards).toHaveCount(3)

    // First hit in quiet is Cơm Sân Trường (A)
    await expect(cards.nth(0)).toContainText('Cơm Sân Trường')
    await expect(cards.nth(0)).toContainText('Đặt trước')
    await expect(cards.nth(0)).toContainText('Đến quán mới gọi')
    await expect(cards.nth(0)).toContainText('10 phút tới')

    // Switch to rush (11:30): Cơm Nhà Bếp Nhỏ (F) jumps to #1 above B and A
    await page.getByTestId('scenario-rush').click()
    await expect(cards.nth(0)).toContainText('Cơm Nhà Bếp Nhỏ')
    await expect(cards.nth(1)).toContainText('Bếp Góc Phố')
    await expect(cards.nth(2)).toContainText('Cơm Sân Trường')
    await expect(cards.nth(0)).toContainText('Cơm Sân Trường')
    await expect(cards.nth(0)).toContainText('xa hơn')

    // Cơm Sân Trường displays wait time (using unambiguous 's' for seconds) and pre-order departure hint
    await expect(cards.nth(0)).toContainText('Đi 4p21s + chờ 0s + làm 2p30s')
    await expect(cards.nth(0)).toContainText('Chờ quầy: 0 phút')
    const storeACard = page.getByTestId('store-card-A')
    await expect(storeACard).toContainText('Đi 1p08s + chờ 13p52s + làm 3p')
    await expect(storeACard).toContainText('Xuất phát sau')
    await expect(storeACard).toContainText('Chờ nếu đi đúng giờ: 0 phút')
    await expect(storeACard).not.toContainText('Chờ quầy: 0 phút')

    // Switch timestamp to 11:45: queue clears and Cơm Sân Trường returns to #1
    await page.getByTestId('time-900').click()
    await expect(cards.nth(0)).toContainText('Cơm Sân Trường')

    // Switch back to quiet 11:30 and reduce budget to 30.000
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()
    await budgetInput.fill('30000')

    await expect(cards).toHaveCount(1)
    await expect(cards.nth(0)).toContainText('Cơm Nhà Bếp Nhỏ')
    await expect(cards.nth(0)).toContainText('29.000đ')

    const unavailable = page.getByTestId('unavailable-section')
    await expect(unavailable).toContainText('Cơm Sân Trường')
    await expect(unavailable).toContainText('Vượt ngân sách')
    await expect(unavailable).toContainText('phụ phí bắt buộc')
    await expect(unavailable).toContainText('5.000')
    await expect(unavailable).toContainText('33.000đ')

    // Open StoreDetails for Cơm Nhà Bếp Nhỏ (hit)
    await cards.nth(0).getByRole('button', { name: /Chi tiết/ }).click()
    const main = page.locator('main')
    await expect(main.getByRole('heading', { name: 'Cơm Nhà Bếp Nhỏ' })).toBeVisible()
    await expect(main.getByText('07:00–18:00')).toBeVisible()
    await expect(main.getByText('Đặt trước ngay', { exact: true })).toBeVisible()
    await expect(main.getByText('Đến quán mới gọi', { exact: true })).toBeVisible()
    await expect(main.getByText(/10 phút tới/)).toBeVisible()

    // Click "Xem đường đi" and confirm route preview renders
    await page.getByRole('button', { name: 'Xem đường đi' }).click()
    await expect(page.getByTestId('route-preview')).toBeVisible()

    // Return to list: search input & origin must remain preserved
    await page.getByRole('button', { name: /Quay lại/ }).click()
    await expect(searchInput).toHaveValue('com ga')
    await expect(page.getByLabel('Điểm xuất phát')).toHaveValue('D3')
    await expect(budgetInput).toHaveValue('30000')
  })

  test('distinguishes sold_out item from closed store and provides manual relax buttons when empty', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('scenario-sold').click()
    await page.getByTestId('time-0').click()

    const searchInput = page.getByLabel('Tìm món hoặc quán')
    await searchInput.fill('com ga')
    await page.getByLabel('Ngân sách tối đa (VND)').fill('35000')

    const unavailable = page.getByTestId('unavailable-section')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(2)
    await expect(unavailable).toContainText('Cơm Sân Trường')
    await expect(unavailable).toContainText('Hết món')

    // Clearing query in sold shows all 10 stores open (store A still sells 3 other items)
    await searchInput.fill('')
    await page.getByLabel('Ngân sách tối đa (VND)').fill('')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(10)

    // In closed scenario, store A is closed across its entire menu
    await page.getByTestId('scenario-closed').click()
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(9)
    await expect(unavailable).toContainText('Cơm Sân Trường')
    await expect(unavailable).toContainText('Tạm đóng')

    // Empty state with overly tight budget shows explanation and manual relax button (no auto-clear)
    await searchInput.fill('com ga')
    await page.getByLabel('Ngân sách tối đa (VND)').fill('20000')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(0)
    await expect(page.getByTestId('empty-state')).toBeVisible()
    await expect(page.getByLabel('Ngân sách tối đa (VND)')).toHaveValue('20000')

    await page.getByRole('button', { name: 'Bỏ giới hạn ngân sách' }).click()
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(2)
  })
})
