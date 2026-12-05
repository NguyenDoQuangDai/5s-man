import React from 'react'
import { Link } from 'react-router-dom'
import Layout from '../../components/Layout'

export default function RegisterSuccess() {
  return (
    <Layout>
      <section className="mx-auto max-w-2xl rounded-xl border border-emerald-200 bg-white p-8">
        <div className="text-sm uppercase tracking-[0.24em] text-emerald-600">Đăng ký thành công</div>
        <h1 className="mt-3 text-3xl font-semibold text-slate-900">Vui lòng kiểm tra email để kích hoạt tài khoản</h1>
        <p className="mt-3 text-sm text-slate-600">
          Chúng tôi đã gửi email xác thực. Sau khi kích hoạt, bạn có thể đăng nhập và bắt đầu mua sắm.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link className="store-button" to="/login">
            Đăng nhập
          </Link>
          <Link className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700" to="/">
            Về trang chủ
          </Link>
        </div>
      </section>
    </Layout>
  )
}
