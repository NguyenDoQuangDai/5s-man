import React from 'react'
import { useFieldArray } from 'react-hook-form'
import { createEmptyColor } from './editorUtils'
import ColorCard from './ColorCard'

export default function ProductVariantsSection({ savedColors, control, register, errors, confirm }) {
  const {
    fields,
    append,
    remove
  } = useFieldArray({
    control,
    name: 'colors'
  })

  const handleRemoveColor = async (index) => {
    if (fields.length <= 1) {
      if (confirm) await confirm('Sản phẩm phải có ít nhất một màu.')
      return
    }

    const ok = confirm ? await confirm('Bạn chắc chắn muốn xóa màu này?') : window.confirm('Bạn chắc chắn muốn xóa màu này?')
    if (ok) remove(index)
  }

  return (
    <section className="admin-form-section">
      <div className="admin-row-between">
        <h2>Màu sắc và kích cỡ</h2>
        <button
          type="button"
          className="admin-ghost"
          onClick={() => {
            const newIndex = fields.length
            append(createEmptyColor())
            setTimeout(() => {
              const sel = `input[name="colors.${newIndex}.colorId"]`
              const el = document.querySelector(sel)
              if (el) el.focus()
            }, 50)
          }}
        >
          + Thêm màu
        </button>
      </div>

      <div className="admin-inline-stack">
        {fields.map((field, index) => (
          <ColorCard
            key={field.id}
            saved={savedColors[index]}
            confirm={confirm}
            index={index}
            control={control}
            register={register}
            errors={errors?.colors?.[index]}
            onRemove={() => handleRemoveColor(index)}
          />
        ))}
      </div>

      {errors?.colors?.message ? <span className="admin-field-error">{errors.colors.message}</span> : null}
    </section>
  )
}
