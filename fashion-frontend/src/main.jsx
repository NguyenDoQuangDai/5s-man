import React from 'react'
if (import.meta.env.VITE_CATALOG_PREVIEW) {
  const banner = document.createElement('div')
  banner.textContent = 'Bản xem thử catalog · Đơn hàng được lưu trong dữ liệu thử nghiệm.'
  banner.style.cssText = 'padding:10px;text-align:center;background:#fff3cd;color:#513c06'
  document.body.prepend(banner)
}
import PaymentResult from './pages/PaymentResult'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Search from './pages/Search'
import { SearchSessionProvider } from './hooks/SearchSession'
import Cart from './pages/Cart'
import ProductDetail from './pages/ProductDetail'
import Home from './pages/Home'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import ForgotPassword from './pages/auth/ForgotPassword'
import ResetPassword from './pages/auth/ResetPassword'
import RegisterSuccess from './pages/auth/RegisterSuccess'
import VerifyAccount from './pages/auth/VerifyAccount'
import OrderSuccess from './pages/OrderSuccess'
import Orders from './pages/Orders'
import OrderDetail from './pages/OrderDetail'
import Profile from './pages/Profile'
import AdminLogin from './pages/admin/AdminLogin'
import AdminDashboard from './pages/admin/AdminDashboard'
import AdminProducts from './pages/admin/AdminProducts'
import AdminProductEditor from './pages/admin/AdminProductEditor'
import AdminOrderEditor from './pages/admin/AdminOrderEditor'
import AdminUserEditor from './pages/admin/AdminUserEditor'
import AdminOrders from './pages/admin/AdminOrders'
import AdminUsers from './pages/admin/AdminUsers'
import AdminReviews from './pages/admin/AdminReviews'
import ProtectedRoute from './components/ProtectedRoute'
import ToastContainer from './components/ToastContainer'
import ChatbotHost from './components/chat/ChatbotHost'
import './styles.css'
// Tailwind entry (requires Tailwind setup). Importing this file is safe even when Tailwind is not yet configured.
import './ui/tailwind.css'
import './admin.css'

function App(){
  return (
    <BrowserRouter>
      <SearchSessionProvider>
      <ToastContainer />
      <Routes>
        <Route path="/" element={<Home/>} />
        <Route path="/product/:slug" element={<ProductDetail/>} />
        <Route path="/search" element={<Search/>} />
        <Route path="/cart" element={<Cart/>} />
        <Route path="/login" element={<Login/>} />
        <Route path="/register" element={<Register/>} />
        <Route path="/register-success" element={<RegisterSuccess/>} />
        <Route path="/verify" element={<VerifyAccount/>} />
        <Route path="/forgot-password" element={<ForgotPassword/>} />
        <Route path="/reset" element={<ResetPassword/>} />
        <Route path="/payment-result" element={<PaymentResult/>} />
        <Route path="/order-success" element={<OrderSuccess/>} />
        <Route
          path="/orders"
          element={
            <ProtectedRoute>
              <Orders />
            </ProtectedRoute>
          }
        />
        <Route
          path="/orders/:id"
          element={
            <ProtectedRoute>
              <OrderDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <Profile />
            </ProtectedRoute>
          }
        />
        <Route path="/admin/login" element={<AdminLogin/>} />
        <Route
          path="/admin"
          element={
            <ProtectedRoute requireAdmin>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/products"
          element={
            <ProtectedRoute requireAdmin>
              <AdminProducts />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/products/new"
          element={
            <ProtectedRoute requireAdmin>
              <AdminProductEditor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/products/:id/edit"
          element={
            <ProtectedRoute requireAdmin>
              <AdminProductEditor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/orders"
          element={
            <ProtectedRoute requireAdmin>
              <AdminOrders />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/orders/:id/edit"
          element={
            <ProtectedRoute requireAdmin>
              <AdminOrderEditor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute requireAdmin>
              <AdminUsers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/reviews"
          element={
            <ProtectedRoute requireAdmin>
              <AdminReviews />
            </ProtectedRoute>
          }
        />
        <Route 
          path="/admin/users/:id/edit" 
          element={
            <ProtectedRoute requireAdmin>
              <AdminUserEditor />
            </ProtectedRoute>
          }
        />
      </Routes>
      <ChatbotHost />
      </SearchSessionProvider>
    </BrowserRouter>
  )
}

createRoot(document.getElementById('root')).render(<App />)
