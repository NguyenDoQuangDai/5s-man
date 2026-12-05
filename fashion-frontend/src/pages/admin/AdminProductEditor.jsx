import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBeforeUnload, useNavigate, useParams, unstable_usePrompt as usePrompt } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest } from '../../lib/api'
import { productTypeLabel } from '../../lib/productTypeLabels'
import ProductGeneralSection, { ProductDescriptionSection, ProductTechnicalSection } from './editor/ProductGeneralSection'
import ProductImagesSection from './editor/ProductImagesSection'
import ProductVariantsSection from './editor/ProductVariantsSection'
import { useConfirm } from './editor/ConfirmModal'
import { productEditorSchema } from './editor/productEditorSchema'
import {
  createEmptyProduct,
  isProductForSale,
  productChanges,
  decodeApiErrorMessage,
  mapBackendFieldToFormPath,
  normalizeProductForSubmit,
  normalizeProductFromApi
} from './editor/editorUtils'
import { showToast } from '../../lib/toastManager'

const HIDDEN_PRODUCT_TYPES = new Set(['BRA', 'JUMPSUIT', 'SOCKS'])

export default function AdminProductEditor() {
  const [types, setTypes] = useState([])
  const [typesError, setTypesError] = useState('')
  useEffect(() => {
    apiRequest('/api/admin/products/options/types')
      .then(options => setTypes(options.filter(type => !HIDDEN_PRODUCT_TYPES.has(type))))
      .catch(error => setTypesError(error.message))
  }, [])
  const { id } = useParams()
  const navigate = useNavigate()
  const isEditMode = Boolean(id)
  const [loading, setLoading] = useState(isEditMode)
  const [loadedId, setLoadedId] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [serverError, setServerError] = useState('')
  const initialSnapshotRef = useRef(createEmptyProduct())

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting, isValid }
  } = useForm({
    resolver: zodResolver(productEditorSchema),
    defaultValues: createEmptyProduct(),
    mode: 'onChange'
  })

  useEffect(() => {
    if (!isEditMode) {
      const empty = createEmptyProduct()
      initialSnapshotRef.current = empty
      reset(empty)
      setLoading(false)
      return
    }

    let canceled = false

    const loadProduct = async () => {
      setLoading(true)
      setLoadedId(null)
      setLoadError('')
      setServerError('')
      try {
        const data = await apiRequest(`/api/admin/products/${encodeURIComponent(id)}`)
        if (canceled) return
        if (data?.id !== id) throw new Error('Không tìm thấy dữ liệu sản phẩm.')
        const normalized = normalizeProductFromApi(data)
        initialSnapshotRef.current = normalized
        reset(normalized)
        setLoadedId(id)
      } catch (error) {
        if (canceled) return
        setLoadError(error.status === 404 ? 'Không tìm thấy sản phẩm.' : error.message || 'Không tải được dữ liệu sản phẩm.')
      } finally {
        if (!canceled) {
          setLoading(false)
        }
      }
    }

    loadProduct()
    return () => {
      canceled = true
    }
  }, [id, isEditMode, reset, loadAttempt])

  const values = watch()

  const hasChanges = useMemo(() => {
    try {
      const a = JSON.stringify(normalizeProductForSubmit(values))
      const b = JSON.stringify(normalizeProductForSubmit(initialSnapshotRef.current))
      return a !== b
    } catch {
      return false
    }
  }, [values])

  try {
    usePrompt({
      when: hasChanges,
      message: 'Bạn chưa lưu thay đổi. Xác nhận rời khỏi trang này?'
    })
  } catch (e) {

  }

  useBeforeUnload(
    React.useCallback(
      (event) => {
        if (!hasChanges) return
        event.preventDefault()
        event.returnValue = ''
      },
      [hasChanges]
    )
  )

  const [confirm, confirmation] = useConfirm()

  const applyServerValidation = (payload) => {
    if (!payload || typeof payload !== 'object') return false
    if (payload.message !== 'Validation failed' || !payload.errors || typeof payload.errors !== 'object') {
      return false
    }

    let mapped = false
    Object.entries(payload.errors).forEach(([backendField, message]) => {
      const path = mapBackendFieldToFormPath(backendField)
      if (!path) return
      setError(path, {
        type: 'server',
        message: String(message || 'Giá trị không hợp lệ')
      })
      mapped = true
    })

    return mapped
  }

  const onSubmit = async (formValues) => {
    setServerError('')
    const payload = normalizeProductForSubmit(formValues)

    try {
      const saved = await apiRequest(isEditMode ? `/api/admin/products/${encodeURIComponent(id)}` : '/api/admin/products', {
        method: isEditMode ? 'PATCH' : 'POST',
        body: JSON.stringify(isEditMode ? productChanges(initialSnapshotRef.current, payload) : { ...payload, slug: payload.id })
      })
      initialSnapshotRef.current = normalizeProductFromApi(saved)
      reset(initialSnapshotRef.current)
      if (!isEditMode) navigate(`/admin/products/${encodeURIComponent(saved.id)}/edit`, { replace: true })
      showToast('Lưu sản phẩm thành công', 'success')
    } catch (error) {
      const parsedError = decodeApiErrorMessage(error.message)
      const hasMappedFieldError = applyServerValidation(parsedError)

      if (!hasMappedFieldError) {
        const errorMessage = parsedError?.message || error.message || 'Lưu sản phẩm thất bại'
        setServerError(errorMessage)
        showToast(errorMessage, 'error')
      } else {
        // Có lỗi validation field - hiển thị toast cảnh báo
        showToast('Vui lòng kiểm tra lại các trường dữ liệu', 'warning')
      }
    }
  }

  const onReset = () => {
    setServerError('')
    reset(initialSnapshotRef.current)
  }

  return (
    <AdminLayout>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">Sản phẩm</div>
          <h1>{isEditMode ? 'Chỉnh sửa sản phẩm' : 'Thêm sản phẩm'}</h1>
        </div>
        <div className="admin-actions">
          <Link to="/admin/products">Quay lại</Link>
        </div>
      </div>

      {loading ? <div className="admin-loading">Đang tải dữ liệu</div> : null}

      {!loading && loadError && <div className="admin-error" role="alert">
        {loadError}{' '}
        <button type="button" className="admin-ghost" onClick={() => setLoadAttempt(attempt => attempt + 1)}>Thử lại</button>
      </div>}
      {!loading && (!isEditMode || loadedId === id) ? (
        <form className="admin-form admin-form-stacked" onSubmit={handleSubmit(onSubmit)} noValidate>
          <ProductGeneralSection isEditMode={isEditMode} register={register} control={control} errors={errors}>
            <label>Loại sản phẩm
              <select {...register('type')}>
                <option value="">Chọn loại sản phẩm</option>
                {values.type && !types.includes(values.type) && (
                  <option value={values.type} hidden={HIDDEN_PRODUCT_TYPES.has(values.type)}>
                    {productTypeLabel(values.type)}
                  </option>
                )}
                {types.map(type => <option key={type} value={type}>{productTypeLabel(type)}</option>)}
              </select>
              {errors.type && <span className="admin-field-error">{errors.type.message}</span>}
            </label>
            {typesError && <p role="alert">{typesError}</p>}
            {isEditMode && (
              <label>
                <input
                  type="checkbox"
                  role="switch"
                  checked={isProductForSale(values)}
                  onChange={({ target }) => {
                    const visible = target.checked
                    if (visible) setValue('catalogEligible', true, { shouldDirty: true })
                    setValue('published', visible, { shouldDirty: true })
                    setValue('purchasable', visible, { shouldDirty: true })
                  }}
                />
                Đăng bán
              </label>
            )}
          </ProductGeneralSection>
          <ProductDescriptionSection register={register} errors={errors} />
          <ProductImagesSection register={register} control={control} errors={errors} />
          <ProductVariantsSection savedColors={isEditMode ? initialSnapshotRef.current.colors : []} control={control} register={register} errors={errors} confirm={confirm} />

          <ProductTechnicalSection register={register} errors={errors} slug={isEditMode ? values.slug : values.id?.trim()} />

          {serverError ? <div className="admin-error">{serverError}</div> : null}

          <div className="admin-toolbar">
            <button type="submit" disabled={!hasChanges || !isValid || isSubmitting}>
              {isSubmitting ? 'Đang lưu...' : 'Lưu'}
            </button>
            <button type="button" className="admin-ghost" onClick={onReset} disabled={!hasChanges || isSubmitting}>
              Bỏ thay đổi
            </button>
            <button type="button" className="admin-ghost" onClick={() => navigate('/admin/products')}>
              Hủy
            </button>
          </div>
        </form>
      ) : null}
      {confirmation}
    </AdminLayout>
  )
}
