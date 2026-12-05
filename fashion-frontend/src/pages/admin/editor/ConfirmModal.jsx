import React, { useEffect, useRef, useState } from 'react'

export function useConfirm() {
  const [confirmation, setConfirmation] = useState(null)
  const confirm = message => new Promise(resolve => setConfirmation({ message, resolve }))

  const finish = accepted => {
    confirmation.resolve(accepted)
    setConfirmation(null)
  }

  return [confirm, confirmation && <ConfirmModal message={confirmation.message} onFinish={finish} />]
}

function ConfirmModal({ message, onFinish }) {
  const dialog = useRef(null)
  useEffect(() => { dialog.current.showModal() }, [])

  return (
    <dialog ref={dialog} className="confirm-modal" aria-label="Xác nhận"
      onCancel={event => { event.preventDefault(); onFinish(false) }}>
      <p className="confirm-modal-message">{message}</p>
      <div className="confirm-modal-actions">
        <button type="button" autoFocus className="admin-ghost" onClick={() => onFinish(false)}>Hủy</button>
        <button type="button" className="admin-danger" onClick={() => onFinish(true)}>Đồng ý</button>
      </div>
    </dialog>
  )
}
