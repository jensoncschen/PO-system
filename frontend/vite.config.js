import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { masterSheetLink } from './src/sheet-link.js'
import { fileURLToPath } from 'node:url'

function apiOrigin(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && url.origin === value ? url.origin : null
  } catch { return null }
}

function clientId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(value) ? value : null
}

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const fixture = mode === 'fixture'
  // This mode is only served by the loopback Vite development server.
  const w2Local = mode === 'w2-local-readonly'
  const isolatedClear = mode === 'isolated-clear-local'
  if (w2Local && command !== 'serve') throw new Error('W2 local mode cannot be built for deployment')
  if (isolatedClear && (command !== 'serve' || isPreview)) throw new Error('Isolated clear mode cannot be built for deployment or served as preview')
  // Production and the older admin-readonly build share the same guarded
  // admin entry. Both still require an explicit client ID and HTTPS origin.
  const readonly = mode === 'admin-readonly' || mode === 'production' || w2Local || isolatedClear
  const orderOrigin = isolatedClear ? 'http://localhost:5173' : w2Local ? null : apiOrigin(env.PO_ORDER_API_ORIGIN)
  if (env.PO_SALES_PREVIEW_AUTH && !['true', 'false'].includes(env.PO_SALES_PREVIEW_AUTH)) {
    throw new Error('PO_SALES_PREVIEW_AUTH must be true or false')
  }
  if (!fixture && !w2Local && !isolatedClear && env.PO_SALES_PREVIEW_AUTH === 'false') {
    throw new Error('Sales sign-in cannot be disabled in a deployable build')
  }
  return {
    plugins: [vue(), ...(isolatedClear ? [{
      name: 'isolated-clear-loopback-only',
      configResolved(config) {
        const proxy = config.server.proxy?.['/api']
        if (config.server.host !== '127.0.0.1' || config.server.port !== 5173 || !config.server.strictPort ||
            !proxy || typeof proxy !== 'object' || proxy.target !== 'http://127.0.0.1:8000' || proxy.changeOrigin !== true) {
          throw new Error('Isolated clear mode requires the fixed loopback server and API proxy')
        }
      },
    }] : [])],
    resolve: { alias: {
      '@app-entry': fileURLToPath(new URL(fixture ? './src/App.vue' : './src/AdminReadonly.vue', import.meta.url)),
      '@order-adapter': fileURLToPath(new URL(orderOrigin ? './src/order-http.js' : './src/order-unavailable.js', import.meta.url)),
      '@catalog-adapter': fileURLToPath(new URL(orderOrigin ? './src/catalog-http.js' : './src/catalog-unavailable.js', import.meta.url)),
    } },
    // Explicit define entries below are the only custom client configuration.
    envPrefix: [],
    define: {
      __MASTER_SHEET_URL__: JSON.stringify(fixture ? masterSheetLink(env.VITE_MASTER_SHEET_URL) : null),
      __GOOGLE_CLIENT_ID__: JSON.stringify(readonly ? clientId(env.PO_GOOGLE_CLIENT_ID) : null),
      __ADMIN_API_ORIGIN__: JSON.stringify(w2Local || isolatedClear ? 'http://localhost:5173' : readonly ? apiOrigin(env.PO_ADMIN_API_ORIGIN) : null),
      __ORDER_API_ORIGIN__: JSON.stringify(orderOrigin),
      __LINE_LIFF_ID__: JSON.stringify(typeof env.PO_LINE_LIFF_ID === 'string' && /^[0-9]+-[A-Za-z0-9]+$/.test(env.PO_LINE_LIFF_ID) ? env.PO_LINE_LIFF_ID : null),
      __SALES_PREVIEW_AUTH__: JSON.stringify(!fixture && !w2Local && !isolatedClear),
      __W2_LOCAL__: JSON.stringify(w2Local),
      __ISOLATED_CLEAR_LOCAL__: JSON.stringify(isolatedClear),
    },
    server: fixture ? { proxy: { '/api': 'http://127.0.0.1:8000' } } : w2Local || isolatedClear ? {
      host: '127.0.0.1', port: 5173, strictPort: true,
      proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } },
    } : {},
  }
})
