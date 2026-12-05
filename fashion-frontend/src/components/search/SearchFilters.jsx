import React from 'react'
import { categoryOptions, genderOptions, priceOptions } from '../../lib/searchProducts'

export default function SearchFilters({
  price, gender, category, typeSearch, selectedTypes, availableTypes, showClear,
  onClear, onPrice, onGender, onCategory, onTypeSearch, onToggleType, onRetryTypes,
}) {
  return (
    <aside className="store-panel self-start space-y-6 p-5">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <h2 className="font-semibold">Bộ lọc</h2>
        {showClear && <button type="button" className="text-sm underline" onClick={onClear}>Xóa lọc</button>}
      </div>
      <FilterChoices label="Khoảng giá" options={priceOptions} selected={price} onSelect={onPrice} columns="grid-cols-2" />
      <FilterChoices label="Giới tính" options={genderOptions} selected={gender} onSelect={onGender} columns="grid-cols-3" />
      <FilterChoices label="Nhóm sản phẩm" options={categoryOptions} selected={category} onSelect={onCategory} columns="grid-cols-3" />

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Loại sản phẩm</legend>
        <input type="text" aria-label="Tìm loại sản phẩm" placeholder="Tìm loại (VD: Polo, Jeans...)" value={typeSearch}
          onChange={event => onTypeSearch(event.target.value)} className="w-full text-sm" />
        <div className="max-h-56 space-y-2 overflow-y-auto pr-2">
          {onRetryTypes ? (
            <p role="alert" className="text-sm">Không tải được loại sản phẩm.{' '}
              <button type="button" onClick={onRetryTypes} className="underline">Thử lại</button>
            </p>
          ) : availableTypes === null ? (
            <p role="status" className="text-sm">Đang tải loại sản phẩm…</p>
          ) : availableTypes.length ? availableTypes.map(({ code, label }) => (
            <label key={code} className="flex cursor-pointer items-center gap-2 rounded p-1 hover:bg-slate-50">
              <input type="checkbox" checked={selectedTypes.includes(code)}
                onChange={() => onToggleType(code)} className="h-4 w-4 accent-slate-900" />
              <span className="text-sm">{label}</span>
            </label>
          )) : <p className="text-sm text-slate-600">Không tìm thấy loại phù hợp.</p>}
        </div>
      </fieldset>
    </aside>
  )
}

function FilterChoices({ label, options, selected, onSelect, columns }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{label}</legend>
      <div className={`grid ${columns} gap-2`}>
        {options.map(({value, label}) => (
          <button key={value} type="button" aria-pressed={selected === value}
            onClick={() => onSelect(value)} className={`option-chip ${selected === value ? 'active' : ''}`}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
