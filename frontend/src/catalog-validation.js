// Optional product fields may be absent, but values used by the UI must be text.
export function validCatalog(data) {
  const rowsValid = (rows, fields) => Array.isArray(rows) && rows.every(row => row && typeof row === 'object' && fields.every(field => typeof row[field] === 'string' && row[field].length > 0))
  if (!data || !rowsValid(data.salespeople, ['id', 'name'])) return false
  const bindingsValid = !Object.prototype.hasOwnProperty.call(data, 'boundPersonIds') || (
    Array.isArray(data.boundPersonIds) &&
    data.boundPersonIds.every(id => typeof id === 'string' && /^[0-9]{3}$/.test(id) &&
      data.salespeople.filter(person => person.id === id).length === 1) &&
    new Set(data.boundPersonIds).size === data.boundPersonIds.length
  )
  return bindingsValid && rowsValid(data.products, ['id', 'name']) &&
    data.products.every(product => ['brand', 'category', 'barcode'].every(field => product[field] == null || typeof product[field] === 'string')) &&
    rowsValid(data.customers, ['id', 'name', 'personId'])
}
