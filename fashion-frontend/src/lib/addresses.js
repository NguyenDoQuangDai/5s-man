function createRequestId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function createAddressSessionToken() {
  return createRequestId()
}

async function addressRequest(path, params, sessionToken, signal) {
  const searchParams = new URLSearchParams(params)
  const response = await fetch(`/api/addresses${path}?${searchParams}`, {
    headers: {
      Accept: 'application/json',
    },
    signal,
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(payload?.message || payload?.error || `Address API ${response.status}`)
    error.code = payload?.code
    error.status = response.status
    error.retryAfter = payload?.retryAfter || payload?.retry_after
    throw error
  }

  return payload
}

export function suggestAddresses(input, sessionToken, signal) {
  return addressRequest('/suggest', {
    input,
    lang: 'vi',
    country: 'VN',
    sessionToken,
  }, sessionToken, signal)
}

export function resolveAddress(placeId, sessionToken, signal, suggestion = {}) {
  return addressRequest('/resolve', {
    id: placeId,
    source: suggestion.source || 'GOGODUK',
    ...(suggestion.selectionToken ? { selectionToken: suggestion.selectionToken } : {}),
    lang: 'vi',
    sessionToken,
  }, sessionToken, signal)
}
