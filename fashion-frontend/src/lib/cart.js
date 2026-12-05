import { apiRequest, apiGet } from './api'
import { getClientId, getUser, isAuthenticated } from './auth'

const KEY = 'fashion-demo-cart'
const CACHE_KEY = 'fashion-demo-cart-cache'

export function getCart() {
  try {
    const items = JSON.parse(localStorage.getItem(KEY) || '[]')
    return (items || []).map((item) => {
      if (item.variantKey) return item
      return {
        ...item,
        variantKey: buildVariantKey(item.productId, {
          colorName: item.colorName,
          size: item.sizeName || item.size,
        }),
      }
    })
  } catch {
    return []
  }
}

export function setCart(items) {
  localStorage.setItem(KEY, JSON.stringify(items))
}

function getCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')
  } catch {
    return {}
  }
}

function setCache(cache) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
}

function normalizeCache(raw) {
  if (raw?.products || raw?.variants) {
    return {
      products: raw.products || {},
      variants: raw.variants || {},
    }
  }
  return { products: raw || {}, variants: {} }
}

function buildVariantKey(productId, variant) {
  const colorKey = variant?.colorId || variant?.colorName || 'default'
  const sizeKey = variant?.sizeId || variant?.size || 'default'
  return `${productId}::${colorKey}::${sizeKey}`
}

function stashProduct(product, variant) {
  if (!product?.id) return
  const cache = normalizeCache(getCache())
  const defaultColor = product.colors?.[0]
  const cartImage = variant?.image || defaultColor?.coverImage || product.coverImage || product.images?.[0] || ''
  cache.products[product.id] = {
    title: product.title,
    price: product.price,
    image: cartImage,
    url: product.url,
  }
  if (variant) {
    const variantKey = buildVariantKey(product.id, variant)
    cache.variants[variantKey] = {
      productId: product.id,
      colorId: variant.colorId || null,
      colorName: variant.colorName || null,
      colorCode: variant.colorCode || null,
      sizeId: variant.sizeId || null,
      size: variant.size || null,
      image: cartImage,
    }
  }
  setCache(cache)
}

function mergeCart(serverItems) {
  const cache = normalizeCache(getCache())
  return (serverItems || []).map((item) => {
    const meta = cache.products[item.productId] || {}
    const variant = {
      colorId: item.colorId || null,
      colorName: item.colorName || null,
      sizeId: item.sizeId || null,
      size: item.sizeName || item.size || null,
    }
    const cachedVariant = cache.variants[buildVariantKey(item.productId, variant)] || {}
    return {
      productId: item.productId,
      quantity: item.quantity,
      variantKey: buildVariantKey(item.productId, variant),
      title: meta.title || item.title || item.productId,
      price: meta.price ?? item.price ?? 0,
      image: cachedVariant.image || meta.image || item.image || '',
      url: meta.url || item.url || '',
      colorName: item.colorName || null,
      sizeName: item.sizeName || item.size || null,
      colorId: item.colorId || null,
      sizeId: item.sizeId || null,
    }
  })
}

export async function syncCart(clientId = getClientId()) {
  const local = getCart()
  const owner = getUser()?.id || null
  const data = (!isAuthenticated() && local.length > 0
    ? local
    : await apiRequest(`/api/cart?clientId=${clientId}`)) || []
  if ((getUser()?.id || null) !== owner) return getCart()
  // Reprice both browser and account carts from the current catalog.
  const productIds = [...new Set(data.map(item => item.productId))]
  const products = await Promise.all(productIds.map(id => apiGet(`/api/products/${encodeURIComponent(id)}`).catch(() => null)))
  if ((getUser()?.id || null) !== owner) return getCart()
  for (const product of products) {
    if (!product?.id) continue
    for (const item of data.filter(item => item.productId === product.id)) {
      const color = product.colors?.find(c => c.colorId === item.colorId)
      stashProduct(product, { colorId: item.colorId, colorName: item.colorName, colorCode: item.colorCode,
        sizeId: item.sizeId, size: item.sizeName || item.size,
        image: color?.coverImage || item.image || product.coverImage })
    }
  }
  const merged = mergeCart(data)
  setCart(merged)
  return merged
}

