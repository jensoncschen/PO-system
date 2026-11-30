// Selected when no explicitly configured HTTPS order origin is available.
export const available = false
export async function sendOrder() { throw new Error('Order operations unavailable') }
export async function lookupOrder() { throw new Error('Order operations unavailable') }
