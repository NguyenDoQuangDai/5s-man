const { test, expect } = require('@playwright/test')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64')
const products = Array.from({ length: 30 }, (_, i) => ({
  id: `p${i}`, slug: `p${i}`, title: i < 15 ? `Áo Polo Nam ${i}` : `Quần Jeans Nữ ${i}`,
  gender: i < 15 ? 'Nam' : 'Nữ', genderCode: i < 15 ? 'MALE' : 'FEMALE', type: i < 15 ? 'POLO' : 'JEANS',
  categoryName: i < 15 ? 'Áo' : 'Quần', categoryCode: i < 15 ? 'AO' : 'QUAN', price: (30 - i) * 10000,
  coverImage: `/fixtures/default-${i}.png`, colors: [{ colorId: 'default', coverImage: `/fixtures/color-${i}.png` }],
}))
const extra = { ...products[0], id: 'outside', slug: 'outside', title: 'Áo Polo Nam ngoài index' }
const catalogPage = url => url.pathname === '/api/products' && url.searchParams.has('page')
const catalogSearch = url => url.pathname === '/api/search' && url.searchParams.has('offset')

function fixtureMatches(items, { q, gender, category, types, price, sort }) {
  const normalize = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const results = items.filter(product =>
    (!q || normalize(q).split(' ').every(word => normalize(product.title).split(' ').some(token =>
      /\d/.test(word) ? token.startsWith(word) : token === word))) &&
    (!gender || product.genderCode === gender) &&
    (!category || product.categoryCode === category) &&
    (!types?.length || types.includes(product.type)) &&
    (!price || (price === '<200' ? product.price < 200000 : product.price >= 200000)))
  if (sort) results.sort((a, b) => sort === 'asc' ? a.price - b.price : b.price - a.price)
  return results
}

function fixturePage(route, products) {
  const params = new URL(route.request().url()).searchParams
  const matching = fixtureMatches(products, { ...Object.fromEntries(params), types: params.getAll('types') })
  const offset = Number(params.get('offset'))
  const limit = Number(params.get('limit'))
  return route.fulfill({ json: { items: matching.slice(offset, offset + limit), hasMore: offset + limit < matching.length } })
}
const response = { model: 'moda', indexVersion: 'v1', indexedProductCount: 30, returnedProductCount: 30,
  items: products.map((product, i) => ({ product, similarity: 1 - i / 100, rank: i + 1,
    matchedImage: { imageKey: `key-${i}`, url: `/fixtures/winner-${i}.png`, colorId: `matched-${i}` } })) }
const input = page => page.getByPlaceholder(/Nhập tên sản phẩm|Tìm trong kết quả ảnh/)
const cards = page => page.locator('article').filter({ has: page.getByRole('link', { name: 'Xem chi tiết', exact: true }) })
const card = (page, id) => page.locator('article').filter({ has: page.locator(`a[href="/product/${id}"], a[href^="/product/${id}?"]`) })

