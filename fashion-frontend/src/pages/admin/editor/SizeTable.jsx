import React from 'react'

function SizeRow({ saved, prefix, register, error, onRemove, disableRemove }) {
  return (
    <div className="admin-size-row">
      <label>
        Mã kích cỡ
        <input readOnly={saved} {...register(`${prefix}.sizeId`)} />
        {error?.sizeId?.message ? <span className="admin-field-error">{error.sizeId.message}</span> : null}
      </label>
      <label>
        Tên kích cỡ
        <input {...register(`${prefix}.size`)} />
        {error?.size?.message ? <span className="admin-field-error">{error.size.message}</span> : null}
      </label>
      <label>
        Tồn kho
        <input type="number" min="0" step="1" placeholder="Nhập số lượng" {...register(`${prefix}.inventory`, { setValueAs: v => v === '' || v == null ? null : Number(v) })} />
        {error?.inventory?.message ? <span className="admin-field-error">{error.inventory.message}</span> : null}
      </label>
      <label>SKU<input {...register(`${prefix}.sku`)} /></label>
      <div className="admin-size-row-action">{!saved && (
        <button type="button" className="admin-danger" onClick={onRemove} disabled={disableRemove}>Xóa kích cỡ</button>
      )}</div>
    </div>
  )
}

export default function SizeTable({ savedCount, fields, register, errors, basePath, onAdd, onRemove, sizeCount }) {
  return (
    <div className="admin-inline-stack">
      {fields.map((field, index) => (
        <SizeRow
          key={field.id}
          saved={index < savedCount}
          prefix={`${basePath}.${index}`}
          register={register}
          error={errors?.[index]}
          onRemove={() => onRemove(index)}
          disableRemove={sizeCount <= 1}
        />
      ))}
      <button type="button" className="admin-ghost" onClick={onAdd}>+ Thêm kích cỡ</button>
    </div>
  )
}
