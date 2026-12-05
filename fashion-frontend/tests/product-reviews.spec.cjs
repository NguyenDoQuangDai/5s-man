const { test, expect } = require('@playwright/test')

test('product review can open existing media and submit via the original endpoint', async ({ page }) => {
  const product = { id: 'review-product', slug: 'review-product', title: 'Áo thử nghiệm', price: 100000, colors: [] }
  let submitted
  await page.addInitScript(() => {
    localStorage.setItem('fashion-demo-auth', JSON.stringify({
      accessToken: 'customer-test',
      user: { id: 'reviewer', fullName: 'Khách hàng', email: 'customer@example.test', roles: ['USER'] },
    }))
  })
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/products/review-product', route => route.fulfill({ json: product }))
  await page.route('**/api/reviews?*', route => route.fulfill({ json: [{
    id: 'review-existing', comment: 'Đánh giá đã duyệt', rating: 5, guestName: 'Người mua',
    images: [{ id: 'image', imageUrl: '/fixtures/review.png' }],
  }] }))
  await page.route('**/api/reviews', route => {
    submitted = route.request().postData()
    return route.fulfill({ status: 201, json: {} })
  })
  await page.route('**/fixtures/review.png', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64'),
  }))

  await page.goto('/product/review-product')
  await page.getByRole('button', { name: 'Phóng to ảnh đánh giá' }).click()
  await expect(page.getByRole('dialog', { name: 'Ảnh đánh giá sản phẩm' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByPlaceholder('Chia sẻ trải nghiệm của bạn về sản phẩm này...').fill('Đánh giá kiểm thử')
  await page.getByRole('button', { name: 'Gửi đánh giá' }).click()
  await expect(page.getByText('Đánh giá đã được gửi và đang chờ admin duyệt')).toBeVisible()
  expect(submitted).toContain('"productId":"review-product"')
  expect(submitted).toContain('"comment":"Đánh giá kiểm thử"')
})

test('admin can hide and show reviews without a delete button', async ({ page }) => {
  const review = { id: 21, productId: 'review-product', comment: 'Đánh giá kiểm thử', visibility: 'VISIBLE' }
  const changes = []
  await page.addInitScript(() => {
    localStorage.setItem('fashion-demo-auth', JSON.stringify({
      accessToken: 'admin-test',
      user: { id: 'admin-id', roles: ['ADMIN'] },
    }))
  })
  await page.route('**/api/admin/reviews', route => route.fulfill({ json: [review] }))
  await page.route(`**/api/admin/reviews/${review.id}/visibility`, route => {
    review.visibility = route.request().postDataJSON()
    changes.push([route.request().method(), review.visibility])
    return route.fulfill({ json: review })
  })

  await page.goto('/admin/reviews')
  const table = page.getByRole('region', { name: 'Bảng đánh giá' })
  const hide = table.getByRole('button', { name: 'Ẩn', exact: true })
  await expect(hide).toBeVisible()
  await expect(table.getByRole('button', { name: 'Xóa', exact: true })).toHaveCount(0)
  await hide.click()
  await expect(table.getByText('HIDDEN', { exact: true })).toBeVisible()
  await table.getByRole('button', { name: 'Hiện', exact: true }).click()
  await expect(table.getByText('VISIBLE', { exact: true })).toBeVisible()
  expect(changes).toEqual([['PUT', 'HIDDEN'], ['PUT', 'VISIBLE']])
})