async function choose(page) {
  await page.getByRole('button', { name: 'Tìm bằng ảnh', exact: true }).click()
  await page.getByLabel('Chọn ảnh tìm kiếm').setInputFiles({ name: 'query.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true })).toBeEnabled()
}
async function search(page) {
  await choose(page)
  await page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

const optionFixture = [
  { code: 'JEANS', role: 'BOTTOM' }, { code: 'SKIRT', role: 'BOTTOM' },
  { code: 'POLO', role: 'TOP' }, { code: 'BOMBER', role: 'OUTERWEAR' },
]
const outfitResult = (sourceType, targetTypes, items = []) => ({
  model: 'outfit-transformer-cir', sourceGroup: ['TOP', 'OUTERWEAR'].includes(sourceType) ? 'UPPER' : 'BOTTOM',
  sourceTypes: [sourceType], targetTypes, indexVersion: 'cir-v1', returnedProductCount: items.length, items,
})
const outfitTab = page => page.getByRole('tab', { name: 'Tìm sản phẩm phối cùng' })
const outfitSubmit = page => page.getByRole('button', { name: 'Tìm sản phẩm phối cùng', exact: true })
const sourceControl = page => page.getByRole('combobox', { name: 'Loại trang phục trong ảnh' })
const targetGender = (page, name) => page.getByRole('group', { name: 'Giới tính sản phẩm muốn tìm', exact: true })
  .getByRole('radio', { name, exact: true })
const resultGender = (page, name) => page.getByRole('group', { name: 'Giới tính', exact: true })
  .getByRole('button', { name, exact: true })

async function chooseOutfit(page, type = 'TOP') {
  await outfitTab(page).click()
  await sourceControl(page).selectOption(type)
  await page.getByRole('button', { name: 'Chọn tất cả', exact: true }).click()
}

test('keeps the image across tabs, requires source and targets, and filters outfit IDs without rerunning AI', async ({ page }) => {
  let submitted
  let aiCalls = 0
  let filtering
  await page.route('**/api/search/filter', route => {
    filtering = route.request().postDataJSON()
    return route.fulfill({ json: ['p15'] })
  })
  await page.route('**/api/search/image/outfit', route => {
    aiCalls++
    submitted = route.request().postData()
    return route.fulfill({ json: outfitResult('OUTERWEAR', ['JEANS', 'SKIRT'], [15, 16].map((id, rank) => ({
      product: products[id], rank: rank + 1,
      matchedImage: { url: `/fixtures/winner-${id}.png`, colorId: `matched-${id}` },
    }))) })
  })
  await choose(page)
  await expect(sourceControl(page)).toHaveCount(0)
  await outfitTab(page).click()
  await expect(page.getByAltText('Ảnh xem trước')).toBeVisible()
  await expect(outfitSubmit(page)).toBeDisabled()
  await sourceControl(page).selectOption('PANTS')
  await page.getByRole('checkbox', { name: 'Áo khoác bomber' }).check()
  await sourceControl(page).selectOption('SKIRT')
  await expect(page.getByRole('checkbox', { name: 'Áo khoác bomber' })).toBeChecked()
  await sourceControl(page).selectOption('OUTERWEAR')
  await expect(page.getByRole('checkbox', { name: 'Áo khoác bomber' })).toHaveCount(0)
  await expect(outfitSubmit(page)).toBeDisabled()
  await page.getByRole('button', {name: 'Chọn tất cả', exact: true}).click()
  await expect(targetGender(page, 'Tất cả')).toBeChecked()
  await expect(page.getByText('Đã chọn 2/2')).toBeVisible()
  await outfitSubmit(page).click()
  await expect(cards(page)).toHaveCount(2)
  await expect(resultGender(page, 'Tất cả')).toHaveAttribute('aria-pressed', 'true')
  expect(submitted).not.toContain('name="gender"')
  expect(submitted).toMatch(/name="sourceTypes"\r\n\r\nOUTERWEAR/)
  expect(submitted).toMatch(/name="targetTypes"\r\n\r\nJEANS,SKIRT/)
  await expect(page.getByText('Phối cùng áo khoác', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Nữ', exact: true }).click()
  await expect.poll(() => filtering).toEqual({ ids: ['p15', 'p16'], criteria: { gender: 'FEMALE', types: [] } })
  expect(aiCalls).toBe(1)
  await expect(card(page, 'p15').getByRole('link', { name: 'Xem chi tiết', exact: true }))
    .toHaveAttribute('href', '/product/p15?colorId=matched-15')
  await page.getByRole('button', { name: 'Tìm bằng ảnh', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Tìm sản phẩm tương tự' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true })).toBeDisabled()
})

test('sends the selected outfit gender with the original image and keeps filters within those results', async ({ page }) => {
  const requests = []
  const filters = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path === '/api/search/image/outfit') requests.push(request.postData())
    if (path === '/api/search/filter') filters.push(request.postDataJSON())
  })
  let pendingOutfit
  await page.route('**/api/search/image/outfit', route => { pendingOutfit = route })
  await resultGender(page, 'Nữ').click()
  await choose(page)
  await chooseOutfit(page, 'PANTS')
  await expect(targetGender(page, 'Tất cả')).toBeChecked()
  await targetGender(page, 'Nữ').check()
  await targetGender(page, 'Nam').check()
  const dialog = page.getByRole('dialog', { name: 'Tìm bằng ảnh', exact: true })
  await expect(dialog.getByRole('checkbox', { name: 'Áo polo', exact: true })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Áo khoác bomber', exact: true })).toBeChecked()
  await outfitSubmit(page).click()
  await expect(targetGender(page, 'Nam')).toBeDisabled()
  await expect.poll(() => Boolean(pendingOutfit)).toBe(true)
  await expect(resultGender(page, 'Nữ')).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('filename="query.png"')
  expect(requests[0]).toContain('name="gender"\r\n\r\nMALE')
  expect(requests[0]).toContain('name="targetTypes"\r\n\r\nPOLO,BOMBER')
  await pendingOutfit.fulfill({ json: outfitResult('PANTS', ['POLO', 'BOMBER'], response.items.slice(0, 2)) })
  await expect(resultGender(page, 'Nam')).toHaveAttribute('aria-pressed', 'true')
  await expect(cards(page)).toHaveCount(2)
  expect(filters).toHaveLength(0)

  await resultGender(page, 'Nữ').click()
  await expect(page.getByText('Không có sản phẩm phù hợp với điều kiện hiện tại.', { exact: true })).toBeVisible()
  expect(filters).toEqual([{ ids: ['p0', 'p1'], criteria: { gender: 'FEMALE', types: [] } }])
  await resultGender(page, 'Tất cả').click()
  await expect(cards(page)).toHaveCount(2)
  await expect(cards(page).first()).toContainText(products[0].title)
  expect(requests).toHaveLength(1)
  expect(filters).toHaveLength(1)
})

for (const mode of ['similar', 'outfit']) {
  test(`sends only the selected rectangle for ${mode}`, async ({ page }) => {
    const data = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 160; canvas.height = 120
      return canvas.toDataURL().split(',')[1]
    })
    await choose(page)
    await page.getByLabel('Chọn ảnh tìm kiếm').setInputFiles({
      name: 'full.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64')
    })
    const preview = page.getByAltText('Ảnh xem trước')
    await expect.poll(() => preview.evaluate(img => img.naturalWidth)).toBe(160)
    const bounds = await preview.boundingBox()
    await page.mouse.move(bounds.x + 10, bounds.y + 20)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 90, bounds.y + 70)
    await page.mouse.up()
    await expect(page.getByRole('button', { name: 'Dùng toàn ảnh' })).toBeVisible()
    let outfitPayload
    if (mode === 'outfit') {
      await page.route('**/api/search/image/outfit', route => {
        outfitPayload = route.request().postData()
        return route.fulfill({ json: outfitResult('TOP', ['JEANS', 'SKIRT']) })
      })
      await chooseOutfit(page)
      await targetGender(page, 'Nữ').check()
    }
    await page.getByRole('button', {name: mode === 'outfit' ? 'Tìm sản phẩm phối cùng' : 'Tìm sản phẩm tương tự', exact: true}).click()
    const query = page.getByAltText('Ảnh tìm kiếm')
    await expect.poll(() => query.evaluate(img => [img.naturalWidth, img.naturalHeight])).toEqual([80, 50])
    if (mode === 'outfit') {
      expect(outfitPayload).toContain('filename="vung-da-chon.jpg"')
      expect(outfitPayload).toContain('name="gender"\r\n\r\nFEMALE')
      await expect(resultGender(page, 'Nữ')).toHaveAttribute('aria-pressed', 'true')
    }
  })
}

test('keeps the upload available for the other button when CIR is unavailable', async ({ page }) => {
  await page.route('**/api/search/image/outfit', route => route.fulfill({
    status: 503, json: { code: 'AI_UNAVAILABLE', message: 'Dịch vụ đang bận.' }
  }))
  await choose(page)
  await chooseOutfit(page)
  await outfitSubmit(page).click()
  await expect(page.getByRole('alert')).toHaveText('Dịch vụ đang bận.')
  await expect(page.getByAltText('Ảnh xem trước')).toBeVisible()
  await page.getByRole('tab', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cards(page)).toHaveCount(12)
})

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/search/image/outfit/options', route => route.fulfill({ json: optionFixture }))
  await page.route('**/api/search/options', route => route.fulfill({ json: [
    { code: 'POLO', categoryCode: 'AO' }, { code: 'JEANS', categoryCode: 'QUAN' },
  ] }))
  await page.route(catalogSearch, route => fixturePage(route, [...products, extra]))
  await page.route('**/api/search/filter', route => {
    const { ids, criteria } = route.request().postDataJSON()
    return route.fulfill({ json: fixtureMatches(ids.map(id => products.find(product => product.id === id)), criteria)
      .map(product => product.id) })
  })
  await page.route(catalogPage, route => route.fulfill({ json: [...products, extra] }))
  await page.route('**/fixtures/**', route => route.fulfill({ contentType: 'image/png', body: png }))
  await page.route('**/api/search/image', route => route.fulfill({ json: response }))
  await page.goto('/search')
})

