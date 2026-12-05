const { test, expect } = require('@playwright/test')

const isSearchPage = url => url.pathname === '/api/search' && url.searchParams.has('offset')
const cards = page => page.locator('article').filter({ has: page.getByRole('link', { name: 'Xem chi tiết', exact: true }) })
const moreResults = page => page.getByRole('button', { name: 'Xem thêm sản phẩm', exact: true })
const initialState = page => page.getByRole('heading', { name: 'Chưa có kết quả hiển thị', exact: true })
const keyword = page => page.getByPlaceholder('Nhập tên sản phẩm để tìm kiếm...')
const products = (prefix, count) => Array.from({ length: count }, (_, i) => ({
  id: `${prefix}-${i}`, slug: `${prefix}-${i}`, title: `${prefix} ${i + 1}`, price: 250000,
}))

function fulfillPage(route, items) {
  const params = new URL(route.request().url()).searchParams
  const offset = Number(params.get('offset'))
  const end = offset + Number(params.get('limit'))
  return route.fulfill({ json: { items: items.slice(offset, end), hasMore: end < items.length } })
}

test('Home distinguishes an unavailable catalog from an empty response', async ({ page }) => {
  let available = false
  await page.route('**/api/recommendations?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/products?*', route => available
    ? route.fulfill({ json: [] })
    : route.abort())

  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Không tải được danh mục sản phẩm')
  await expect(page.locator('a[href^="/product/"]')).toHaveCount(0)
  available = true
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect(page.getByText('Danh mục chưa có sản phẩm.')).toBeVisible()
  await expect(page.locator('a[href^="/product/"]')).toHaveCount(0)
})

test('Search distinguishes an unavailable query from a query with no matching products', async ({ page }) => {
  let available = false
  await page.route('**/api/search/options', route => route.fulfill({ json: [] }))
  await page.route('**/api/search?*', route => available
    ? route.fulfill({ json: { items: [], hasMore: false } })
    : route.abort())
  await page.goto('/search')
  const input = page.getByPlaceholder('Nhập tên sản phẩm để tìm kiếm...')
  await input.fill('Polo')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Không tải được kết quả tìm kiếm')
  available = true
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect(page.getByText('Không có sản phẩm phù hợp với điều kiện hiện tại.')).toBeVisible()
  await expect(page.locator('a[href^="/product/"]')).toHaveCount(0)
})

