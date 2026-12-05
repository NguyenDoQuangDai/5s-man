import React, { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../../components/Layout'
import { apiRequest } from '../../lib/api'
import { getClientId, setAuth } from '../../lib/auth'
import GoogleSignInButton from '../../components/GoogleSignInButton'

export default function Register() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const signUpWithGoogle = useCallback(async (credential) => {
    setError('')
    setLoading(true)
    try {
      const data = await apiRequest('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ credential, guestCartId: getClientId() }),
      })
      setAuth(data)
      navigate('/profile')
    } catch (err) {
      setError(err.message || 'Đăng ký Google thất bại, vui lòng thử lại')
    } finally {
      setLoading(false)
    }
  }, [navigate])

  const submit = async (event) => {
    event.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại không khớp!')
      return //không chạy tiếp xuống API
    }

    setLoading(true)
    try {
      await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          fullName: fullName || undefined,
          phone: phone || undefined,
          clientId: getClientId(),
        }),
      })
      navigate('/register-success')
    } catch (err) {
      if (err.message === 'Email already exists') {
        setError("Tài khoản email đã tồn tại")
      } else {
      setError('Đăng ký thất bại! Vui lòng thử lại sau' + err.message)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Layout>
      <section className="mx-auto w-full max-w-xl">
        <div className="store-panel p-6">
          <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Tài khoản</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Đăng ký</h1>
          <p className="mt-2 text-sm text-slate-600">Tạo tài khoản mới và xác thực email để bắt đầu mua sắm.</p>

          <form className="mt-6 space-y-4" onSubmit={submit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm text-slate-600">
                Họ tên (không bắt buộc)
                <input
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                />
              </label>
              <label className="block text-sm text-slate-600">
                Số điện thoại (không bắt buộc)
                <input
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </label>
            </div>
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
            <label className="block text-sm text-slate-600">
              Mật khẩu
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>

            <label className="block text-sm text-slate-600">
              Nhập lại mật khẩu
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </label>

            {error ? <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</div> : null}
            <button
              className="store-button w-full"
              type="submit"
              disabled={loading}
            >
              {loading ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-[0.16em] text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            <span>Hoặc</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <GoogleSignInButton onCredential={signUpWithGoogle} disabled={loading} />

          <div className="mt-4 text-sm text-slate-600">
            Đã có tài khoản? <Link className="font-medium text-slate-900" to="/login">Đăng nhập</Link>
          </div>
        </div>
      </section>
    </Layout>
  )
}
