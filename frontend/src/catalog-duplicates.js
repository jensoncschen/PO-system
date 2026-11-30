// Compare displayed fields without merging distinct product IDs.
export function hasDuplicateDisplay(products) {
  const groups = new Map()
  for (const product of products) {
    const key = JSON.stringify([product.name, product.barcode ?? ''])
    const ids = groups.get(key) ?? new Set()
    ids.add(product.id)
    if (ids.size > 1) return true
    groups.set(key, ids)
  }
  return false
}