test('uses winning gallery images; pagination, metadata filters and price sorting do not call AI again', async ({ page }) => {
  let calls = 0
  let filterCalls = 0
  page.on('request', request => {
    if (request.url().endsWith('/api/search/image')) calls++
    if (request.url().endsWith('/api/search/filter')) filterCalls++
  })
  await search(page)
  await expect(cards(page)).toHaveCount(12)
  await expect(page.getByRole('heading', {
    name: 'Tìm thấy 30 sản phẩm tương tự về hình dạng và/hoặc màu sắc', exact: true,
  })).toBeVisible()
  await expect(card(page, 'p0').locator('img')).toHaveAttribute('src', '/fixtures/winner-0.png')
  await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).click()
  await expect(cards(page)).toHaveCount(24)
  await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).click()
  await expect(cards(page)).toHaveCount(30)
  await expect(page.getByRole('button', { name: 'Xem thêm sản phẩm' })).toHaveCount(0)
  expect(filterCalls).toBe(0)
  await input(page).fill('Polo'); await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(12)
  await expect(card(page, 'p15')).toHaveCount(0)
  await page.getByRole('button', { name: 'Nam', exact: true }).click()
  await page.getByRole('button', { name: 'Áo', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Áo polo', exact: true }).check()
  await page.getByRole('button', { name: '< 200K', exact: true }).click()
  await expect(cards(page)).toHaveCount(4)
  await page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  await expect(input(page)).toHaveValue('Polo')
  await expect(page.getByLabel('Bỏ ảnh tìm kiếm')).toBeVisible()
  await page.getByRole('button', { name: 'Tương tự nhất', exact: true }).click()
  await page.getByRole('button', { name: 'Giá cao → thấp', exact: true }).click()
  await expect(cards(page).first().locator('img')).toHaveAttribute('src', '/fixtures/winner-14.png')
  await page.getByRole('button', { name: 'Giá thấp → cao', exact: true }).click()
  await expect(cards(page).first().locator('img')).toHaveAttribute('src', '/fixtures/winner-0.png')
  await page.getByLabel('Bỏ ảnh tìm kiếm').click()
  await expect(input(page)).toHaveValue('Polo')
  await expect(cards(page)).toHaveCount(12)
  await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).click()
  await expect(cards(page)).toHaveCount(16)
  await expect(page.getByRole('heading', { name: /^Tìm thấy/ })).toHaveCount(0)
  await expect(card(page, 'p0').locator('img')).toHaveAttribute('src', '/fixtures/color-0.png')
  expect(calls).toBe(1)
})

