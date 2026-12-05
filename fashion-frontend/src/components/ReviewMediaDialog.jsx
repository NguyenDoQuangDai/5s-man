import React, { useEffect, useRef } from 'react'

export default function ReviewMediaDialog({ url, onClose }) {
  const dialog = useRef(null)
  useEffect(() => { dialog.current.showModal() }, [])

  return (
    <dialog ref={dialog} aria-label="Ảnh đánh giá sản phẩm"
      className="m-auto max-h-[92dvh] max-w-[94vw] rounded-xl bg-white p-2 backdrop:bg-slate-950/70"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <button type="button" autoFocus className="store-button-secondary absolute right-3 top-3"
        aria-label="Đóng ảnh phóng to" onClick={onClose}>×</button>
      <img src={url} alt="Ảnh đánh giá sản phẩm phóng to" className="max-h-[85dvh] object-contain" />
    </dialog>
  )
}