export function clearCart() {
  setCart([])
}

export async function addToCart(product, qty = 1, options = {}) {
  if (!product?.id) return getCart()
  const clientId = options.clientId || getClientId()
  const variant = {
    colorId: options.colorId || null,
    colorName: options.colorName || null,
    colorCode: options.colorCode || null,
    sizeId: options.sizeId || null,
    size: options.size || null,
    sizeName: options.sizeName || options.size || null,
    image: options.image || null,
  }
  const owner = getUser()?.id || null
  await apiRequest(`/api/cart?clientId=${clientId}`, {
    method: 'POST',
    body: JSON.stringify({
      productId: product.id,
      quantity: qty,
      colorId: variant.colorId,
      colorName: variant.colorName,
      sizeId: variant.sizeId,
      sizeName: variant.sizeName,
    }),
  })
  if ((getUser()?.id || null) !== owner) return getCart()

  const variantKey = buildVariantKey(product.id, variant)
  stashProduct(product, variant)
  const current = getCart()
  const idx = current.findIndex((it) => it.variantKey === variantKey)
  if (idx >= 0) {
    current[idx].quantity += qty
    current[idx].price = product.price
  } else {
    const cache = normalizeCache(getCache())
    const productMeta = cache.products[product.id] || {}
    const variantMeta = cache.variants[variantKey] || {}
    current.push({
      productId: product.id,
      variantKey,
      quantity: qty,
      title: productMeta.title || product.title,
      price: product.price,
      image: variantMeta.image || productMeta.image || '',
      url: productMeta.url || product.url || '',
      colorName: variantMeta.colorName || variant.colorName || null,
      colorCode: variantMeta.colorCode || variant.colorCode || null,
      size: variantMeta.size || variant.size || null,
      sizeName: variant.sizeName || variant.size || null,
      colorId: variantMeta.colorId || variant.colorId || null,
      sizeId: variantMeta.sizeId || variant.sizeId || null,
    })
  }
  setCart(current)
  return current
}

export async function removeFromCart(productId, variantKey, clientId = getClientId()) {
  const removed = getCart().find(x => x.variantKey === variantKey)
  const next = getCart().filter((x) => x.variantKey !== variantKey)
  setCart(next)
  try {
    if (removed) {
      await apiRequest(`/api/cart?clientId=${clientId}`, {
        method: 'PUT',
        body: JSON.stringify({ productId, quantity: 0,
          colorId: removed.colorId, colorName: removed.colorName,
          sizeId: removed.sizeId, sizeName: removed.sizeName || removed.size }),
      })
    } else {
      await apiRequest(`/api/cart/${productId}?clientId=${clientId}`, { method: 'DELETE' })
    }
  } catch (error) {
    console.error('cart:remove failed', { productId, variantKey, clientId, error })
    throw error
  }
  return next
}

export async function updateQty(productId, variantKey, qty, clientId = getClientId()) {
  const current = getCart()
  const idx = current.findIndex((it) => it.variantKey === variantKey)
  if (idx >= 0) {
    current[idx].quantity = Math.max(1, Number(qty) || 1)
  }
  setCart(current)
  const variantItem = current.find((item) => item.variantKey === variantKey)
  const quantity = variantItem?.quantity || 0
  try {
    await apiRequest(`/api/cart?clientId=${clientId}`, {
      method: 'PUT',
      body: JSON.stringify({
        productId,
        quantity,
        colorId: variantItem?.colorId || null,
        colorName: variantItem?.colorName || null,
        sizeId: variantItem?.sizeId || null,
        sizeName: variantItem?.sizeName || variantItem?.size || null,
      }),
    })
  } catch (error) {
    console.error('cart:update failed', { productId, variantKey, quantity, clientId, error })
    throw error
  }
  return current
}

export function cartTotal(items) {
  return (items || []).reduce((sum, it) => sum + (it.price || 0) * (it.quantity || 0), 0)
}