for (const [mode, limit] of [['similar', 36], ['outfit', 72]]) {
  test(`expands ${limit} ${mode} results locally before and after filtering and sorting`, async ({ page }) => {
    const template = mode === 'outfit' ? products[15] : products[0]
    const items = Array.from({ length: limit }, (_, index) => {
      const id = `image-${index}`
      return {
        product: { ...template, id, slug: id }, rank: index + 1, similarity: 1 - index / 100,
        matchedImage: { url: '/fixtures/winner-0.png', colorId: 'black' },
      }
    })
    const ids = items.map(item => item.product.id)
    const endpoint = mode === 'outfit' ? '/api/search/image/outfit' : '/api/search/image'
    const requests = []
    const filters = []
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname
      if ([endpoint, '/api/search/filter', '/api/search'].includes(pathname)) requests.push(pathname)
    })
    await page.route(`**${endpoint}`, route => route.fulfill({ json: mode === 'outfit'
      ? outfitResult('TOP', ['JEANS', 'SKIRT'], items)
      : { ...response, indexedProductCount: limit, returnedProductCount: limit, items } }))
    await page.route('**/api/search/filter', route => {
      const payload = route.request().postDataJSON()
      filters.push(payload)
      const matches = ids.slice(0, 25)
      return route.fulfill({ json: payload.criteria.sort ? matches.reverse() : matches })
    })
    if (mode === 'outfit') {
      await choose(page)
      await chooseOutfit(page)
      await outfitSubmit(page).click()
    } else {
      await search(page)
    }
    const more = page.getByRole('button', { name: 'Xem thêm sản phẩm' })
    const resultCount = count => page.getByRole('heading', {
      name: mode === 'outfit' ? `Tìm thấy ${count} sản phẩm phối cùng`
        : `Tìm thấy ${count} sản phẩm tương tự về hình dạng và/hoặc màu sắc`,
      exact: true,
    })
    await expect(cards(page)).toHaveCount(12)
    await expect(resultCount(limit)).toBeVisible()
    for (let visible = 24; visible <= limit; visible += 12) {
      await more.click()
      await expect(cards(page)).toHaveCount(visible)
    }
    await expect(more).toHaveCount(0)
    expect(requests).toEqual([endpoint])

    await input(page).fill('Polo')
    await input(page).press('Enter')
    await expect(cards(page)).toHaveCount(12)
    await expect(resultCount(25)).toBeVisible()
    await more.click()
    await expect(cards(page)).toHaveCount(24)
    await more.click()
    await expect(cards(page)).toHaveCount(25)
    expect(requests).toEqual([endpoint, '/api/search/filter'])

    await page.getByRole('button', { name: mode === 'outfit' ? 'Phối phù hợp nhất' : 'Tương tự nhất' }).click()
    await expect(cards(page)).toHaveCount(12)
    await expect(cards(page).first().getByRole('link', { name: 'Xem chi tiết', exact: true }))
      .toHaveAttribute('href', '/product/image-24?colorId=black')
    await more.click()
    await expect(cards(page)).toHaveCount(24)
    expect(requests).toEqual([endpoint, '/api/search/filter', '/api/search/filter'])
    expect(filters.map(payload => payload.ids)).toEqual([ids, ids])
    await expect(resultCount(25)).toBeVisible()

    await input(page).fill('')
    await input(page).press('Enter')
    await page.getByLabel('Bỏ ảnh tìm kiếm').click()
    await expect(page.getByRole('heading', { name: 'Chưa có kết quả hiển thị' })).toBeVisible()
    expect(requests).not.toContain('/api/search')
  })
}

