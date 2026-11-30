import { getBus } from './bus'
import type { BuswatchRemoteProps, NavigationParams, RemoteId } from './types'

function readParams(): NavigationParams {
  return Object.fromEntries(new URLSearchParams(window.location.search))
}

/**
 * Props equivalentes a las del shell para cuando un remote corre solo en su puerto. Los parámetros
 * viven en la query string de esa página y navigate() la actualiza igual que lo haría el shell.
 */
export function createStandaloneProps(moduleId: RemoteId): BuswatchRemoteProps {
  const bus = getBus()
  const props: BuswatchRemoteProps = {
    moduleId,
    basePath: '/',
    params: readParams(),
    navigate: (params, options) => {
      const query = new URLSearchParams(params).toString()
      const url = `${window.location.pathname}${query ? `?${query}` : ''}`
      if (options?.replace) window.history.replaceState(null, '', url)
      else window.history.pushState(null, '', url)
      bus.emit('shell:params', { module: moduleId, params })
    },
    bus,
    apiBaseUrl: '/api',
    trace: bus.last('trace:correlate') ?? null,
    standalone: true,
  }
  window.addEventListener('popstate', () => bus.emit('shell:params', { module: moduleId, params: readParams() }))
  // En standalone no hay shell que atienda la navegación a otros módulos: se avisa con un toast.
  bus.on('shell:navigate', (event) => {
    if (event.module === moduleId) props.navigate(event.params ?? {}, { replace: event.replace })
    else bus.emit('shell:toast', { kind: 'info', title: `Open the shell to navigate to ${event.module}`, source: moduleId })
  })
  return props
}
