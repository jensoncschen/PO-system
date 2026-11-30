// Same explicitly selected HTTPS API origin as the order adapter.
const origin = __ORDER_API_ORIGIN__

export async function readCatalog({ token = null, provider = 'google', signal } = {}) {
  if (typeof origin !== 'string' || !origin) throw new Error('Catalog unavailable')
  const response = await fetch(origin + '/api/catalog', { method: 'GET', headers: token ? { Authorization: `${provider === 'line' ? 'LINE' : 'Bearer'} ${token}` } : {}, credentials: 'omit', cache: 'no-store', redirect: 'error', signal })
  if (!response.ok) {
    let reason = null
    if (provider === 'line' && response.status === 403) {
      try { if ((await response.json())?.error === 'line_unbound') reason = 'line_unbound' } catch { /* deny without exposing details */ }
    }
    throw Object.assign(new Error('Catalog unavailable'), { status: response.status, reason })
  }
  const data = await response.json()
  // Authenticated product requests must receive explicit binding metadata.
  if (token && (!data || !Object.prototype.hasOwnProperty.call(data, 'boundPersonIds'))) throw new Error('Catalog binding unavailable')
  return data
}
