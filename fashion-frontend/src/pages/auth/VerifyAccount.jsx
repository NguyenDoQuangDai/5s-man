import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Layout from '../../components/Layout'
import { apiRequest } from '../../lib/api'

const REDIRECT_SECONDS = 5

export default function VerifyAccount() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [status, setStatus] = useState('pending')
  const [message, setMessage] = useState('Đang xác thực tài khoản...')
  const [seconds, setSeconds] = useState(REDIRECT_SECONDS)

  useEffect(() => {
    const token = params.get('token')
    if (!token) {
      setStatus('error')
      setMessage('Không tìm thấy token xác thực.')
      return
    }

    const verify = async () => {
      try {
        const data = await apiRequest(`/api/auth/verify?token=${encodeURIComponent(token)}`)
        setStatus('success')
        setMessage(data?.message || 'Tài khoản của bạn đã được tạo thành công.')
      } catch (error) {
        setStatus('error')
        setMessage(error?.message || 'Xác thực tài khoản thất bại.')
      }
    }

    verify()
  }, [params])

  useEffect(() => {
    if (status === 'pending') return
    if (seconds <= 0) {
      navigate('/login')
      return
    }
    const timer = setTimeout(() => setSeconds((prev) => prev - 1), 1000)
    return () => clearTimeout(timer)
  }, [status, seconds, navigate])

  return (
    <Layout>
      <section className="mx-auto max-w-2xl rounded-xl border border-emerald-200 bg-white p-8">
        <div className="text-sm uppercase tracking-[0.24em] text-emerald-600">Xác thực tài khoản</div>
        <h1 className="mt-3 text-3xl font-semibold text-slate-900">
          {status === 'error' ? 'Xác thực không thành công' : 'Tài khoản của bạn đã được tạo thành công'}
        </h1>
        <p className="mt-3 text-sm text-slate-600">{message}</p>
        {status === 'error' ? (
          <p className="mt-3 text-sm text-slate-600">
            Vui lòng kiểm tra lại liên kết trong email hoặc đăng ký lại nếu liên kết đã hết hạn.
          </p>
        ) : null}
        {status !== 'pending' ? (
          <p className="mt-4 text-sm text-slate-600">Chuyển tiếp về trang đăng nhập trong vòng {seconds} giây.</p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <Link className="store-button" to="/login">
            Đăng nhập ngay
          </Link>
          <Link className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700" to="/register">
            Đăng ký lại
          </Link>
          <Link className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700" to="/">
            Về trang chủ
          </Link>
        </div>
      </section>
    </Layout>
  )
}
