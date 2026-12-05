import React from 'react'
import { NavLink } from 'react-router-dom'
import { clearAuth, getUser } from '../lib/auth'

const nav = [
  { to: '/admin', label: 'Tổng quan' },
  { to: '/admin/products', label: 'Sản phẩm' },
  { to: '/admin/orders', label: 'Đơn hàng' },
  { to: '/admin/users', label: 'Người dùng' },
  { to: '/admin/reviews', label: 'Đánh giá' },
]

export default function AdminLayout({ children, confirmNavigation }) {
  const user = getUser()

  const logout = () => {
    if (confirmNavigation && !confirmNavigation()) return
    clearAuth()
    window.location.assign('/admin/login')
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-title">5S Man · Quản trị</div>
        <nav className="admin-nav" aria-label="Quản trị">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/admin'}
              className="admin-link"
              onClick={event => { if (confirmNavigation && !confirmNavigation()) event.preventDefault() }}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="admin-user">
          <div className="admin-user-name">{user?.fullName || user?.email || 'Admin'}</div>
          <button type="button" className="admin-ghost" onClick={logout}>Đăng xuất</button>
        </div>
      </aside>
      <main className="admin-main">
        <div className="admin-page">
          {children}
        </div>
      </main>
    </div>
  )
}
