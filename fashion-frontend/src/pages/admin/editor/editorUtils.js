export function createEmptySize() {
  return {
    sizeId: '',
    size: '',
    inventory: null,
    sku: ''
  }
}

export function createEmptyColor() {
  return {
    colorId: '',
    colorName: '',
    coverImage: '',
    images: [],
    sizes: [createEmptySize()]
  }
}

export function createEmptyProduct() {
  return {
    id: '',
    slug: '',
    title: '',
    brand: '',
    gender: '',
    categoryName: '',
    categorySlug: '',
    shortDescription: '',
    description: '',
    canonicalUrl: '',
    price: '',
    coverImage: '',
    generalImages: [],
    soldCount: 0,
    url: '',
    colors: [createEmptyColor()]
  }
}

function normalizeString(value) {
  if (value == null) return ''
  return String(value).trim()
}

function normalizeStringArray(values) {
  if (!Array.isArray(values)) return []
  return values
    .map((item) => normalizeString(item))
    .filter(Boolean)
}

function normalizeNonNegativeInt(value, fallback = 0) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  if (n < 0) return 0
  return Math.floor(n)
}

export function isProductForSale(product) {
  return Boolean(product.catalogEligible && product.published && product.purchasable)
}

export function normalizeProductFromApi(product) {
  if (!product || typeof product !== 'object') {
    return createEmptyProduct()
  }

  const normalized = {
    ...createEmptyProduct(),
    catalogEligible: product.catalogEligible ?? false, published: product.published ?? false, purchasable: product.purchasable ?? false, outfitEligible: product.outfitEligible ?? false, type: product.type ?? '',
    id: normalizeString(product.id),
    productRevision: product.productRevision ?? 0,
    slug: normalizeString(product.slug),
    title: normalizeString(product.title),
    brand: normalizeString(product.brand),
    gender: normalizeString(product.gender),
    categoryName: normalizeString(product.categoryName),
    categorySlug: normalizeString(product.categorySlug),
    shortDescription: normalizeString(product.shortDescription),
    description: normalizeString(product.description),
    canonicalUrl: normalizeString(product.canonicalUrl),
    price: product.price == null ? '' : String(product.price),
    coverImage: normalizeString(product.coverImage),
    generalImages: normalizeStringArray(product.generalImages),
    soldCount: normalizeNonNegativeInt(product.soldCount, 0),
    url: normalizeString(product.url),
    colors: []
  }

  if (Array.isArray(product.colors) && product.colors.length) {
    normalized.colors = product.colors.map((color) => ({
      ...createEmptyColor(),
      colorId: normalizeString(color?.colorId),
      colorName: normalizeString(color?.colorName),
      coverImage: normalizeString(color?.coverImage),
      images: normalizeStringArray(color?.images),
      sizes: Array.isArray(color?.sizes) && color.sizes.length
        ? color.sizes.map((size) => ({
            ...createEmptySize(),
            sizeId: normalizeString(size?.sizeId),
            size: normalizeString(size?.size),
            inventory: size?.inventory == null ? null : Number(size.inventory),
            inventoryRevision: size?.inventoryRevision ?? null,
            sku: normalizeString(size?.sku)
          }))
        : [createEmptySize()]
    }))
  }

  return normalized
}

export function normalizeProductForSubmit(product) {
  const safe = normalizeProductFromApi(product)

  return {
    id: safe.id,
    catalogEligible: safe.catalogEligible, published: safe.published, purchasable: safe.purchasable, outfitEligible: safe.outfitEligible, type: safe.type,
    slug: safe.slug || null,
    title: safe.title,
    brand: safe.brand || null,
    gender: safe.gender || null,
    categoryName: safe.categoryName || null,
    categorySlug: safe.categorySlug || null,
    shortDescription: safe.shortDescription || null,
    description: safe.description || null,
    canonicalUrl: safe.canonicalUrl || null,
    price: safe.price === '' ? null : Number(safe.price),
    coverImage: safe.coverImage || null,
    generalImages: normalizeStringArray(safe.generalImages),
    soldCount: normalizeNonNegativeInt(safe.soldCount, 0),
    url: safe.url || null,
    colors: safe.colors.map((color) => ({
      colorId: normalizeString(color.colorId) || null,
      colorName: normalizeString(color.colorName) || null,
      coverImage: normalizeString(color.coverImage) || null,
      images: normalizeStringArray(color.images),
      sizes: (Array.isArray(color.sizes) ? color.sizes : []).map((size) => ({
        sizeId: normalizeString(size.sizeId) || null,
        size: normalizeString(size.size) || null,
        inventory: size.inventory,
        inventoryRevision: size.inventoryRevision ?? null,
        sku: normalizeString(size.sku) || null
      }))
    }))
  }
}

export function decodeApiErrorMessage(message) {
  if (!message) return null
  try {
    return JSON.parse(message)
  } catch {
    return null
  }
}

export function mapBackendFieldToFormPath(field) {
  if (!field || typeof field !== 'string') return null

  const normalizedField = field
    .replace(/\[(\d+)\]/g, '.$1')
    .replace(/^product\./, '')

  const directFields = new Set([
    'id',
    'slug',
    'title',
    'brand',
    'gender',
    'categoryName',
    'categorySlug',
    'shortDescription',
    'description',
    'canonicalUrl',
    'price',
    'coverImage',
    'generalImages',
    'soldCount',
    'url'
  ])

  if (directFields.has(normalizedField) || normalizedField.startsWith('colors.')) {
    return normalizedField
  }

  return null
}

export function productChanges(before, after) {
  const changes = {}
  const stock = []
  const original = normalizeProductForSubmit(before)
  for (const key of Object.keys(after)) {
    if (['id', 'slug', 'soldCount', 'colors'].includes(key)) continue
    if (JSON.stringify(original[key]) !== JSON.stringify(after[key])) changes[key] = after[key]
  }
  function variants(colors, collectStock) {
    return colors.map(color => {
      const previous = original.colors.find(item => item.colorId === color.colorId)
      return { ...color, sizes: color.sizes.map(size => {
        const old = previous?.sizes.find(item => item.sizeId === size.sizeId)
        if (!old) return size
        const { inventory, inventoryRevision, ...metadata } = size
        if (collectStock && inventory !== old.inventory) {
          stock.push({ colorId: color.colorId, sizeId: size.sizeId, inventory, inventoryRevision: old.inventoryRevision })
        }
        return metadata
      }) }
    })
  }
  const colors = variants(after.colors, true)
  if (JSON.stringify(colors) !== JSON.stringify(variants(original.colors, false))) changes.colors = colors
  return { productRevision: before.productRevision, changes, ...(stock.length ? { stock } : {}) }
}
