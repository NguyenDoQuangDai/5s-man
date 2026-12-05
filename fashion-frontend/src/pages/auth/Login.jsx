import React, { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../../components/Layout'
import { apiRequest } from '../../lib/api'
import { getClientId, setAuth } from '../../lib/auth'
import GoogleSignInButton from '../../components/GoogleSignInButton'

export default function Login() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const signInWithGoogle = useCallback(async (credential) => {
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
      setError(err.message || 'Đăng nhập Google thất bại, vui lòng thử lại')
    } finally {
      setLoading(false)
    }
  }, [navigate])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          clientId: getClientId(),
        }),
      })
      setAuth(data)
      navigate('/profile')
    } catch (err) {
      if (err.message === 'Account not verified') {
        setError("Tài khoản email chưa được xác nhận hoặc đã bị khoá")
      } else {
      setError(err.message || 'Đăng nhập thất bại, vui lòng kiểm tra lại')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Layout>
      <section className="mx-auto w-full max-w-lg">
        <div className="store-panel p-6">
          <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Tài khoản</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Đăng nhập</h1>
          <p className="mt-2 text-sm text-slate-600">Chào mừng bạn quay lại, hãy đăng nhập để tiếp tục.</p>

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
            {error ? <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</div> : null}
            <button
              className="store-button w-full"
              type="submit"
              disabled={loading}
            >
              {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-[0.16em] text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            <span>Hoặc</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <GoogleSignInButton onCredential={signInWithGoogle} disabled={loading} />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <Link className="hover:text-slate-900" to="/forgot-password">Quên mật khẩu?</Link>
            <Link className="hover:text-slate-900" to="/register">Chưa có tài khoản? Đăng ký</Link>
          </div>
        </div>
      </section>
    </Layout>
  )
}
