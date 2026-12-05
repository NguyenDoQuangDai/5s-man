import React, { useState, useEffect } from 'react'
import Toast from './Toast'
import { toastManager } from '../lib/toastManager'

export default function ToastContainer() {
  const [toasts, setToasts] = useState([])

  useEffect(() => {
    const handleShowToast = (event) => {
      const { id, message, type, duration, action } = event.detail
      setToasts((prev) => {
        const updated = [...prev, { id, message, type, duration, action }]
        // Keep max 3 toasts, remove oldest if exceed
        if (updated.length > 3) {
          return updated.slice(-3)
        }
        return updated
      })
    }

    const handleCloseToast = (event) => {
      const { id } = event.detail
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }

    window.addEventListener('showToast', handleShowToast)
    window.addEventListener('closeToast', handleCloseToast)

    return () => {
      window.removeEventListener('showToast', handleShowToast)
      window.removeEventListener('closeToast', handleCloseToast)
    }
  }, [])

  const handleCloseToast = (id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }

  return (
    <div className="fixed bottom-4 right-4 flex flex-col gap-2 z-50 pointer-events-none">
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <Toast
            id={toast.id}
            message={toast.message}
            type={toast.type}
            duration={toast.duration}
            onClose={handleCloseToast}
            action={toast.action}
          />
        </div>
      ))}
    </div>
  )
}
