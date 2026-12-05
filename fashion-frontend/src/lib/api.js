import { getAccessToken, getAuth, setAuth, clearAuth } from './auth'

export async function apiGet(path, options) {
  const response = await fetch(path, options)
  if (!response.ok) {
    const error = new Error(`API ${response.status}`)
    error.status = response.status
    throw error
  }
  return readJson(response)
}

export async function apiRequest(path, options = {}) {
  const token = getAccessToken()
  
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {})
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let resp = await fetch(path, { ...options, headers })
  
  // Nếu token hết hạn (401/403), thử refresh
  if (resp.status === 401 || resp.status === 403) {
    const auth = getAuth()
    if (auth?.refreshToken) {
      try {
        // Gọi endpoint refresh token
        const refreshResp = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: auth.refreshToken })
        })
        
        if (refreshResp.ok) {
          const newAuth = await refreshResp.json()
          setAuth(newAuth) // Lưu token mới
          
          // Thử lại request ban đầu với token mới
          headers.Authorization = `Bearer ${newAuth.accessToken}`
          resp = await fetch(path, { ...options, headers })
        } else {
          clearAuth() // Token hết hạn, quay về login
        }
      } catch (err) {
        clearAuth()
      }
    }
  }
  
  if (!resp.ok) {
    const responseText = await resp.text()
    let payload
    try {
      payload = responseText ? JSON.parse(responseText) : null
    } catch {
      // Keep plain-text responses unchanged.
    }
    const error = new Error(payload?.message || payload?.error || responseText || `API ${resp.status}`)
    error.status = resp.status
    error.code = payload?.code
    error.quote = payload?.quote
    error.retryAfter = Number(payload?.retryAfter ?? resp.headers.get('Retry-After'))
    throw error
  }
  return readJson(resp)
}

async function readJson(response) {
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

export function formatPrice(vnd) {
  return new Intl.NumberFormat('vi-VN').format(vnd || 0) + ' đ'
}
