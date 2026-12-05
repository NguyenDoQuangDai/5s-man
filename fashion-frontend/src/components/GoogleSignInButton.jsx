import React, { useEffect, useRef, useState } from 'react'

const GOOGLE_SCRIPT_ID = 'google-identity-services-script'

export default function GoogleSignInButton({ onCredential, disabled = false }) {
  const buttonRef = useRef(null)
  const [ready, setReady] = useState(Boolean(window.google?.accounts?.id))
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

  useEffect(() => {
    if (!clientId) return undefined

    const renderButton = () => {
      if (!window.google?.accounts?.id || !buttonRef.current) return
      buttonRef.current.innerHTML = ''
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => onCredential(response.credential),
      })
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: 'outline',
        size: 'large',
        width: buttonRef.current.offsetWidth || 360,
        text: 'continue_with',
      })
      setReady(true)
    }

    const existingScript = document.getElementById(GOOGLE_SCRIPT_ID)
    if (existingScript) {
      renderButton()
      existingScript.addEventListener('load', renderButton)
      return () => existingScript.removeEventListener('load', renderButton)
    }

    const script = document.createElement('script')
    script.id = GOOGLE_SCRIPT_ID
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = renderButton
    document.head.appendChild(script)
    return () => script.removeEventListener('load', renderButton)
  }, [clientId, onCredential])

  if (!clientId) {
    return (
      <button
        className="flex w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm"
        type="button"
      >
        <span className="text-base font-semibold text-blue-600">G</span>
        Tiếp tục với Google
      </button>
    )
  }

  return (
    <div className={disabled || !ready ? 'pointer-events-none opacity-60' : ''} ref={buttonRef} />
  )
}