import React from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { clearAuth, isAuthenticated } from '../lib/auth'

const links = [
  ['/', 'Trang chủ'],
  ['/search', 'Tìm kiếm'],
  ['/cart', 'Giỏ hàng'],
]

export default function Layout({ children }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const logout = () => {
    clearAuth()
    navigate('/')
  }

  return (
    <div className="store-shell">
      <header className="store-header">
        <div className="store-header-inner">
          <Link className="store-brand" to="/">5S Man</Link>
          <nav className="store-nav" aria-label="Điều hướng chính">
            {links.map(([to, label]) => <NavLink end key={to} to={to} className="store-nav-link">{label}</NavLink>)}
            {isAuthenticated() ? (
              <>
                <NavLink to="/profile" className="store-nav-link">Tài khoản</NavLink>
                <button type="button" className="store-nav-link" onClick={logout}>Đăng xuất</button>
              </>
            ) : (
              <>
                <NavLink to="/login" className="store-nav-link">Đăng nhập</NavLink>
                <NavLink to="/register" className="store-nav-link">Đăng ký</NavLink>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="store-main">{children}</main>
      {pathname === '/cart' && <footer className="store-footer">
        <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a>
        {' · '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      </footer>}
    </div>
  )
}
