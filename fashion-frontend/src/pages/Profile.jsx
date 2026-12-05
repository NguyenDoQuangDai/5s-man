import React, { useEffect, useMemo, useState } from 'react'
import Layout from '../components/Layout'
import { apiGet, apiRequest } from '../lib/api'
import { getUser } from '../lib/auth'
import { storefrontProductTypeLabel } from '../lib/productTypeLabels'

export default function Profile() {
  const user = getUser()
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [gender, setGender] = useState('')
  const [preferredProductTypes, setPreferredProductTypes] = useState([])
  const [preferredTypesChanged, setPreferredTypesChanged] = useState(false)
  const [typeOptions, setTypeOptions] = useState(null)
  const [typeOptionsError, setTypeOptionsError] = useState(false)
  const [priceMin, setPriceMin] = useState('')
  const [priceMax, setPriceMax] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  function toggleType(code) {
    setPreferredTypesChanged(true)
    setPreferredProductTypes(previous => previous.includes(code)
      ? previous.filter(type => type !== code)
      : [...previous, code])
  }

  useEffect(() => {
    const controller = new AbortController()
    apiGet('/api/search/options', { signal: controller.signal })
      .then(options => {
        if (!Array.isArray(options)) throw new Error('Invalid product types')
        if (!controller.signal.aborted) {
          setTypeOptions(options.map(({ code }) => ({ code, label: storefrontProductTypeLabel(code) }))
            .sort((a, b) => a.label.localeCompare(b.label, 'vi')))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setTypeOptionsError(true)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const loadProfile = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest('/api/users/me')
        setFullName(data.fullName || '')
        setPhone(data.phone || '')
        setGender(data.gender || '')
        setPreferredProductTypes(data.preferredProductTypes || [])
        setPriceMin(data.priceMin ?? '')
        setPriceMax(data.priceMax ?? '')
      } catch (err) {
        setError(err.message || 'Không tải được thông tin tài khoản')
      } finally {
        setLoading(false)
      }
    }
    loadProfile()
  }, [])

  const summary = useMemo(() => {
    return {
      fullName: fullName || user?.fullName || '',
      email: user?.email || '-',
    }
  }, [fullName, user])

  const submit = async (event) => {
    event.preventDefault()
    if ((priceMin !== '' && Number(priceMin) < 0) || (priceMax !== '' && Number(priceMax) < 0)
      || (priceMin !== '' && priceMax !== '' && Number(priceMin) > Number(priceMax))) {
      setError('Khoảng giá không hợp lệ. Giá tối thiểu phải nhỏ hơn hoặc bằng giá tối đa.')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const saved = await apiRequest('/api/users/me', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: fullName || null,
          phone: phone || null,
          gender: gender || null,
          ...(preferredTypesChanged ? { preferredProductTypes } : {}),
          priceMin: priceMin === '' ? null : Number(priceMin),
          priceMax: priceMax === '' ? null : Number(priceMax),
        }),
      })
      setPreferredProductTypes(saved.preferredProductTypes || [])
      setPreferredTypesChanged(false)
      setMessage('Cập nhật thông tin thành công.')
    } catch (err) {
      setError(err.message || 'Không cập nhật được thông tin.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Layout>
      <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="store-panel p-6">
          <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Tài khoản</div>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Cài đặt cá nhân</h1>
          <p className="mt-2 text-sm text-slate-600">Cập nhật thông tin cá nhân của bạn.</p>

          <form className="mt-6 space-y-4" onSubmit={submit}>
            <label className="block text-sm text-slate-600">
              Họ tên
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                disabled={loading}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Số điện thoại
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={loading}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Giới tính
              <select
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                value={gender}
                onChange={(event) => setGender(event.target.value)}
                disabled={loading}
              >
                <option value="">Chọn giới tính</option>
                <option value="nam">Nam</option>
                <option value="nu">Nữ</option>
              </select>
            </label>

            <fieldset className="space-y-3" disabled={loading || saving}>
              <legend className="text-sm font-medium text-slate-700">Loại sản phẩm yêu thích</legend>
              {typeOptionsError ? <p role="alert" className="text-sm text-slate-600">Không tải được loại sản phẩm.</p>
                : typeOptions === null ? <p role="status" className="text-sm text-slate-500">Đang tải loại sản phẩm…</p>
                  : <div className="grid gap-2 sm:grid-cols-2">
                    {typeOptions.map(({ code, label }) => (
                      <label key={code} className="flex items-center gap-2 text-sm text-slate-600">
                        <input type="checkbox" checked={preferredProductTypes.includes(code)}
                          onChange={() => toggleType(code)} />
                        {label}
                      </label>
                    ))}
                  </div>}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm text-slate-600">Ngân sách từ (đ)
                <input type="number" min="0" step="1" value={priceMin}
                  onChange={event => setPriceMin(event.target.value)} disabled={loading}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3" />
              </label>
              <label className="block text-sm text-slate-600">Ngân sách đến (đ)
                <input type="number" min="0" step="1" value={priceMax}
                  onChange={event => setPriceMax(event.target.value)} disabled={loading}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3" />
              </label>
            </div>
            {message ? <div className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-600">{message}</div> : null}
            {error ? <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</div> : null}
            <button className="store-button w-full" disabled={loading || saving}>
              {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </form>
        </div>

        <aside className="space-y-4">
          <div className="store-panel p-6">
            <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Tổng quan</div>
            <h2 className="mt-2 text-xl text-slate-900">{summary.fullName}</h2>
            <h2 className="mt-2 text-xl text-slate-900">{summary.email}</h2>
            <a className="store-button mt-4" href="/orders">
              Đơn hàng của tôi
            </a>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6">
            <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Bảo mật</div>
            <p className="mt-2 text-sm text-slate-600">
              Đổi mật khẩu bằng cách yêu cầu link đặt lại qua email.
            </p>
            <a className="store-button mt-4" href="/forgot-password">
              Đổi mật khẩu
            </a>
          </div>
        </aside>
      </section>
    </Layout>
  )
}
