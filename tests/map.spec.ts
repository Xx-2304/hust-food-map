import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 } })

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T12:15:00Z') })
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
  )
  await page.route('https://routing.openstreetmap.de/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'Ok',
        routes: [{
          distance: 520,
          geometry: {
            coordinates: [
              [105.840511, 21.004773],
              [105.84145, 21.00505],
              [105.844603, 21.002183],
            ],
          },
        }],
      }),
    }),
  )
})

test('shows 20 real pins, routes to the same place as the list and keeps filters', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })
  await search.fill('kombo')
  const card = page.getByTestId('store-card-osm-way-708550660')
  await card.getByRole('button', { name: 'Bản đồ' }).click()

  await expect(page.locator('[data-testid^="map-store-marker-"]')).toHaveCount(20)
  await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(2)
  await expect(page.getByTestId('route-preview')).toContainText('46 Trần Đại Nghĩa')
  await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')
  await expect(page.getByRole('button', { name: 'Quán mô phỏng' })).toHaveCount(0)

  await page.getByRole('dialog', { name: 'Bản đồ các quán' }).getByRole('button', { name: 'Quay lại' }).click()
  await expect(search).toHaveValue('kombo')
  await expect(card).toBeVisible()
})

test('keeps keyboard focus when a pin is selected and keeps the zoom on clock updates', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Mở bản đồ tất cả quán' }).click()
  const pin = page.getByTestId('map-store-marker-osm-way-708550660')
  await pin.focus()
  await page.keyboard.press('Enter')
  await expect(pin).toBeFocused()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('route-preview')).toContainText('Kombo')

  const origin = page.getByTestId('map-origin-marker')
  const gap = async () => {
    const [a, b] = await Promise.all([pin.boundingBox(), origin.boundingBox()])
    if (!a || !b) throw new Error('Route pins are missing')
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  const before = await gap()
  await page.locator('.leaflet-control-zoom-out').click()
  const zoomed = await gap()
  expect(zoomed).toBeLessThan(before * 0.65)
  await page.clock.fastForward(30_000)
  expect(await gap()).toBeCloseTo(zoomed, 0)
})

test('opens an all-places map at full viewport size and searching returns to the list', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox')
  await search.fill('kombo')
  const cards = page.locator('[data-testid^="store-card-"]')
  await expect(cards).toHaveCount(1)
  await page.getByRole('button', { name: 'Mở bản đồ tất cả quán' }).click()

  const map = page.getByRole('dialog', { name: 'Bản đồ các quán' })
  await expect(map).toBeVisible()
  expect(await map.boundingBox()).toMatchObject({ x: 0, y: 0, width: 360, height: 800 })
  await expect(map.locator('[data-testid^="map-store-marker-"]')).toHaveCount(20)
  const mapSearch = map.getByRole('searchbox')
  await mapSearch.fill('highlands')
  await mapSearch.press('Enter')

  await expect(map).toHaveCount(0)
  await expect(search).toHaveValue('highlands')
  await expect(search).toBeFocused()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Highlands Coffee')
})

test('uses browser geolocation to select the nearest campus starting point', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 21.004773, longitude: 105.845011, accuracy: 10 })
  await page.goto('/')
  const start = page.getByLabel('Điểm xuất phát', { exact: true })
  await start.selectOption('C1')
  await page.getByTestId('use-gps-btn').click()
  await expect(start).toHaveValue('D3')
  await expect(page.getByTestId('gps-status')).toContainText('Đã chọn điểm xuất phát gần bạn')

  await context.setGeolocation({ latitude: 20.95, longitude: 105.8, accuracy: 10 })
  await page.getByTestId('use-gps-btn').click()
  await expect(page.getByTestId('gps-status')).toContainText('ngoài khu vực Bách khoa')
  await expect(start).toHaveValue('D3')
})

test('keeps GPS marker on the map, shows street route without crow-flies note, and supports locate button', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 21.004773, longitude: 105.840511, accuracy: 10 })
  await page.goto('/')
  await page.getByTestId('use-gps-btn').click()
  const origin = page.getByLabel('Điểm xuất phát', { exact: true })
  await expect(page.getByTestId('gps-status')).toContainText('Đã chọn điểm xuất phát gần bạn')
  const anchor = await origin.inputValue()
  const card = page.getByTestId('store-card-osm-way-708550660')
  const distance = async () => Number((await card.locator('.store-distance').innerText()).match(/(\d+) m/)?.[1])
  const gpsDistance = await distance()
  await card.getByRole('button', { name: 'Bản đồ' }).click()
  await expect(page.getByTestId('route-preview')).not.toContainText('tính theo đường thẳng')
  await expect(page.locator('.leaflet-overlay-pane path[stroke-dasharray]')).toHaveCount(0)
  await expect(page.getByTestId('map-origin-marker')).toHaveClass(/map-gps-dot/)
  const locateBtn = page.getByTestId('map-locate-btn')
  await expect(locateBtn).toBeVisible()
  await locateBtn.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Quay lại' }).click()
  await origin.selectOption(anchor === 'D3' ? 'C1' : 'D3')
  await origin.selectOption(anchor)
  expect(gpsDistance - await distance()).toBeGreaterThan(100)
})

test('ignores a pending GPS response after the origin is set manually', async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as Window & { gpsCallback?: PositionCallback }
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (callback: PositionCallback) => { browser.gpsCallback = callback } },
    })
  })
  await page.goto('/')
  await page.getByTestId('use-gps-btn').click()
  await expect(page.getByTestId('use-gps-btn')).toBeDisabled()
  const start = page.getByLabel('Điểm xuất phát', { exact: true })
  await start.selectOption('C1')
  await page.evaluate(() => {
    const browser = window as Window & { gpsCallback?: PositionCallback }
    browser.gpsCallback?.({ coords: { latitude: 21.004773, longitude: 105.845011 } } as GeolocationPosition)
  })
  await expect(start).toHaveValue('C1')
  await expect(page.getByTestId('use-gps-btn')).toBeEnabled()
})

test('keeps the manual origin if location permission is denied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) =>
          fail({ code: 1 } as GeolocationPositionError),
      },
    })
  })
  await page.goto('/')
  await page.getByTestId('use-gps-btn').click()
  await expect(page.getByTestId('gps-status')).toContainText('từ chối quyền GPS')
  await expect(page.getByLabel('Điểm xuất phát', { exact: true })).toHaveValue('D3')
})
