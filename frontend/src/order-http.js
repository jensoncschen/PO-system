// Selected at build time only with an explicit HTTPS origin. No token or
// Sheets credential belongs in this browser adapter.
const origin = __ORDER_API_ORIGIN__
export const available = typeof origin === 'string' && origin.length > 0

async function request(path, options, firstIntent = false) {
  if (!available) throw new Error('Order operations unavailable')
  const response = await fetch(origin + path, { ...options, credentials: 'omit', cache: 'no-store', redirect: 'error' })
  if (!response.ok) {
    // Only explicit pre-write rejections on the initial POST are known not to
    // have started an order. Other errors remain unknown.
    if (options.method === 'POST' && firstIntent && [400, 503].includes(response.status)) {
      const body = await response.json()
      if (response.status === 400 && body?.error === 'bill_date_expired') return { status: 'not_started', reason: 'bill_date_expired' }
      if (response.status === 400 && body?.error === 'input_invalid') return { status: 'not_started' }
      if (response.status === 503 && body?.error === 'orders_paused') return { status: 'not_started', reason: 'orders_paused' }
      if (response.status === 503 && body?.error === 'progress_initialization_required') {
        throw Object.assign(new Error('Order response unavailable'), { status: response.status, reason: body.error })
      }
    }
    throw Object.assign(new Error('Order response unavailable'), { status: response.status })
  }
  const body = await response.json()
  if (!body || !['completed', 'already_exists', 'not_started', 'unknown'].includes(body.status)) throw new Error('Invalid order response')
  return body
}

export function sendOrder(payload, { firstIntent = false, token = null, provider = 'google' } = {}) {
  return request('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `${provider === 'line' ? 'LINE' : 'Bearer'} ${token}` } : {}) }, body: JSON.stringify(payload) }, firstIntent === true)
}

export function lookupOrder(requestId, { token = null, provider = 'google' } = {}) {
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)) throw new Error('Invalid request ID')
  return request('/api/orders/' + requestId, { method: 'GET', headers: token ? { Authorization: `${provider === 'line' ? 'LINE' : 'Bearer'} ${token}` } : {} })
}
