function normalizeText(value) {
  if (value == null) return ''
  return String(value).trim()
}

function normalizeNumber(value, fallback = 0) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function createEmptyOrder() {
  return {
    status: 'processing',
    note: ''
  }
}

export function normalizeOrderFromApi(order) {
  return {
    ...createEmptyOrder(),
    status: normalizeText(order?.status).toLowerCase() || 'processing',
    note: normalizeText(order?.note)
  }
}

export function normalizeOrderForSubmit(order) {
  return {
    status: normalizeText(order?.status).toLowerCase(),
    note: normalizeText(order?.note)
  }
}

export function normalizeOrderMetaFromApi(order) {
  return {
    id: normalizeText(order?.id),
    status: normalizeOrderFromApi(order).status,
    total: order?.total ?? null,
    paymentMethod: order?.paymentMethod || 'COD',
    paymentStatus: order?.paymentStatus || 'PENDING',
    paymentRequiresReview: Boolean(order?.paymentRequiresReview),
    paymentTxnRef: order?.paymentTxnRef ?? null,
    paymentExpiresAt: order?.paymentExpiresAt ?? null,
    paymentFailureReason: order?.paymentFailureReason ?? null,
    paidAt: order?.paidAt ?? null,
    fullName: normalizeText(order?.fullName),
    phone: normalizeText(order?.phone),
    email: normalizeText(order?.email),
    itemsSubtotal: order?.itemsSubtotal ?? (order?.total == null ? null : normalizeNumber(order.total) - normalizeNumber(order?.shippingFee)),
    shippingFee: order?.shippingFee ?? 0,
    shippingRouteStatus: order?.shippingRouteStatus ?? null,
    createdAt: order?.createdAt ?? null,
    updatedAt: order?.updatedAt ?? null,
    note: normalizeText(order?.note),
    deliveryAddress: normalizeText(order?.deliveryFormattedAddress) ||
      [normalizeText(order?.addressLine), normalizeText(order?.city)].filter(Boolean).join(', '),
    deliveryAddressSource: order?.deliveryAddressSource || null,
    items: Array.isArray(order?.items)
      ? order.items.map((item) => ({
          productId: normalizeText(item?.productId),
          title: normalizeText(item?.title),
          color: normalizeText(item?.color),
          size: normalizeText(item?.size),
          quantity: normalizeNumber(item?.quantity, 0),
          price: item?.price ?? null
        }))
      : []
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

  const normalizedField = field.replace(/^order\./, '')
  return normalizedField === 'status' || normalizedField === 'note' ? normalizedField : null
}
