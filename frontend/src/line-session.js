// The fixed URL is the official LIFF SDK CDN. Load it only on /line.
export function loadLineSdk() {
  if (globalThis.liff) return Promise.resolve(globalThis.liff)
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://static.line-scdn.net/liff/edge/versions/2.31.1/sdk.js'
    script.charset = 'utf-8'
    script.onload = () => globalThis.liff ? resolve(globalThis.liff) : reject(new Error('unavailable'))
    script.onerror = () => { script.remove(); reject(new Error('unavailable')) }
    document.head.appendChild(script)
  })
}

// No profile or decoded token is used as an identity. The raw token is
// passed to the server for verification and is never persisted here.
export async function initializeLine(liffId, apiOrigin, loadSdk = loadLineSdk) {
  if (!liffId || typeof apiOrigin !== 'string' || !apiOrigin.startsWith('https://')) return { status: 'unconfigured' }
  const sdk = await loadSdk()
  await sdk.init({ liffId })
  const inClient = sdk.isInClient()
  if (!sdk.isLoggedIn()) return { status: inClient ? 'reopen_line' : 'login_required', sdk, inClient }
  const token = sdk.getIDToken()
  if (typeof token !== 'string' || !token || token.length > 8192 || /\s/.test(token)) return { status: 'expired', sdk, inClient }
  return { status: 'ready', token, sdk, inClient }
}