test('empty filtered image results stay in image mode and conditions can be cleared independently', async ({ page }) => {
  await search(page)
  await input(page).fill('không tồn tại'); await input(page).press('Enter')
  await expect(page.getByText('Không có sản phẩm phù hợp với điều kiện hiện tại.', { exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click()
  await expect(input(page)).toHaveValue('không tồn tại')
  await page.getByRole('button', { name: 'Xóa từ khóa', exact: true }).click()
  await expect(cards(page)).toHaveCount(12)
  await expect(page.getByRole('button', { name: 'Xem thêm sản phẩm' })).toBeVisible()
  await input(page).fill('Polo'); await input(page).press('Enter')
  await input(page).fill(''); await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(12)
  await expect(page.getByRole('button', { name: 'Xem thêm sản phẩm' })).toBeVisible()
})

test('new image resets conditions only after success and replaces matched images', async ({ page }) => {
  await search(page)
  await input(page).fill('Polo'); await input(page).press('Enter')
  await page.getByRole('button', { name: 'Nam', exact: true }).click()
  await page.getByRole('button', { name: 'Tương tự nhất', exact: true }).click()
  await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).click()
  await page.route('**/api/search/image', route => route.fulfill({ json: { ...response,
    items: response.items.map(item => ({ ...item, matchedImage: { ...item.matchedImage, url: '/fixtures/new-winner.png' } })) } }))
  await search(page)
  await expect(input(page)).toHaveValue('')
  await expect(cards(page)).toHaveCount(12)
  await expect(cards(page).first().locator('img')).toHaveAttribute('src', '/fixtures/new-winner.png')
  await expect(page.getByRole('button', { name: 'Tương tự nhất', exact: true })).toBeVisible()
})

test('AI error clears old image results and allows a new search; invalid upload never submits', async ({ page }) => {
  await search(page)
  await input(page).fill('Polo'); await input(page).press('Enter')
  await page.route('**/api/search/image', route => route.fulfill({ status: 503, json: { message: 'MODA chưa sẵn sàng.' } }))
  await choose(page)
  await page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('MODA chưa sẵn sàng')
  await page.getByRole('button', { name: 'Đóng tìm bằng ảnh' }).click()
  await expect(input(page)).toHaveValue('Polo')
  await expect(cards(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('MODA chưa sẵn sàng')
  await page.getByRole('button', { name: 'Tìm lại bằng ảnh', exact: true }).click()
  await page.getByLabel('Chọn ảnh tìm kiếm').setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') })
  await expect(page.getByRole('alert')).toContainText('Chỉ hỗ trợ')
  await expect(page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true })).toBeDisabled()
  await page.route('**/api/search/image', route => route.fulfill({ json: response }))
  await page.getByLabel('Chọn ảnh tìm kiếm').setInputFiles({ name: 'query.png', mimeType: 'image/png', buffer: png })
  await page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(card(page, 'p0').locator('img')).toHaveAttribute('src', '/fixtures/winner-0.png')
})

test('broken override falls back to current default; other pages keep their default image', async ({ page }) => {
  await page.route('**/fixtures/winner-0.png', route => route.abort())
  await search(page)
  await expect(card(page, 'p0').locator('img')).toHaveAttribute('src', '/fixtures/color-0.png')
  await expect(card(page, 'p1').locator('img')).toHaveAttribute('src', '/fixtures/winner-1.png')
  await page.goto('/')
  await expect(card(page, 'p0').first().locator('img')).toHaveAttribute('src', '/fixtures/color-0.png')
})

test('empty AI list does not fall back to catalog', async ({ page }) => {
  await page.route('**/api/search/image', route => route.fulfill({ json: { ...response, indexedProductCount: 0, returnedProductCount: 0, items: [] } }))
  await search(page)
  await expect(page.getByText('Không có sản phẩm phù hợp với điều kiện hiện tại.', { exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
  await expect(page.getByLabel('Bỏ ảnh tìm kiếm')).toBeVisible()
})

test('mobile keeps keyword field full width and puts image and sort controls below it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const field = await input(page).boundingBox()
  const button = await page.getByRole('button', { name: 'Tìm bằng ảnh', exact: true }).boundingBox()
  expect(field.width).toBeGreaterThan(300)
  expect(button.y).toBeGreaterThanOrEqual(field.y + field.height)
  await search(page)
  await expect(page.getByLabel('Bỏ ảnh tìm kiếm')).toBeVisible()
})

test('cancelled old request cannot overwrite a newer image search', async ({ page }) => {
  let release
  let entered
  const started = new Promise(resolve => { entered = resolve })
  const waiting = new Promise(resolve => { release = resolve })
  let requests = 0
  await page.route('**/api/search/image', async route => {
    const ordinal = ++requests
    if (ordinal === 1) { entered(); await waiting }
    await route.fulfill({ json: ordinal === 1 ? { ...response, items: [] } : response }).catch(() => {})
  })
  await choose(page)
  await page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await started
  await page.getByRole('button', { name: 'Đóng tìm bằng ảnh' }).click()
  await search(page)
  release()
  await expect(cards(page)).toHaveCount(12)
  await expect(card(page, 'p0').locator('img')).toHaveAttribute('src', '/fixtures/winner-0.png')
})

test('browser timeout ends loading and allows retry', async ({ page }) => {
  await choose(page)
  await page.clock.install()
  let entered
  const started = new Promise(resolve => { entered = resolve })
  await page.route('**/api/search/image', () => { entered() })
  await page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true }).click()
  await started
  await page.clock.fastForward(35001)
  await expect(page.getByRole('alert')).toContainText('mất quá nhiều thời gian')
  await expect(page.getByRole('button', { name: 'Tìm sản phẩm tương tự', exact: true })).toBeEnabled()
})

const matchedColor = 'blue /+&'
const navigationProduct = { ...products[0], colors: [
  { colorId: matchedColor, colorName: 'Xanh', coverImage: '/fixtures/blue.png', images: ['/fixtures/blue.png'],
    sizes: [{ sizeId: 'blue-l', size: 'Blue L', available: true, inventory: 7, price: 490000 }] },
  { colorId: 'red', colorName: 'Đỏ', current: true, coverImage: '/fixtures/red.png', images: ['/fixtures/red.png'],
    sizes: [{ sizeId: 'red-m', size: 'Red M', available: true, inventory: 3, price: 290000 }] },
] }

for (const link of ['image', 'title', 'details']) {
  test(`matched color opens from ${link} link and survives refresh`, async ({ page }) => {
    await page.route('**/api/products/p0', route => route.fulfill({ json: navigationProduct }))
    await page.route('**/api/search/image', route => route.fulfill({ json: { ...response, items: [
      { ...response.items[0], product: navigationProduct, matchedImage: { ...response.items[0].matchedImage, colorId: matchedColor } },
    ] } }))
    await search(page)
    const item = card(page, 'p0')
    const expectedHref = '/product/p0?' + new URLSearchParams({ colorId: matchedColor })
    for (const anchor of await item.locator('a').all()) await expect(anchor).toHaveAttribute('href', expectedHref)
    if (link === 'image') await item.locator('a').first().click()
    else if (link === 'title') await item.getByRole('heading').getByRole('link').click()
    else await item.getByRole('link', { name: 'Xem chi tiết', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Xanh', exact: true })).toHaveClass(/active/)
    await expect(page.getByRole('button', { name: 'Blue L', exact: true })).toHaveClass(/active/)
    await expect(page.getByText('Tồn kho: 7', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: navigationProduct.title, exact: true }).first()).toHaveAttribute('src', '/fixtures/blue.png')
    await page.reload()
    await expect(page.getByRole('button', { name: 'Xanh', exact: true })).toHaveClass(/active/)
    await page.getByRole('button', { name: 'Đỏ', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Red M', exact: true })).toHaveClass(/active/)
  })
}

for (const colorId of [null, 'belongs-to-another-product']) {
  test(`detail falls back to current default for ${colorId === null ? 'missing' : 'invalid'} colorId`, async ({ page }) => {
    await page.route('**/api/products/p0', route => route.fulfill({ json: navigationProduct }))
    await page.goto('/product/p0' + (colorId ? '?' + new URLSearchParams({ colorId }) : ''))
    await expect(page.getByRole('button', { name: 'Đỏ', exact: true })).toHaveClass(/active/)
    await expect(page.getByRole('button', { name: 'Red M', exact: true })).toHaveClass(/active/)
    await expect(page.getByRole('img', { name: navigationProduct.title, exact: true }).first()).toHaveAttribute('src', '/fixtures/red.png')
  })
}

test('image match without color keeps plain product links', async ({ page }) => {
  await page.route('**/api/search/image', route => route.fulfill({ json: { ...response,
    items: [{ ...response.items[0], matchedImage: { ...response.items[0].matchedImage, colorId: null } }] } }))
  await search(page)
  for (const link of await card(page, 'p0').locator('a').all()) await expect(link).toHaveAttribute('href', '/product/p0')
})

test('sends the committed keyword and category to catalog search', async ({ page }) => {
  const samples = [
    { ...products[0], id: 'shirt', slug: 'shirt', title: 'Áo Thun Nam', categoryName: 'Áo Thun Nam' },
    { ...products[0], id: 'pants', slug: 'pants', title: 'Quần Nỉ MBQNI25013', categoryCode: 'QUAN' },
    { ...products[0], id: 'socks', slug: 'socks', title: 'Tất Cotton Cao Cấp', categoryCode: null },
    { ...products[0], id: 'jacket', slug: 'jacket', title: 'Áo Phao Nam', categoryName: 'Áo Phao' },
  ]
  await page.route(catalogSearch, route => fixturePage(route, samples))
  await page.reload()
  await input(page).fill('áo'); await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(2)
  await expect(card(page, 'pants')).toHaveCount(0)
  await expect(card(page, 'socks')).toHaveCount(0)
  await input(page).fill(''); await input(page).press('Enter')
  await page.getByRole('button', { name: 'Áo', exact: true }).click()
  await expect(cards(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  await input(page).fill('nam thun ao'); await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(1)
  await expect(card(page, 'shirt')).toBeVisible()
  await input(page).fill('mbqni250'); await input(page).press('Enter')
  await expect(cards(page)).toHaveCount(1)
  await expect(card(page, 'pants')).toBeVisible()
})

test('Back restores text, draft input, filters, sorting and cached catalog', async ({ page }) => {
  let catalogCalls = 0
  page.on('request', request => { if (catalogSearch(new URL(request.url()))) catalogCalls++ })
  await page.getByRole('button', { name: 'Nam', exact: true }).click()
  await page.getByRole('button', { name: 'Áo', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Áo polo', exact: true }).check()
  await page.getByRole('button', { name: '200K - 500K', exact: true }).click()
  await input(page).fill('Polo'); await input(page).press('Enter')
  await page.getByRole('button', { name: 'Sắp xếp giá', exact: true }).click()
  await expect(cards(page)).toHaveCount(12)
  await page.getByPlaceholder('Tìm loại (VD: Polo, Jeans...)').fill('Polo')
  await input(page).fill('nội dung chưa Enter')
  const titles = await cards(page).locator('h3').allTextContents()
  const callsBefore = catalogCalls
  await cards(page).first().locator('a').first().click()
  await page.waitForURL('**/product/**')
  await page.goBack()
  await expect(input(page)).toHaveValue('nội dung chưa Enter')
  await expect(page.getByRole('button', { name: 'Nam', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Áo', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '200K - 500K', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: 'Áo polo', exact: true })).toBeChecked()
  await expect(page.getByPlaceholder('Tìm loại (VD: Polo, Jeans...)')).toHaveValue('Polo')
  await expect(page.getByRole('button', { name: 'Giá cao → thấp', exact: true })).toBeVisible()
  await expect(cards(page).locator('h3')).toHaveText(titles)
  expect(catalogCalls).toBe(callsBefore)
})

test('Back restores image results, preview, filters, expanded list and scroll without AI', async ({ page }) => {
  let calls = 0
  page.on('request', request => { if (request.url().endsWith('/api/search/image')) calls++ })
  await search(page)
  await input(page).fill('Polo'); await input(page).press('Enter')
  await page.getByRole('button', { name: 'Nam', exact: true }).click()
  await page.getByRole('button', { name: 'Áo', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Áo polo', exact: true }).check()
  await page.getByRole('button', { name: 'Tương tự nhất', exact: true }).click()
  await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).click()
  await expect(cards(page)).toHaveCount(15)
  const preview = page.getByRole('img', { name: 'Ảnh tìm kiếm', exact: true })
  const previewUrl = await preview.getAttribute('src')
  const titles = await cards(page).locator('h3').allTextContents()
  const item = cards(page).nth(12)
  await item.scrollIntoViewIfNeeded()
  const savedY = await page.evaluate(() => window.scrollY)
  await item.locator('a').first().click()
  await page.waitForURL('**/product/**')
  await page.goBack()
  await expect(cards(page)).toHaveCount(15)
  await expect(input(page)).toHaveValue('Polo')
  await expect(page.getByRole('checkbox', { name: 'Áo polo', exact: true })).toBeChecked()
  await expect(preview).toHaveAttribute('src', previewUrl)
  expect(await page.evaluate(async url => (await fetch(url)).ok, previewUrl)).toBe(true)
  await expect(cards(page).locator('h3')).toHaveText(titles)
  await expect(card(page, 'p0').locator('img')).toHaveAttribute('src', '/fixtures/winner-0.png')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(savedY, 0)
  expect(calls).toBe(1)
  await page.getByRole('button', { name: 'Giá cao → thấp', exact: true }).click()
  await expect(cards(page)).toHaveCount(12)
  await page.getByRole('button', { name: 'Bỏ ảnh tìm kiếm', exact: true }).click()
  expect(await page.evaluate(async url => { try { await fetch(url); return false } catch { return true } }, previewUrl)).toBe(true)
})
