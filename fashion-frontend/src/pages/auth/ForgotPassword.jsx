import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Layout from '../../components/Layout'
import { apiRequest } from '../../lib/api'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [countdown, setCountdown] = useState(0)

  // 3. Effect xử lý giảm số giây sau mỗi 1 giây
  useEffect(() => {
    if (countdown <= 0) return

    const timer = setInterval(() => {
      setCountdown((prev) => prev - 1)
    }, 1000)

    // Clear interval khi component unmount hoặc khi countdown thay đổi
    return () => clearInterval(timer)
  }, [countdown])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    setLoading(true)
    try {
      await apiRequest('/api/auth/forgot', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setMessage('Link đặt lại mật khẩu đã được gửi tới email của bạn.')
      setCountdown(60)
    } catch (err) {
      setError(err.message || 'Không gửi được yêu cầu. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Layout>
      <section className="mx-auto w-full max-w-lg">
        <div className="store-panel p-6">
          <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Hỗ trợ</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Quên mật khẩu/Đổi mật khẩu</h1>
          <p className="mt-2 text-sm text-slate-600">Nhập email để nhận link đặt lại mật khẩu.</p>

          <form className="mt-6 space-y-4" onSubmit={submit}>
            <label className="block text-sm text-slate-600">
              Email
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            {message ? <div className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-600">{message}</div> : null}
            {error ? <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</div> : null}

            {countdown > 0 ? (
              <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600 border border-rose-100">
                Vui lòng chờ {countdown} giây để tiếp tục đặt lại mật khẩu
              </div>
            ) : null}

            <button
              className="store-button w-full"
              type="submit"
              disabled={loading || countdown > 0}
            >
              {loading ? 'Đang gửi...' : 'Gửi email đặt lại'}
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
