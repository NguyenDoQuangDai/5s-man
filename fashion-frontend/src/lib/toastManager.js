let toastId = 0

export const toastManager = {
  showToast(message, type = 'info', duration = 3000, action = null) {
    const id = ++toastId
    const event = new CustomEvent('showToast', {
      detail: { id, message, type, duration, action },
    })
    window.dispatchEvent(event)
    return id
  },

  closeToast(id) {
    const event = new CustomEvent('closeToast', {
      detail: { id },
    })
    window.dispatchEvent(event)
  },
}

// Convenience exports
export function showToast(message, type = 'info', duration = 3000, action = null) {
  return toastManager.showToast(message, type, duration, action)
}
