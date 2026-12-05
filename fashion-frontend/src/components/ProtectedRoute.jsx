import React from 'react'
import { Navigate } from 'react-router-dom'
import { isAdmin, isAuthenticated } from '../lib/auth'

export default function ProtectedRoute({ children, requireAdmin = false, redirectTo }) {
  const fallback = redirectTo || (requireAdmin ? '/admin/login' : '/login')
  if (!isAuthenticated()) {
    return <Navigate to={fallback} replace />
  }
  if (requireAdmin && !isAdmin()) {
    return <Navigate to="/" replace />
  }
  return children
}
