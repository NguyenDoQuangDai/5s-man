const { test, expect } = require('@playwright/test')
const taxonomy = require('../../fashion-backend/src/main/resources/product-types.json')
const auth = { accessToken: 'token-a', user: { id: 'user-a', fullName: 'Khách A', email: 'a@example.test', roles: [] } }
const product = (id, title, soldCount = 0) => ({ id, slug: id, title, soldCount, price: 200000,
  categoryName: 'Áo polo', categorySlug: 'ao-polo', gender: 'nam',
  colors: [{ colorId: 'black', colorName: 'Đen', sizes: [{ sizeId: 'M', size: 'M', available: true, inventory: 10, price: 200000 }] }] })
const options = Object.entries(taxonomy).filter(([code]) => !['BRA', 'JUMPSUIT', 'SOCKS'].includes(code))
  .map(([code, { categoryCode }]) => ({ code, categoryCode }))
const popular = product('popular', 'Polo phổ biến', 100)
const personal = product('personal', 'Polo dành riêng', 0)

test.beforeEach(async ({ page }) => {
  // Every API is intercepted; these tests never touch the running application database.
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/search/options', route => route.fulfill({ json: options }))
  await page.route('**/api/products?*', route => route.fulfill({ json: [popular, personal] }))
  await page.route('**/api/recommendations?*', route => route.fulfill({ json:
    route.request().headers().authorization ? [personal] : [popular] }))
  await page.route('**/api/products/personal', route => route.fulfill({ json: personal }))
})

async function signedIn(page) {
  await page.addInitScript(value => {
    if (!sessionStorage.getItem('test-auth-initialized')) {
      localStorage.setItem('fashion-demo-auth', JSON.stringify(value))
      sessionStorage.setItem('test-auth-initialized', 'true')
    }
  }, auth)
}

test('Home sends bearer token, renders personalized products, then clears them on logout', async ({ page }) => {
  await signedIn(page)
  let bearer
  page.on('request', request => {
    if (request.url().includes('/api/recommendations?')) bearer = request.headers().authorization
  })
  await page.goto('/')
  const section = page.getByTestId('for-you')
  await expect(section.getByText('Polo dành riêng', { exact: true })).toBeVisible()
  expect(bearer).toBe('Bearer token-a')
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
  await expect(section.getByText('Polo phổ biến', { exact: true })).toBeVisible()
  await expect(section.getByText('Polo dành riêng', { exact: true })).toHaveCount(0)
})

test('late response from previous account cannot overwrite guest suggestions', async ({ page }) => {
  await signedIn(page)
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    window.fetch = (url, options) => fetch(url, String(url).includes('/api/recommendations?')
      ? { ...options, signal: undefined } : options)
  })
  let pending
  await page.route('**/api/recommendations?*', route => {
    if (route.request().headers().authorization) pending = route
    else return route.fulfill({ json: [popular] })
  })
  await page.goto('/')
  await expect.poll(() => Boolean(pending)).toBe(true)
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
  await expect(page.getByTestId('for-you').getByText('Polo phổ biến', { exact: true })).toBeVisible()
  await pending.fulfill({ json: [personal] })
  await expect(page.getByTestId('for-you').getByText('Polo dành riêng', { exact: true })).toHaveCount(0)
})

test('recommendation failure hides that section and preserves the live catalog', async ({ page }) => {
  let catalogCalls = 0
  page.on('request', request => { if (request.url().includes('/api/products?')) catalogCalls++ })
  await page.route('**/api/recommendations?*', route => route.fulfill({ status: 503, json: { message: 'unavailable' } }))
  await page.goto('/')
  await expect(page.getByRole('heading', {name: 'Sản phẩm được bán chạy'})).toBeVisible()
  await expect(page.getByTestId('for-you')).toHaveCount(0)
  expect(catalogCalls).toBe(1)
})