test('Search returns to the initial state after removing the last condition', async ({ page }) => {
  const requests = []
  const fixtures = products('Polo', 1)
  await page.route('**/api/search/options', route =>
    route.fulfill({ json: [{ code: 'POLO', categoryCode: 'AO' }] }))
  await page.route(isSearchPage, route => {
    requests.push(new URL(route.request().url()).searchParams)
    return fulfillPage(route, fixtures)
  })
  await page.goto('/search')
  await expect(initialState(page)).toBeVisible()
  await page.getByRole('button', { name: 'Sắp xếp giá' }).click()
  await expect(initialState(page)).toBeVisible()
  expect(requests).toHaveLength(0)

  for (const [group, selected, reset] of [
    ['Khoảng giá', '200K - 500K', 'Mọi giá'],
    ['Giới tính', 'Nam', 'Tất cả'],
    ['Nhóm sản phẩm', 'Áo', 'Tất cả'],
  ]) {
    const filters = page.getByRole('group', { name: group, exact: true })
    await filters.getByRole('button', { name: selected, exact: true }).click()
    await expect(cards(page)).toHaveCount(1)
    await filters.getByRole('button', { name: reset, exact: true }).click()
    await expect(initialState(page)).toBeVisible()
  }
  const polo = page.getByRole('checkbox', { name: 'Áo polo', exact: true })
  await polo.check()
  await expect(cards(page)).toHaveCount(1)
  await polo.uncheck()
  await expect(initialState(page)).toBeVisible()
  await polo.check()
  await expect(cards(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  await expect(initialState(page)).toBeVisible()
  expect(requests).toHaveLength(5)
  expect(requests.every(params => params.get('offset') === '0' &&
    ['price', 'gender', 'category', 'types'].some(filter => params.has(filter)))).toBe(true)

  await keyword(page).fill('polo')
  await keyword(page).press('Enter')
  await polo.check()
  await expect.poll(() => requests.at(-1)?.get('types')).toBe('POLO')
  await page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  await expect(cards(page)).toHaveCount(1)
  expect(requests.at(-1).get('q')).toBe('polo')
  expect(requests.at(-1).has('types')).toBe(false)
  await keyword(page).fill('')
  await keyword(page).press('Enter')
  await expect(initialState(page)).toBeVisible()
})

test('Search prefetches 36 at a time and reveals buffered results in groups of 12', async ({ page }) => {
  const fixtures = products('Polo', 53)
  const requests = []
  const pending = new Map()
  await page.route('**/api/search/options', route => route.fulfill({ json: [] }))
  await page.route(isSearchPage, route => {
    const params = new URL(route.request().url()).searchParams
    const offset = Number(params.get('offset'))
    requests.push([offset, Number(params.get('limit'))])
    if (offset > 0) {
      pending.set(offset, route)
      return
    }
    return fulfillPage(route, fixtures)
  })
  await page.goto('/search')
  await keyword(page).fill('polo')
  await keyword(page).press('Enter')
  await expect(cards(page)).toHaveCount(12)
  await expect.poll(() => requests).toEqual([[0, 12], [12, 36]])
  await expect(page.getByRole('button', { name: 'Đang tải…', exact: true })).toBeDisabled()
  await fulfillPage(pending.get(12), fixtures)

  for (const visible of [24, 36]) {
    await moreResults(page).click()
    await expect(cards(page)).toHaveCount(visible)
    expect(requests).toEqual([[0, 12], [12, 36]])
  }
  await moreResults(page).evaluate(button => {
    button.click()
    button.click()
    button.click()
  })
  await expect(cards(page)).toHaveCount(48)
  await expect.poll(() => requests).toEqual([[0, 12], [12, 36], [48, 36]])
  await expect(page.getByRole('button', { name: 'Đang tải…', exact: true })).toBeDisabled()
  await fulfillPage(pending.get(48), fixtures)
  await moreResults(page).click()
  await expect(cards(page)).toHaveCount(53)
  await expect(moreResults(page)).toHaveCount(0)
  expect(requests).toEqual([[0, 12], [12, 36], [48, 36]])
})

test('Search cancels stale prefetch after a filter change and ignores a late response', async ({ page }) => {
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window)
    window.fetch = (url, options) => {
      const request = new URL(url, location.href)
      if (request.pathname === '/api/search' &&
        request.searchParams.get('offset') === '12' && !request.searchParams.has('gender')) {
        options.signal.addEventListener('abort', () => { window.prefetchAborted = true })
        return originalFetch(url, { ...options, signal: undefined }).then(response => {
          window.latePrefetchArrived = true
          return response
        })
      }
      return originalFetch(url, options)
    }
  })
  const unfiltered = products('Tất cả', 48)
  const filtered = products('Nam', 13)
  const requests = []
  let oldPrefetch
  await page.route('**/api/search/options', route => route.fulfill({ json: [] }))
  await page.route(isSearchPage, route => {
    const params = new URL(route.request().url()).searchParams
    const offset = Number(params.get('offset'))
    const gender = params.get('gender')
    requests.push([gender, offset, Number(params.get('limit'))])
    if (!gender && offset === 12) {
      oldPrefetch = route
      return
    }
    return fulfillPage(route, gender ? filtered : unfiltered)
  })
  await page.goto('/search')
  await page.getByRole('button', { name: 'Áo', exact: true }).click()
  await expect(cards(page)).toHaveCount(12)
  await expect.poll(() => Boolean(oldPrefetch)).toBe(true)
  await page.getByRole('button', { name: 'Nam', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.prefetchAborted)).toBe(true)
  await expect(cards(page).first()).toContainText('Nam 1')
  await fulfillPage(oldPrefetch, unfiltered)
  await expect.poll(() => page.evaluate(() => window.latePrefetchArrived)).toBe(true)
  await moreResults(page).click()
  await expect(cards(page)).toHaveCount(13)
  await expect(cards(page).last()).toContainText('Nam 13')
  await expect(moreResults(page)).toHaveCount(0)
  expect(requests).toEqual([[null, 0, 12], [null, 12, 36], ['MALE', 0, 12], ['MALE', 12, 36]])
})

test('Product detail distinguishes a load failure from an absent product', async ({ page }) => {
  await page.route('**/api/products/*', route => route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto('/product/absent')
  await expect(page.getByRole('alert')).toContainText('Không tải được sản phẩm')
  await page.route('**/api/products/absent', route => route.fulfill({ status: 200, body: '' }))
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect(page.getByText('Không tìm thấy sản phẩm', { exact: false })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('product detail and guest cart use the common price for every size', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/products/common-price', route => route.fulfill({ json: {
    id: 'common-price', title: 'Áo thử giá bán', price: 339000,
    colors: [{ colorId: 'blue', colorName: 'Xanh', sizes: [
      { sizeId: 'M', size: 'M', inventory: 5, available: true, price: 338999 },
      { sizeId: 'L', size: 'L', inventory: 4, available: true, price: 350000 },
      { sizeId: 'XL', size: 'XL', inventory: 0, available: false, price: 400000 },
    ] }],
  } }))
  await page.goto('/product/common-price')
  await expect(page.getByText('339.000 đ', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'L', exact: true }).click()
  await expect(page.getByText('339.000 đ', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'XL', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Thêm vào giỏ hàng' }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('fashion-demo-cart'))?.[0])).toMatchObject({
    price: 339000, sizeId: 'L',
  })
  await page.goto('/cart')
  await expect(page.getByText('Đơn giá: 339.000 đ', { exact: true })).toBeVisible()
})
