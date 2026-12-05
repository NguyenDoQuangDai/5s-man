const AUTH_KEY = 'fashion-demo-auth'
const CLIENT_ID_KEY = 'fashion-demo-client-id'

export function getAuth() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null')
  } catch {
    return null
  }
}

export function setAuth(auth) {
  const previous = getUser()?.id || null
  const next = auth?.user?.id || null
  if (previous !== next) {
    localStorage.removeItem('fashion-demo-cart')
    localStorage.removeItem('fashion-demo-cart-cache')
  }
  localStorage.setItem(AUTH_KEY, JSON.stringify(auth))
  if (previous !== next) window.dispatchEvent(new Event('fashion-auth-changed'))
}

export function clearAuth() {
  localStorage.removeItem(AUTH_KEY)
  localStorage.removeItem('fashion-demo-cart')
  localStorage.removeItem('fashion-demo-cart-cache')
  localStorage.removeItem(CLIENT_ID_KEY)
  window.dispatchEvent(new Event('fashion-auth-changed'))
}

export function getAccessToken() {
  return getAuth()?.accessToken || ''
}

export function getUser() {
  return getAuth()?.user || null
}

export function isAuthenticated() {
  return Boolean(getAccessToken())
}

export function isAdmin() {
  const roles = getAuth()?.user?.roles || []
  return roles.includes('ADMIN') || roles.includes('ROLE_ADMIN')
}

export function getClientId() {
  const existing = localStorage.getItem(CLIENT_ID_KEY)
  if (existing) return existing
  const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `guest-${Date.now()}-${Math.random().toString(16).slice(2)}`
  localStorage.setItem(CLIENT_ID_KEY, id)
  return id
}
