import { createRoot } from 'react-dom/client'
import App from './App'
import FloatingLogApp from './FloatingLogApp'

const viewParam = new URLSearchParams(window.location.search).get('view')
const hashView = window.location.hash.replace(/^#/, '')
const isFloatingLogView = viewParam === 'floating-log' || hashView === 'floating-log'
const rootElement = document.getElementById('root')

document.documentElement.classList.toggle('floating-log-window', isFloatingLogView)
document.body.classList.toggle('floating-log-window', isFloatingLogView)

console.log('[Renderer] boot', {
  href: window.location.href,
  viewParam,
  hashView,
  hasRoot: Boolean(rootElement),
  hasElectron: Boolean(window.electron)
})

if (!rootElement) {
  throw new Error('Renderer root element #root is missing')
}

const root = createRoot(rootElement)
root.render(isFloatingLogView ? <FloatingLogApp /> : <App />)
