const { test, expect } = require('@playwright/test')

const user = { id: 'customer-id', email: 'customer@example.test', enabled: true, roles: ['USER'] }
const detailUrl = `/api/admin/users/${user.id}`

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fashion-demo-auth', JSON.stringify({
      accessToken: 'admin-test',
      user: { id: 'admin-id', roles: ['ADMIN'] },
    }))
  })
})

test('Account detail reads only the selected user and displays roles under account information', async ({ page }) => {
  const requests = []
  await page.route('**/api/admin/users**', route => {
    const path = new URL(route.request().url()).pathname
    requests.push([route.request().method(), path])
    return route.fulfill({ json: {
      ...user, roles: ['USER', 'ADMIN'], preferredProductTypes: ['POLO', 'TSHIRT'], priceMin: 0, priceMax: 450000,
    } })
  })
  await page.goto(`/admin/users/${user.id}/edit`)
  const account = page.getByRole('region', { name: 'Thông tin tài khoản' })
  await expect(account.getByText('Vai trò', { exact: true })).toBeVisible()
  await expect(account.getByText('USER, ADMIN', { exact: true })).toBeVisible()
  const preferences = page.getByRole('region', { name: 'Sở thích mua sắm' })
  await expect(preferences.getByText('Áo polo, Áo thun', { exact: true })).toBeVisible()
  await expect(preferences.getByText('Từ 0 đ đến 450.000 đ', { exact: true })).toBeVisible()
  await expect(page.locator('main input, main select, main textarea')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Lưu thay đổi' })).toHaveCount(0)
  expect(requests).toEqual([['GET', detailUrl]])
})

test('Shopping preferences distinguish an unset budget from either bound', async ({ page }) => {
  let detail
  await page.route(`**${detailUrl}`, route => route.fulfill({ json: detail }))
  for (const [priceMin, priceMax, expected] of [
    [null, null, 'Chưa thiết lập'],
    [100000, null, 'Từ 100.000 đ'],
    [null, 500000, 'Đến 500.000 đ'],
  ]) {
    detail = { ...user, preferredProductTypes: [], priceMin, priceMax }
    await page.goto(`/admin/users/${user.id}/edit`)
    await expect(page.getByRole('region', { name: 'Sở thích mua sắm' }).locator('dd'))
      .toHaveText(['Chưa thiết lập', expected])
  }
})

test('Lock and unlock controls still call the existing status endpoint', async ({ page }) => {
  let enabled = true
  const changes = []
  await page.route('**/api/admin/users', route => route.fulfill({ json: [{ ...user, enabled }] }))
  await page.route(`**${detailUrl}/status`, route => {
    expect(route.request().method()).toBe('PUT')
    enabled = route.request().postDataJSON().enabled
    changes.push(enabled)
    return route.fulfill({ json: { ...user, enabled } })
  })
  await page.goto('/admin/users')
  await expect(page.getByRole('button', { name: 'Chi tiết', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Khóa', exact: true }).click()
  await expect(page.getByText('Tạm khóa', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Mở', exact: true }).click()
  await expect(page.getByText('Hoạt động', { exact: true })).toBeVisible()
  expect(changes).toEqual([false, true])
})

test('An ADMIN account can be unlocked but cannot be locked again', async ({ page }) => {
  const admin = { ...user, roles: ['USER', 'ADMIN'], enabled: false }
  const changes = []
  await page.route('**/api/admin/users', route => route.fulfill({ json: [admin] }))
  await page.route(`**${detailUrl}/status`, route => {
    admin.enabled = route.request().postDataJSON().enabled
    changes.push(admin.enabled)
    return route.fulfill({ json: admin })
  })
  const unlock = page.getByRole('button', { name: 'Mở', exact: true })
  await page.goto('/admin/users')
  await expect(unlock).toBeEnabled()
  await unlock.click()
  await expect(page.getByRole('button', { name: 'Khóa', exact: true })).toBeDisabled()
  expect(changes).toEqual([true])
})
