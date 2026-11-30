// Configuration is public build-time data, not a credential or an access grant.
export function masterSheetLink(value) {
  if (typeof value !== 'string' || !value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' || url.port || url.username || url.password) return null
    const match = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]+)\/edit\/?$/)
    if (!match) return null
    // Keep only a numeric sheet tab reference; drop all other query/fragment data.
    const tab = url.hash.match(/^#gid=(\d+)$/)?.[1]
    return `https://docs.google.com/spreadsheets/d/${match[1]}/edit${tab ? `#gid=${tab}` : ''}`
  } catch { return null }
}