test('Profile saves type codes and budget using the existing API', async ({ page }) => {
  await signedIn(page)
  let saved
  await page.route('**/api/users/me', route => {
    if (route.request().method() === 'PUT') saved = route.request().postDataJSON()
    return route.fulfill({ json: { ...auth.user, preferredProductTypes: [], priceMin: null, priceMax: null, ...saved } })
  })
  await page.goto('/profile')
  await page.getByRole('checkbox', { name: 'Áo polo', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Quần jean', exact: true }).check()
  await page.getByLabel('Ngân sách từ (đ)').fill('100000')
  await page.getByLabel('Ngân sách đến (đ)').fill('300000')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByText('Cập nhật thông tin thành công.')).toBeVisible()
  expect(saved.preferredProductTypes).toEqual(['POLO', 'JEANS'])
  expect(saved.priceMin).toBe(100000)
  expect(saved.priceMax).toBe(300000)
})

test('Profile and Search share the same 20 types and the last selection can be cleared', async ({ page }) => {
  await signedIn(page)
  let saved
  await page.route('**/api/users/me', route => {
    if (route.request().method() === 'PUT') saved = route.request().postDataJSON()
    return route.fulfill({ json: { ...auth.user, preferredProductTypes: ['POLO'], ...saved } })
  })
  await page.goto('/profile')
  const profileTypes = page.getByRole('group', { name: 'Loại sản phẩm yêu thích', exact: true })
  await expect(profileTypes.getByRole('checkbox')).toHaveCount(20)
  const labels = await profileTypes.locator('label').allTextContents()
  await expect(profileTypes.getByRole('checkbox', { name: 'Áo polo', exact: true })).toBeChecked()
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByText('Cập nhật thông tin thành công.')).toBeVisible()
  expect(saved).not.toHaveProperty('preferredProductTypes')
  await profileTypes.getByRole('checkbox', { name: 'Áo polo', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByText('Cập nhật thông tin thành công.')).toBeVisible()
  expect(saved.preferredProductTypes).toEqual([])

  let searchRequest
  await page.route(url => url.pathname === '/api/search' && url.searchParams.has('offset'), route => {
    searchRequest = new URL(route.request().url()).searchParams
    return route.fulfill({ json: { items: [], hasMore: false } })
  })
  await page.goto('/search')
  await expect(page.getByRole('group', { name: 'Nhóm sản phẩm', exact: true })).toBeVisible()
  const types = page.getByRole('group', { name: 'Loại sản phẩm', exact: true })
  await expect(types.getByRole('checkbox')).toHaveCount(20)
  expect((await types.locator('label').allTextContents()).sort()).toEqual(labels.sort())
  await expect(page.getByRole('checkbox', { name: 'Áo khoác', exact: true })).toHaveCount(1)
  for (const hidden of ['Áo ngực', 'Đồ liền thân', 'Tất']) {
    await expect(types.getByRole('checkbox', { name: hidden, exact: true })).toHaveCount(0)
  }
  await types.getByRole('checkbox', { name: 'Áo polo', exact: true }).check()
  await types.getByRole('checkbox', { name: 'Áo thun', exact: true }).check()
  await page.getByRole('button', { name: 'Nữ', exact: true }).click()
  await expect.poll(() => searchRequest?.get('gender')).toBe('FEMALE')
  expect(searchRequest.getAll('types')).toEqual(['POLO', 'TSHIRT'])
  await expect(types.getByRole('checkbox')).toHaveCount(20)
})

test('only an authenticated successful detail load records a view; tracking failure is harmless', async ({ page }) => {
  await signedIn(page)
  let views = 0, loads = 0
  await page.route('**/api/users/me/product-views', route => {
    views++
    expect(route.request().headers().authorization).toBe('Bearer token-a')
    expect(route.request().postDataJSON()).toEqual({ productId: 'personal' })
    return route.fulfill({ status: 503, json: { message: 'unavailable' } })
  })
  await page.route('**/api/products/personal', route => { loads++; return route.fulfill({ json: personal }) })
  await page.goto('/product/personal')
  await expect(page.getByRole('heading', { name: personal.title, exact: true })).toBeVisible()
  await expect.poll(() => views).toBe(1)
  expect(loads).toBe(1)
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
  await page.goto('/product/personal')
  await expect(page.getByRole('heading', { name: personal.title, exact: true })).toBeVisible()
  expect(views).toBe(1)
})

test('failed product load does not record a view', async ({ page }) => {
  await signedIn(page)
  let views = 0
  await page.route('**/api/users/me/product-views', route => { views++; return route.fulfill({ status: 204 }) })
  await page.route('**/api/products/missing', route => route.fulfill({ status: 404, json: {} }))
  await page.goto('/product/missing')
  await expect(page.getByText('Không tìm thấy sản phẩm.', { exact: true })).toBeVisible()
  expect(views).toBe(0)
})

test('auth transitions clear previous cart metadata but token refresh preserves current cart', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async value => {
    const { setAuth, clearAuth, getClientId } = await import('/src/lib/auth.js')
    setAuth(value)
    localStorage.setItem('fashion-demo-cart', '[{"productId":"personal"}]')
    setAuth({ ...value, accessToken: 'refreshed' })
    const preserved = localStorage.getItem('fashion-demo-cart')
    setAuth({ accessToken: 'b', user: { id: 'user-b' } })
    const switched = localStorage.getItem('fashion-demo-cart')
    localStorage.setItem('fashion-demo-cart-cache', '{}')
    const previousClient = getClientId()
    clearAuth()
    return { preserved, switched, metadata: localStorage.getItem('fashion-demo-cart-cache'),
      rotated: previousClient !== getClientId() }
  }, auth)
  expect(result.preserved).not.toBeNull()
  expect(result.switched).toBeNull()
  expect(result.metadata).toBeNull()
  expect(result.rotated).toBe(true)
})

test('authenticated cart sync hydrates server items and updates only the selected variant quantity', async ({ page }) => {
  await signedIn(page)
  let update
  await page.route('**/api/cart?*', route => {
    if (route.request().method() === 'PUT') {
      update = route.request().postDataJSON()
      return route.fulfill({ status: 200, body: '' })
    }
    return route.fulfill({ json: [{ productId: 'personal', colorId: 'black', sizeId: 'M', sizeName: 'M', quantity: 2 }] })
  })
  await page.goto('/')
  const synced = await page.evaluate(async () => {
    const cart = await import('/src/lib/cart.js')
    const items = await cart.syncCart()
    await cart.updateQty(items[0].productId, items[0].variantKey, 3)
    return items[0]
  })
  expect(synced.title).toBe(personal.title)
  expect(synced.price).toBe(200000)
  expect(update.quantity).toBe(3)
  expect(update.sizeId).toBe('M')
})
