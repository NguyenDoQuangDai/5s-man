import React, { useEffect } from 'react'

export default function Toast({ id, message, type = 'info', duration = 3000, onClose, action }) {
  useEffect(() => {
    if (duration > 0) {
      const timer = setTimeout(() => onClose(id), duration)
      return () => clearTimeout(timer)
    }
  }, [id, duration, onClose])

  const bgColor = {
    success: 'bg-green-500',
    error: 'bg-red-500',
    info: 'bg-blue-500',
    warning: 'bg-amber-500',
  }[type] || 'bg-gray-500'

  return (
    <div
      className={`${bgColor} rounded-lg px-4 py-3 text-white flex items-center justify-between gap-3`}
    >
      <span className="text-sm">{message}</span>
      {action && (
        <button
          onClick={action.onClick}
          className="text-xs font-semibold underline hover:no-underline ml-2 whitespace-nowrap"
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
