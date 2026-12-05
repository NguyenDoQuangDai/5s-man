const { test, expect } = require('@playwright/test')
const taxonomy = require('../../fashion-backend/src/main/resources/product-types.json')

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fashion-demo-auth', JSON.stringify({
    accessToken: 'fixture', user: { roles: ['ADMIN'] },
  })))
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/admin/products/options/types', route => route.fulfill({ json: Object.keys(taxonomy) }))
})

const product = {
  id: 'test-product', slug: 'old-slug', title: 'Áo thử', type: 'SHORTS',
  catalogEligible: true, published: true, purchasable: false, productRevision: 3, price: 20000,
  colors: [{ colorId: 'blue', colorName: 'Xanh', sizes: [{ sizeId: 'M', size: 'M', inventory: 3, inventoryRevision: 1, price: 19999 }] }],
}

test('saves unrelated edits without price or stock and keeps the sale switch in sync', async ({ page }) => {
  const requests = []
  const writes = []
  let saved = { ...product }
  page.on('request', request => requests.push(request.url()))
  await page.route('**/api/admin/products/test-product', route => {
    if (route.request().method() === 'PATCH') {
      const payload = route.request().postDataJSON()
      writes.push(payload)
      saved = { ...saved, ...payload.changes, productRevision: saved.productRevision + 1 }
    }
    return route.fulfill({ json: saved })
  })
  await page.goto('/admin/products/test-product/edit')
  const save = page.getByRole('button', { name: 'Lưu', exact: true })
  const visibility = page.getByRole('switch', { name: 'Đăng bán' })
  await expect(visibility).not.toBeChecked()
  await expect(page.getByText('Đồng bộ & kiểm tra trạng thái')).toHaveCount(0)
  await expect(page.locator('.admin-payload-preview')).toHaveCount(0)
  await expect(page.locator('[name$=".price"]')).toHaveCount(0)
  await page.getByText('Thông tin kỹ thuật', { exact: true }).click()
  await expect(page.getByLabel('Slug sản phẩm')).toHaveValue('old-slug')
  await expect(page.getByLabel('Slug sản phẩm')).not.toBeEditable()
  await page.locator('[name="colors.0.sizes.0.inventory"]').fill('')
  await expect(save).toBeDisabled()
  await page.locator('[name="colors.0.sizes.0.inventory"]').fill('3')
  await page.locator('[name=description]').fill('Bản nháp đang sửa')
  await save.click()
  await expect.poll(() => writes[0]).toEqual({ productRevision: 3, changes: { description: 'Bản nháp đang sửa' } })
  await expect(save).toBeDisabled()
  await visibility.check()
  await save.click()
  await expect.poll(() => writes[1]?.changes).toEqual({ purchasable: true })
  await expect(save).toBeDisabled()
  await visibility.uncheck()
  await save.click()
  await expect.poll(() => writes[2]?.changes).toEqual({ published: false, purchasable: false })
  expect(requests.filter(url => /\/ai-sync|\/similar|\/outfit-suggestions/.test(url))).toEqual([])
})

test('requires an integer price and explicit inventory for a draft', async ({ page }) => {
  let created
  await page.route('**/api/admin/products', async route => {
    created = route.request().postDataJSON()
    await route.fulfill({ json: created })
  })
  await page.route('**/api/admin/products/new-shirt', route => route.fulfill({ json: created }))
  await page.goto('/admin/products/new')
  const save = page.getByRole('button', { name: 'Lưu', exact: true })
  await page.getByLabel('Tên sản phẩm').fill('Áo mới')
  await page.getByLabel('Mã sản phẩm').fill('new-shirt')
  await page.getByLabel('Loại sản phẩm').selectOption('SHIRT')
  await page.getByLabel('Giới tính').selectOption('nữ')
  await page.getByLabel('Mã màu').fill('green')
  await page.getByLabel('Tên màu').fill('Xanh lá')
  await expect(page.getByRole('heading', { name: 'Xanh lá' })).toBeVisible()
  await page.getByLabel('Mã kích cỡ').fill('M')
  await page.getByLabel('Tên kích cỡ').fill('M')
  await expect(page.getByText('Thẻ sản phẩm', { exact: true })).toHaveCount(0)
  const stock = page.getByLabel('Tồn kho')
  const price = page.getByLabel('Giá bán (đ)')
  await expect(stock).toHaveValue('')
  await expect(price).toHaveAttribute('step', '1')
  await stock.fill('0')
  await price.fill('0')
  await expect(save).toBeDisabled()
  await price.fill('339000.50')
  await expect(save).toBeDisabled()
  await price.fill('339000')
  await stock.fill('-1')
  await expect(save).toBeDisabled()
  await stock.fill('0.5')
  await expect(save).toBeDisabled()
  await stock.fill('0')
  await save.click()
  await expect(page).toHaveURL(/new-shirt\/edit$/)
  expect(created).toMatchObject({ id: 'new-shirt', slug: 'new-shirt', price: 339000 })
  expect(created.colors[0].sizes[0]).toMatchObject({ inventory: 0, sku: null })
  expect(created.colors[0].sizes[0]).not.toHaveProperty('price')
})

test('shows retry instead of a blank form when loading a product fails', async ({ page }) => {
  let attempts = 0
  await page.route('**/api/admin/products/test-product', route => {
    if (++attempts === 1) return route.fulfill({ status: 404 })
    return route.fulfill({ json: product })
  })
  await page.goto('/admin/products/test-product/edit')
  const retry = page.getByRole('button', { name: 'Thử lại', exact: true })
  await expect(retry).toBeVisible()
  await expect(page.getByLabel('Tên sản phẩm')).toHaveCount(0)
  await retry.click()
  await expect(page.getByLabel('Tên sản phẩm')).toHaveValue(product.title)
})

test('Admin hides retired type choices and preserves the type of an existing product', async ({ page }) => {
  const types = Object.keys(taxonomy)
  const archived = {
    id: 'archived-socks', title: 'Tất đã ngừng bán', type: 'SOCKS', productRevision: 3, price: 20000,
    colors: [{ colorId: 'blue', colorName: 'Xanh', sizes: [{ sizeId: 'M', size: 'M', inventory: 3, inventoryRevision: 1 }] }],
  }
  let patch
  await page.route('**/api/admin/products/options/types', route => route.fulfill({ json: types }))
  await page.route('**/api/admin/products/archived-socks', route => {
    if (route.request().method() === 'PATCH') patch = route.request().postDataJSON()
    return route.fulfill({ json: { ...archived, ...patch?.changes } })
  })

  const type = page.locator('select[name="type"]')
  const choices = type.locator('option:not([hidden])')
  await page.goto('/admin/products/new')
  await expect(choices).toHaveCount(21)
  await expect(type.locator('option[value="BRA"], option[value="JUMPSUIT"], option[value="SOCKS"]')).toHaveCount(0)

  await page.goto('/admin/products/archived-socks/edit')
  await expect(type).toHaveValue('SOCKS')
  await expect(type.locator('option[value="SOCKS"]')).toHaveAttribute('hidden', '')
  await expect(choices).toHaveCount(21)
  await page.locator('[name="description"]').fill('Cập nhật mô tả')
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect.poll(() => patch?.changes).toEqual({ description: 'Cập nhật mô tả' })
  await expect(type).toHaveValue('SOCKS')
})
