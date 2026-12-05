import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Layout from '../../components/Layout'
import { apiRequest } from '../../lib/api'
import { clearAuth } from '../../lib/auth'

export default function ResetPassword() {
  const [params] = useSearchParams()
  const [token, setToken] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const queryToken = params.get('token')
    if (queryToken) {
      setToken(queryToken)
    }
  }, [params])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    setLoading(true)
    try {
      await apiRequest('/api/auth/reset', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      })
      setMessage('Đặt lại mật khẩu thành công. Bạn có thể đăng nhập lại ngay.')
      setNewPassword('')
      setConfirmPassword('')
      clearAuth()
    } catch (err) {
      setError(err.message || 'Không đặt lại được mật khẩu.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Layout>
      <section className="mx-auto w-full max-w-lg">
        <div className="store-panel p-6">
          <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Hỗ trợ</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Đặt lại mật khẩu</h1>
          <p className="mt-2 text-sm text-slate-600">Nhập mật khẩu mới để hoàn tất việc đặt lại.</p>

          <form className="mt-6 space-y-4" onSubmit={submit}>
            <label className="block text-sm text-slate-600">
              Token
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                value={token}
                disabled
                required
              />
            </label>
            <label className="block text-sm text-slate-600">
              Mật khẩu mới
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
              />
            </label>

            <label className="block text-sm text-slate-600">
              Xác nhận mật khẩu mới
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </label>
            {message ? <div className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-600">{message}</div> : null}
            {error ? <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</div> : null}
            <button
              className="store-button w-full"
              type="submit"
              disabled={loading}
            >
              {loading ? 'Đang cập nhật...' : 'Cập nhật mật khẩu và đăng xuất'}
            </button>
          </form>

          <div className="mt-4 text-sm text-slate-600">
            <Link className="font-medium text-slate-900" to="/login">Quay lại đăng nhập</Link>
          </div>
        </div>
      </section>
    </Layout>
  )
}
