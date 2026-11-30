// This reference is descriptive only: the device clock is untrusted and
// multiple orders can share a millisecond. requestId remains the identity.
export function createClientReference(personId, billDate, now = new Date()) {
  if (!/^[0-9]{3}$/.test(personId) || !validBillDate(billDate) || !Number.isFinite(now.getTime())) throw new Error('invalid reference inputs')
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
  }).formatToParts(now).map(part => [part.type, part.value]))
  const reference = personId.slice(-2) + billDate.replaceAll('-', '') + parts.hour + parts.minute + parts.second + parts.fractionalSecond
  if (!validClientReference(reference, personId, billDate)) throw new Error('invalid reference')
  return reference
}

function validBillDate(value) {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000-')) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
}

export function validClientReference(reference, personId, billDate) {
  return typeof reference === 'string' && /^[0-9]{19}$/.test(reference) && /^[0-9]{3}$/.test(personId) && validBillDate(billDate) &&
    reference.startsWith(personId.slice(-2) + billDate.replaceAll('-', '')) &&
    Number(reference.slice(10, 12)) < 24 && Number(reference.slice(12, 14)) < 60 && Number(reference.slice(14, 16)) < 60
}
