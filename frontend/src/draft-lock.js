import { onBeforeUnmount, onMounted, ref } from 'vue'

// One owner per storage key and origin. No lease, takeover, or unlocked fallback.
export function useDraftLock(key, load, invalidate) {
  const owned = ref(false)
  const message = ref('正在取得本機草稿使用權。')
  let generation = 0
  let release = null
  let requesting = false

  function relinquish() {
    generation++
    requesting = false
    owned.value = false
    invalidate()
    if (release) { release(); release = null }
  }
  async function acquire() {
    if (owned.value || requesting) return
    if (!navigator.locks?.request) { message.value = '瀏覽器不支援本機草稿跨分頁保護，無法編輯或送單。'; return }
    requesting = true
    const attempt = ++generation
    try {
      await navigator.locks.request(key, { ifAvailable: true }, async lock => {
        if (attempt !== generation) return
        requesting = false
        if (!lock) { message.value = '其他分頁正在使用本機草稿，請關閉該分頁後重試。'; return }
        load()
        owned.value = true
        message.value = ''
        await new Promise(resolve => { release = resolve })
      })
    } catch {
      if (attempt === generation) { owned.value = false; message.value = '無法取得本機草稿使用權，無法編輯或送單。' }
    } finally { if (attempt === generation) requesting = false }
  }
  function pagehide() { relinquish(); message.value = '頁面已暫停，請重新取得本機草稿使用權。' }
  function pageshow(event) { if (event.persisted) acquire() }
  onMounted(() => { window.addEventListener('pagehide', pagehide); window.addEventListener('pageshow', pageshow); acquire() })
  onBeforeUnmount(() => { window.removeEventListener('pagehide', pagehide); window.removeEventListener('pageshow', pageshow); relinquish() })
  return { owned, message, acquire }
}
