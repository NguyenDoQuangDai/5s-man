import React from 'react'
import { Controller } from 'react-hook-form'

function ErrorText({ message }) {
  if (!message) return null
  return <span className="admin-field-error">{message}</span>
}

const genders = [
  { value: 'nam', label: 'Nam', aliases: ['nam', 'male'] },
  { value: 'nữ', label: 'Nữ', aliases: ['nữ', 'nu', 'female'] },
  { value: 'unisex', label: 'Unisex', aliases: ['unisex'] },
]

export default function ProductGeneralSection({ isEditMode, register, control, errors, children }) {
  return (
    <section className="admin-form-section">
      <h2>Thông tin chung</h2>
      <div className="admin-form-grid">
        <label className="admin-form-field--full">
          Tên sản phẩm
          <input {...register('title')} />
          <ErrorText message={errors.title?.message} />
        </label>
        <label>
          Mã sản phẩm
          <input readOnly={isEditMode} {...register('id')} />
          <ErrorText message={errors.id?.message} />
        </label>
        {children}
        <label>
          Thương hiệu
          <input {...register('brand')} />
          <ErrorText message={errors.brand?.message} />
        </label>
        <label>
          Giới tính
          <Controller control={control} name="gender" render={({ field }) => {
            const current = field.value || ''
            const match = genders.find(option => option.aliases.includes(current.toLowerCase()))
            return (
              <select {...field}>
                <option value="">Chưa phân loại</option>
                {current && !match && <option value={current}>{current}</option>}
                {genders.map(option => (
                  <option key={option.value} value={option === match ? current : option.value}>{option.label}</option>
                ))}
              </select>
            )
          }} />
          <ErrorText message={errors.gender?.message} />
        </label>
        <label>
          Giá bán (đ)
          <input type="number" min="1" step="1" {...register('price')} />
          <ErrorText message={errors.price?.message} />
        </label>
        {isEditMode && <label>
          Số lượng đã bán
          <input type="number" min="0" step="1" readOnly {...register('soldCount')} />
          <ErrorText message={errors.soldCount?.message} />
        </label>}
      </div>
    </section>
  )
}

export function ProductDescriptionSection({ register, errors }) {
  return (
    <section className="admin-form-section">
      <h2>Mô tả sản phẩm</h2>
      <label>
        Mô tả ngắn
        <textarea rows={2} {...register('shortDescription')} />
        <ErrorText message={errors.shortDescription?.message} />
      </label>

      <label>
        Mô tả chi tiết
        <textarea rows={5} {...register('description')} />
        <ErrorText message={errors.description?.message} />
      </label>

    </section>
  )
}

export function ProductTechnicalSection({ register, errors, slug }) {
  return (
    <details className="admin-form-section">
      <summary className="cursor-pointer font-semibold">Thông tin kỹ thuật</summary>
      <div className="admin-form-grid">
        <label>Slug sản phẩm<input value={slug} readOnly /></label>
        <label>URL nguồn<input {...register('url')} /><ErrorText message={errors.url?.message} /></label>
        <label>URL nguồn chuẩn hóa<input {...register('canonicalUrl')} /><ErrorText message={errors.canonicalUrl?.message} /></label>
        <label>Tên danh mục<input {...register('categoryName')} /><ErrorText message={errors.categoryName?.message} /></label>
        <label>Slug danh mục<input {...register('categorySlug')} /><ErrorText message={errors.categorySlug?.message} /></label>
      </div>
    </details>
  )
}
