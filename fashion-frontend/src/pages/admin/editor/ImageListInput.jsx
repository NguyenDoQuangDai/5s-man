import React from 'react'

function normalizeImages(values) {
  if (!Array.isArray(values)) return []
  return values.map((item) => String(item || ''))
}

export default function ImageListInput({ value, onChange, label, showControls = true }) {
  const images = normalizeImages(value)

  const updateAt = (index, nextValue) => {
    const next = [...images]
    next[index] = nextValue
    onChange(next)
  }

  const removeAt = (index) => {
    const next = images.filter((_, i) => i !== index)
    onChange(next)
  }

  const addImage = () => {
    onChange([...images, ''])
  }

  return (
    <div className="admin-inline-stack">
      {label ? <div className="admin-inline-label">{label}</div> : null}
      {images.map((image, index) => (
        <div key={index} className="admin-inline-row">
          <input
            value={image}
            onChange={(event) => updateAt(index, event.target.value)}
            placeholder="https://..."
          />
          {showControls ? (
            <button type="button" className="admin-ghost" onClick={() => removeAt(index)}>
              Xóa
            </button>
          ) : null}
        </div>
      ))}
      {showControls ? (
        <button type="button" className="admin-ghost" onClick={addImage}>
          + Thêm ảnh
        </button>
      ) : null}
    </div>
  )
}
