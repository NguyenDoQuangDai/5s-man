import React from 'react'
import { Controller } from 'react-hook-form'
import ImageListInput from './ImageListInput'

export default function ProductImagesSection({ register, control, errors }) {
  return (
    <section className="admin-form-section">
      <h2>Hình ảnh sản phẩm</h2>
      <label>
        URL ảnh đại diện
        <input {...register('coverImage')} placeholder="https://..." />
        {errors.coverImage?.message ? <span className="admin-field-error">{errors.coverImage.message}</span> : null}
      </label>

      <label>
        URL ảnh bổ sung
        <Controller
          control={control}
          name="generalImages"
          render={({ field }) => <ImageListInput value={field.value} onChange={field.onChange} />}
        />
        {errors.generalImages?.message ? <span className="admin-field-error">{errors.generalImages.message}</span> : null}
      </label>
    </section>
  )
}
