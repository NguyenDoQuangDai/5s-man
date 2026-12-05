const { test, expect } = require('@playwright/test')

const dates = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']
const emptyDays = dates.map(date => ({ date, revenue: 0, paidOrders: 0 }))

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fashion-demo-auth', JSON.stringify({
      accessToken: 'admin-test', user: { id: 'admin-test', roles: ['ADMIN'] },
    }))
  })
})

test('Dashboard renders totals and seven daily results from one API request', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const requests = []
  await page.route('**/api/admin/**', route => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    return route.fulfill({ json: {
      counts: { products: 12, orders: 8, users: 3 },
      last30Days: { revenue: 1500, paidOrders: 4 },
      last7Days: emptyDays.map((day, index) => index === 0 ? { ...day, revenue: 100, paidOrders: 1 }
        : index === 6 ? { ...day, revenue: 350, paidOrders: 2 } : day),
    } })
  })
  await page.goto('/admin')
  const stats = page.locator('.admin-stat')
  await expect(stats.locator('dt')).toHaveText([
    'Sản phẩm', 'Đơn hàng', 'Người dùng', 'Doanh thu 30 ngày gần nhất', 'Đơn đã thanh toán trong 30 ngày gần nhất',
  ])
  await expect(stats.locator('dd')).toHaveText(['12', '8', '3', '1.500 đ', '4'])
  await expect(page.getByRole('heading', { name: 'Doanh thu 7 ngày gần nhất' })).toBeVisible()
  const days = page.locator('.admin-chart li')
  await expect(days).toHaveCount(7)
  await expect(days.locator('time')).toHaveText(['28/11', '29/11', '30/11', '01/12', '02/12', '03/12', '04/12'])
  await expect(days.first().locator('strong')).toHaveText('100 đ')
  await expect(days.first().getByText('1 đơn', { exact: false })).toBeVisible()
  await expect(days.last().locator('strong')).toHaveText('350 đ')
  await expect(days.last().getByText('2 đơn', { exact: false })).toBeVisible()
  await expect(page.getByText(/thiếu ngày thanh toán/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(requests).toEqual(['/api/admin/dashboard'])
})

test('Dashboard reports API errors and displays an empty period after retry', async ({ page }) => {
  let calls = 0
  await page.route('**/api/admin/dashboard', route => {
    calls += 1
    if (calls === 1) return route.fulfill({ status: 503, body: 'Unavailable' })
    return route.fulfill({ json: {
      counts: { products: 1, orders: 2, users: 1 },
      last30Days: { revenue: 0, paidOrders: 0 },
      last7Days: emptyDays,
    } })
  })
  await page.goto('/admin')
  await expect(page.getByRole('alert')).toContainText('Không tải được thống kê')
  await expect(page.locator('.admin-stat')).toHaveCount(0)
  await page.getByRole('button', { name: 'Thử lại' }).click()
  await expect(page.locator('.admin-stat dd')).toHaveText(['1', '2', '1', '0 đ', '0'])
  await expect(page.locator('.admin-chart strong')).toHaveText(Array(7).fill('0 đ'))
  await expect(page.locator('.admin-chart li').filter({ hasText: '0 đơn' })).toHaveCount(7)
  expect(calls).toBe(2)
})

test('Admin table fits the viewport and keeps actions reachable in its scroll area', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/admin/products', route => route.fulfill({ json: [{
    id: 'very-long-shared-product-id-for-responsive-layout',
    title: 'Áo khoác', categoryName: 'Áo', price: 100000, catalogEligible: true, published: true, purchasable: true,
  }, {
    id: 'draft-shirt', title: 'Áo sơ mi', price: 200000, catalogEligible: true, published: true, purchasable: false,
  }] }))
  await page.route('**/api/admin/products/**', route => route.fulfill({ json: [] }))
  await page.goto('/admin/products')
  const table = page.getByRole('region', { name: 'Bảng sản phẩm' })
  const search = page.getByRole('textbox', { name: 'Tìm theo mã hoặc tên sản phẩm' })
  await search.fill('draft-shirt')
  await expect(table.getByText('Chưa đăng bán')).toBeVisible()
  await expect(table.getByText('Áo khoác')).toHaveCount(0)
  await search.fill('áo khoác')
  await expect(table.getByText('Áo khoác')).toBeVisible()
  await expect(table.getByText('Đang bán')).toBeVisible()
  expect(await table.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await table.getByRole('link', { name: 'Sửa' }).click()
  await expect(page).toHaveURL(/\/edit$/)
})
