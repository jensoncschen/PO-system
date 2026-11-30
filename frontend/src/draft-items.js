import { validClientReference } from './client-reference.js'

export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const validItems = value => isRecord(value) && Object.values(value).every(item =>
  isRecord(item) &&
  ['quantity', 'giftQuantity'].every(field => !(field in item) || typeof item[field] === 'string' || (typeof item[field] === 'number' && Number.isFinite(item[field]))) &&
  (!('selected' in item) || typeof item.selected === 'boolean'),
)
export const validDraft = value => isRecord(value) &&
  ['billDate', 'personId', 'custId'].every(field => !(field in value) || typeof value[field] === 'string') &&
  (!('items' in value) || validItems(value.items))

// Vue tracks Map keys including "__proto__"; JSON remains compatible with old drafts.
export function safeItems(value) {
  return new Map(Object.entries(isRecord(value) ? value : {}))
}

export function serializeDraft(draft) { return { ...draft, items: Object.fromEntries(draft.items) } }

// A stored pending request must be replayed unchanged, or not touched at all.
export function validPending(value) {
  if (!isRecord(value) || typeof value.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.requestId)) return false
  if (typeof value.billDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.billDate)) return false
  const date = new Date(`${value.billDate}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.billDate || value.billDate.startsWith('0000-')) return false
  if (typeof value.personId !== 'string' || !value.personId.trim() || typeof value.custId !== 'string' || !value.custId.trim()) return false
  if ('clientReference' in value && !validClientReference(value.clientReference, value.personId, value.billDate)) return false
  if (!Array.isArray(value.items) || !value.items.length) return false
  return value.items.every(item => isRecord(item) && typeof item.productId === 'string' && !!item.productId.trim() &&
    [item.quantity, item.giftQuantity].every(amount => Number.isSafeInteger(amount) && amount >= 0)) &&
    value.items.some(item => item.quantity > 0 || item.giftQuantity > 0)
}
