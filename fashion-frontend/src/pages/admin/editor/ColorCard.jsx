import React from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'
import { createEmptySize } from './editorUtils'
import ImageListInput from './ImageListInput'
import SizeTable from './SizeTable'

export default function ColorCard({
  saved,
  index,
  control,
  register,
  errors,
  onRemove,
  confirm
}) {
  const colorBase = `colors.${index}`
  const colorName = useWatch({ control, name: `${colorBase}.colorName` })
  const {
    fields: sizeFields,
    append: appendSize,
    remove: removeSize
  } = useFieldArray({
    control,
    name: `${colorBase}.sizes`
  })

  return (
    <div className="admin-color-card">
      <div className="admin-color-card-head">
        <h3>{colorName?.trim() || 'Màu mới'}</h3>
        {!saved && <button type="button" className="admin-danger" onClick={onRemove}>Xóa màu</button>}
      </div>

      <div className="admin-form-grid">
        <label>
          Mã màu
          <input readOnly={Boolean(saved)} {...register(`${colorBase}.colorId`)} />
          {errors?.colorId?.message ? <span className="admin-field-error">{errors.colorId.message}</span> : null}
        </label>
        <label>
          Tên màu
          <input {...register(`${colorBase}.colorName`)} />
          {errors?.colorName?.message ? <span className="admin-field-error">{errors.colorName.message}</span> : null}
        </label>
        <label>
          URL ảnh đại diện theo màu
          <input {...register(`${colorBase}.coverImage`)} placeholder="https://..." />
          {errors?.coverImage?.message ? <span className="admin-field-error">{errors.coverImage.message}</span> : null}
        </label>
      </div>

      <label>
        URL ảnh bổ sung theo màu
        <Controller
          control={control}
          name={`${colorBase}.images`}
          render={({ field }) => <ImageListInput value={field.value}   onChange={field.onChange} />}
        />
      </label>

      <div className="admin-inline-stack">
        <h4>Kích cỡ</h4>
        <SizeTable
          fields={sizeFields}
          savedCount={saved?.sizes.length || 0}
          register={register}
          errors={errors?.sizes}
          basePath={`${colorBase}.sizes`}
          onAdd={() => {
            const newIndex = sizeFields.length
            appendSize(createEmptySize())
            setTimeout(() => {
              const sel = `input[name="${colorBase}.sizes.${newIndex}.sizeId"]`
              const el = document.querySelector(sel)
              if (el) el.focus()
            }, 50)
          }}
          onRemove={async (idx) => {
            if (sizeFields.length <= 1) {
              if (confirm) await confirm('Mỗi màu phải có ít nhất một kích cỡ.')
              return
            }
            const ok = confirm
              ? await confirm('Bạn chắc chắn muốn xóa kích cỡ này?')
              : window.confirm('Bạn chắc chắn muốn xóa kích cỡ này?')
            if (ok) removeSize(idx)
          }}
          sizeCount={sizeFields.length}
          confirm={confirm}
        />
        {errors?.sizes?.message ? <span className="admin-field-error">{errors.sizes.message}</span> : null}
      </div>
    </div>
  )
}
