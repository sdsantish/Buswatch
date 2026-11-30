import { useEffect, useState } from 'react'
import type { NavigationParams } from '@buswatch/shared-sdk'

export interface LocationState {
  pathname: string
  params: NavigationParams
}

const LOCATION_EVENT = 'buswatch:location'

function read(): LocationState {
  return {
    pathname: window.location.pathname.replace(/\/+$/, '') || '/',
    params: Object.fromEntries(new URLSearchParams(window.location.search)),
  }
}

/** Router mínimo sobre la History API: /<ruta-del-módulo>?<parámetros de deep-link>. */
export function useLocationState(): LocationState {
  const [location, setLocation] = useState(read)
  useEffect(() => {
    const update = () => setLocation(read())
    window.addEventListener('popstate', update)
    window.addEventListener(LOCATION_EVENT, update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener(LOCATION_EVENT, update)
    }
  }, [])
  return location
}

export function navigateTo(pathname: string, params: NavigationParams = {}, replace = false) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== ''))
  const query = new URLSearchParams(clean).toString()
  const url = `${pathname}${query ? `?${query}` : ''}`
  if (url === `${window.location.pathname}${window.location.search}`) return
  if (replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  window.dispatchEvent(new Event(LOCATION_EVENT))
}
