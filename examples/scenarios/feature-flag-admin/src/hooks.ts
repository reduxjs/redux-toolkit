import { useEffect, useState, useSyncExternalStore } from 'react'

function subscribeToHash(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

export function useHashPath() {
  return useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash.slice(1) || '/flags',
  )
}

export function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}
