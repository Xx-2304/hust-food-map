import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 } })

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test.describe('OpenStreetMap Leaflet view, GPS fallback, and class deadline', () => {
  test('intercepts OSM tiles, preserves filters across List/Map toggle, draws route polyline for A and J', async ({
    page,
  }) => {
    const tileRequests: string[] = []
    await page.route('https://tile.openstreetmap.org/**', async (route) => {
      tileRequests.push(route.request().url())
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: TINY_PNG,
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()

    const searchInput = page.getByLabel('Tìm món hoặc quán')
    await searchInput.fill('com ga')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(3)

    // Switch to Map view and verify filter state preserved
    await page.getByTestId('view-map').click()
    await expect(searchInput).toHaveValue('com ga')
    await expect(page.getByText('Bản đồ OpenStreetMap · 10 quán giả lập')).toBeVisible()
    await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')

    // All 10 simulated store markers must be rendered at their exact WGS84 nodes
    await expect(page.locator('[data-testid^="map-store-marker-"]')).toHaveCount(10)
    await expect.poll(() => tileRequests.length).toBeGreaterThan(0)
    expect(tileRequests[0]).toContain('tile.openstreetmap.org')

    // No horizontal overflow at 360px mobile viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflow).toBe(false)

    // Click store J marker (maps to SHOP_J) and verify route 345 m
    await page.getByTestId('map-store-marker-J').click()
    const preview = page.getByTestId('route-preview')
    await expect(preview).toContainText('Bếp Chay Lá Non')
    await expect(preview).toContainText('345 m')
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(2) // casing + route stroke

    // Toggle back to List view, filter must still be preserved
    await page.getByTestId('view-list').click()
    await expect(searchInput).toHaveValue('com ga')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(3)

    // Click "Xem đường đi" on Cơm Sân Trường (A) card -> switches directly to Map with 82 m polyline
    await page.getByTestId('store-card-A').getByRole('button', { name: 'Xem đường đi' }).click()
    await expect(page.getByTestId('route-preview')).toContainText('Cơm Sân Trường')
    await expect(page.getByTestId('route-preview')).toContainText('82 m')
    await expect(page.locator('.leaflet-overlay-pane path').first()).toBeVisible()
  })

  test('preserves marker keyboard focus on Enter/Space and does not snap viewport back on filter updates', async ({
    page,
  }) => {
    await page.route('https://tile.openstreetmap.org/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: TINY_PNG,
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()
    await page.getByTestId('view-map').click()

    const markerA = page.getByTestId('map-store-marker-A')
    const markerJ = page.getByTestId('map-store-marker-J')
    const originMarker = page.getByTestId('map-origin-marker')

    // Activating markers via keyboard Enter and Space must keep focus on the same button
    await markerA.focus()
    await page.keyboard.press('Enter')
    await expect(markerA).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('route-preview')).toContainText('Cơm Sân Trường')
    await expect(markerA).toBeFocused()

    await markerJ.focus()
    await page.keyboard.press('Space')
    await expect(markerJ).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('route-preview')).toContainText('Bếp Chay Lá Non')
    await expect(markerJ).toBeFocused()

    // Select store A, wait for fitBounds animation/layout, then zoom out twice and verify unrelated updates do not reset zoom
    await markerA.click()
    await expect(page.getByTestId('route-preview')).toContainText('82 m')

    const measureGap = async () => {
      const aBox = await markerA.boundingBox()
      const oBox = await originMarker.boundingBox()
      if (!aBox || !oBox) throw new Error('Markers missing bounding box')
      const dx = aBox.x + aBox.width / 2 - (oBox.x + oBox.width / 2)
      const dy = aBox.y + aBox.height / 2 - (oBox.y + oBox.height / 2)
      return Math.hypot(dx, dy)
    }

    const gapBeforeZoomOut = await measureGap()
    const zoomOutBtn = page.locator('.leaflet-control-zoom-out')
    await zoomOutBtn.click()
    await page.waitForTimeout(350)
    await zoomOutBtn.click()
    await page.waitForTimeout(350)
    const gapAfterZoomOut = await measureGap()
    expect(gapAfterZoomOut).toBeLessThan(gapBeforeZoomOut * 0.6)

    // Unrelated search and scenario changes recompute rank() with new Walk references
    await page.getByLabel('Tìm món hoặc quán').fill('com ga')
    await page.getByTestId('scenario-rush').click()
    await page.waitForTimeout(250)
    const gapAfterFilterUpdate = await measureGap()
    expect(Math.abs(gapAfterFilterUpdate - gapAfterZoomOut)).toBeLessThan(2)
  })

  test('ignores stale in-flight GPS callback after manual origin selection', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __pendingGpsOk?: PositionCallback }).__pendingGpsOk = undefined
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            ;(window as unknown as { __pendingGpsOk?: PositionCallback }).__pendingGpsOk = ok
          },
        },
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('use-gps-btn').click()
    await expect(page.getByTestId('use-gps-btn')).toBeDisabled()

    // User manually picks C1 while GPS lookup is still pending
    const originSelect = page.getByLabel('Điểm xuất phát')
    await originSelect.selectOption('C1')
    await expect(originSelect).toHaveValue('C1')
    await expect(page.getByTestId('use-gps-btn')).toBeEnabled()

    // Stale GPS resolves near LIBRARY (21.00444, 105.84414) — must NOT overwrite C1
    await page.evaluate(() => {
      const ok = (window as unknown as { __pendingGpsOk?: PositionCallback }).__pendingGpsOk
      ok?.({
        coords: {
          latitude: 21.00444,
          longitude: 105.84414,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      } as GeolocationPosition)
    })

    await page.waitForTimeout(100)
    await expect(originSelect).toHaveValue('C1')
    await expect(page.getByTestId('gps-status')).toHaveCount(0)
  })

  test('handles GPS permission denial and outside-HUST fallback while keeping manual origin D3', async ({
    page,
    context,
  }) => {
    await context.clearPermissions()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
            err({
              code: 1,
              message: 'User denied Geolocation',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError)
          },
        },
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('use-gps-btn').click()

    await expect(page.getByTestId('gps-status')).toContainText('GPS')
    await page.getByLabel('Điểm xuất phát').selectOption('D3')
    await expect(page.getByLabel('Điểm xuất phát')).toHaveValue('D3')

    // Outside HUST (> 1.500 m)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            ok({
              coords: {
                latitude: 21.05,
                longitude: 105.9,
                accuracy: 20,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
              },
              timestamp: Date.now(),
            } as GeolocationPosition)
          },
        },
      })
    })

    await page.getByTestId('use-gps-btn').click()
    await expect(page.getByTestId('gps-status')).toContainText(
      'Bạn đang ở ngoài khu vực Bách khoa — hãy chọn điểm xuất phát thủ công',
    )
    await expect(page.getByLabel('Điểm xuất phát')).toHaveValue('D3')
  })

  test('evaluates 20-minute class deadline back to D3: A on-time both modes, B late walk-in yet on-time pre-order', async ({
    page,
  }) => {
    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()
    await page.getByLabel('Tìm món hoặc quán').fill('com ga')

    // Enable class deadline checker
    await page.getByTestId('deadline-toggle').click()
    await page.getByLabel('Giảng đường tiết tiếp theo').selectOption('D3')
    await page.getByLabel('Số phút còn lại').fill('20')
    await page.getByLabel('Thời gian ăn (phút)').fill('10')
    await page.getByLabel('Thời gian dự phòng (phút)').fill('2')

    const badgeA = page.getByTestId('deadline-badge-A')
    await expect(badgeA).toContainText('Đặt trước: Kịp')
    await expect(badgeA).toContainText('Đến quán: Kịp')

    const badgeB = page.getByTestId('deadline-badge-B')
    await expect(badgeB).toContainText('Đặt trước: Kịp')
    await expect(badgeB).toContainText('Đến quán: Trễ')

    // Open StoreDetails for B and confirm dual-mode deadline comparison renders
    await page.getByTestId('store-card-B').getByRole('button', { name: /Chi tiết/ }).click()
    const detailsDeadline = page.getByTestId('details-deadline')
    await expect(detailsDeadline).toContainText('Kịp')
    await expect(detailsDeadline).toContainText('Trễ')
    await expect(detailsDeadline).toContainText('19 phút 18 giây')
    await expect(detailsDeadline).toContainText('22 phút 36 giây')
  })

  test('shows filtered-out open store details without closed badge and lets users clear/retype deadline minutes', async ({
    page,
  }) => {
    await page.route('https://tile.openstreetmap.org/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: TINY_PNG,
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()
    await page.getByLabel('Tìm món hoặc quán').fill('com ga')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(3)

    // Switch to Map view, click filtered-out open pin C (Quầy Bánh Mì), and open details
    await page.getByTestId('view-map').click()
    await page.getByTestId('map-store-marker-C').click()
    await expect(page.getByTestId('route-preview')).toContainText('Quầy Bánh Mì')
    await page.getByTestId('route-preview').getByRole('button', { name: 'Chi tiết & thực đơn' }).click()

    const main = page.locator('main')
    await expect(main.getByRole('heading', { name: 'Quầy Bánh Mì' })).toBeVisible()
    await expect(main).not.toContainText('Đóng cửa')
    await expect(main).toContainText('Ngoài lọc hiện tại')
    await expect(main).toContainText('182 m')
    await expect(main).toContainText('10 phút tới:')
    await expect(page.getByTestId('filtered-out-note')).toContainText(
      'Quán đang mở nhưng không khớp bộ lọc hiện tại (ví dụ từ khóa hoặc loại món).',
    )

    // Return to list and verify clearing #deadline-available-min does not snap to 0
    await page.getByRole('button', { name: 'Quay lại bản đồ' }).click()
    await page.getByTestId('view-list').click()
    await page.getByTestId('deadline-toggle').click()

    const availableInput = page.locator('#deadline-available-min')
    await expect(page.getByTestId('deadline-badge-A')).toBeVisible()

    await availableInput.fill('')
    await expect(availableInput).toHaveValue('')
    await expect(page.getByTestId('deadline-available-hint')).toHaveText('Nhập ít nhất 1 phút')
    await expect(page.getByTestId('deadline-badge-A')).toHaveCount(0)

    await availableInput.pressSequentially('25')
    await expect(availableInput).toHaveValue('25')
    await expect(page.getByTestId('deadline-available-hint')).toHaveCount(0)
    await expect(page.getByTestId('deadline-badge-A')).toBeVisible()

    // Also verify 0 triggers the inline hint and disables deadline verdicts
    await availableInput.fill('0')
    await expect(availableInput).toHaveValue('0')
    await expect(page.getByTestId('deadline-available-hint')).toHaveText('Nhập ít nhất 1 phút')
    await expect(page.getByTestId('deadline-badge-A')).toHaveCount(0)
  })
})
