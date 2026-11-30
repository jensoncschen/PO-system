<script setup>
import ProductPicker from './ProductPicker.vue'
import { validCatalog } from './catalog-validation.js'
import { hasDuplicateDisplay } from './catalog-duplicates.js'
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { safeItems } from './draft-items.js'
import { createClientReference } from './client-reference.js'
const masterSheetUrl = __MASTER_SHEET_URL__

// The device clock supplies a suggestion only; the server decides date admission.
const suggestedDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date())
const emptyDraft = () => ({ personId: '', custId: '', billDate: suggestedDate(), items: safeItems() })
const draft = ref(emptyDraft())
const pending = ref(null)
const step = ref(1)
const tab = ref('sales')
const catalog = ref({ products: [], salespeople: [], customers: [] })
const catalogLoaded = ref(false)
const catalogError = ref(false)
const catalogLoading = ref(false)
let catalogRequest = 0
const busy = ref(false)
const unresolvedRisk = ref(false)
let operationSequence = 0
const notice = ref('')
const error = ref('')
const adminToken = ref('fixture-all')
const adminRows = ref([])
const adminCount = ref(0)
const adminLoaded = ref(false)
const duplicateBillNos = ref(null)
let adminReadOperation = 0
const preview = ref(null)
const clearResult = ref(null)
const clearConfirming = ref(false)
let clearOperation = 0
// The fixture confirmation reference is a one-time capability. Keep it only
// in this tab's session storage; never persist the test identity credential.
const clearReferenceKey = 'po-v1-fixture-clear-reference-v1'
const clearReference = ref(null)
try {
  const saved = sessionStorage.getItem(clearReferenceKey)
  if (saved !== null) {
    const data = JSON.parse(saved)
    clearReference.value = typeof data?.token === 'string' && /^[0-9a-f]{32}$/.test(data.token) ? { token: data.token } : { damaged: true }
  }
} catch { clearReference.value = { damaged: true } }
const warningGroups = ref(null)
const warningError = ref('')
let warningRequest = 0

function resetAdminList() { adminReadOperation++; adminRows.value = []; adminCount.value = 0; adminLoaded.value = false; duplicateBillNos.value = null }
watch(adminToken, () => {
  clearOperation++; preview.value = null; clearResult.value = null
  resetAdminList(); notice.value = ''
  error.value = clearConfirming.value ? '測試清除結果未確認，請重新查詢並人工查核。' : ''
}, { flush: 'sync' })
watch([tab, adminToken], ([currentTab]) => {
  warningRequest++
  warningGroups.value = null
  warningError.value = ''
  if (currentTab === 'admin') loadWarnings()
}, { flush: 'sync' })

const customers = computed(() => catalog.value.customers.filter(c => c.personId === draft.value.personId))
const catalogWarning = computed(() => catalogLoaded.value && hasDuplicateDisplay(catalog.value.products))
const selected = computed(() => catalog.value.products.filter(p => draft.value.items.get(p.id) && draft.value.items.get(p.id).selected !== false))
const missingItems = computed(() => {
  if (!catalogLoaded.value) return []
  const ids = new Set(catalog.value.products.map(p => p.id))
  return [...draft.value.items].filter(([id, item]) => item && item.selected !== false && !ids.has(id))
})
const positive = computed(() => selected.value.filter(p => amount(draft.value.items.get(p.id).quantity) || amount(draft.value.items.get(p.id).giftQuantity)))
const locked = computed(() => busy.value)
function amount(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}
function toggle(id, checked) {
  if (!draft.value.items.has(id)) draft.value.items.set(id, { quantity: '', giftQuantity: '' })
  draft.value.items.get(id).selected = checked
}
function normalize(item, field) { item[field] = amount(item[field]) || '' }
function changePerson() { draft.value.custId = '' }
async function bounded(promise, ms) {
  let timer
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms) })]) }
  finally { clearTimeout(timer) }
}
function resultMessage(body, fallback) { return typeof body?.message === 'string' ? body.message : fallback }
async function request(path, options = {}) {
  const response = await fetch(path, options)
  let body = null
  try { body = await response.json() } catch { /* Responses may have no JSON body. */ }
  if (!response.ok) { const err = new Error(resultMessage(body, `請求失敗（${response.status}）`)); err.status = response.status; err.code = body?.error; throw err }
  return body
}
async function loadCatalog() {
  const sequence = ++catalogRequest
  catalogLoading.value = true
  catalogError.value = false
  try {
    const data = await request('/api/catalog')
    if (!validCatalog(data)) throw new Error('Invalid catalog')
    if (sequence === catalogRequest) { catalog.value = data; catalogLoaded.value = true }
  } catch {
    if (sequence === catalogRequest) catalogError.value = true
  } finally {
    if (sequence === catalogRequest) catalogLoading.value = false
  }
}
function createPayload() {
  return { requestId: crypto.randomUUID(), clientReference: createClientReference(draft.value.personId, draft.value.billDate), billDate: draft.value.billDate, personId: draft.value.personId, custId: draft.value.custId, items: positive.value.map(p => ({ productId: p.id, quantity: amount(draft.value.items.get(p.id).quantity), giftQuantity: amount(draft.value.items.get(p.id).giftQuantity) })) }
}
function dateMillis(value) {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000-')) return NaN
  const time = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN
}
async function sendOrder() {
  if (busy.value) return
  error.value = ''; notice.value = ''
  if (!catalogLoaded.value || catalogLoading.value || catalogError.value || missingItems.value.length) { error.value = '商品資料未準備完成，草稿已保留，請確認後再送出。'; return }
  if (!draft.value.personId || !draft.value.custId || !draft.value.billDate || !positive.value.length) { error.value = '請選擇業務、客戶、日期及至少一項商品。'; return }
  if (!globalThis.crypto?.randomUUID) { error.value = '無法建立送單識別碼，尚未送出。'; return }
  busy.value = true
  const operation = ++operationSequence
  try {
    let window
    try { window = await request('/api/bill-date-window') } catch { if (operation === operationSequence) error.value = '無法確認後端日期範圍，尚未送出，草稿已保留。'; return }
    if (operation !== operationSequence) return
    const earliest = dateMillis(window?.earliestDate)
    const latest = dateMillis(window?.latestDate)
    const selectedDate = dateMillis(draft.value.billDate)
    if (!Number.isFinite(earliest) || !Number.isFinite(latest) || latest - earliest !== 7 * 86400000) { error.value = '後端日期範圍異常，尚未送出，草稿已保留。'; return }
    if (!Number.isFinite(selectedDate) || selectedDate < earliest || selectedDate > latest) { error.value = `訂單日期須介於 ${window.earliestDate} 至 ${window.latestDate}，請修改日期。`; return }
    let payload
    try { payload = createPayload() } catch { error.value = '無法建立送單資料，尚未送出。'; return }
    pending.value = payload
    const result = await bounded(request('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), 10000)
    if (operation !== operationSequence) return
    if (result?.status === 'not_started') error.value = '訂單尚未送出，草稿已保留，請確認後再送出。'
    else if (validCompleted(result)) complete(result.billNo)
    else if (result?.status === 'already_exists') { unresolvedRisk.value = true; error.value = '此請求識別碼已存在，無法確認是否為目前訂單；原單可能已成立，重新送出可能產生重複訂單。草稿已保留，請確認後再送出。' }
    else { unresolvedRisk.value = true; error.value = '無法確認訂單是否成立，原訂單可能已成立；草稿已保留，重新送出可能造成重複訂單，請確認後再送出。' }
  } catch (e) {
    if (operation !== operationSequence) return
    if (e.status === 409 && e.code === 'request_id_conflict') {
      unresolvedRisk.value = true
      error.value = '此請求識別碼與其他訂單衝突，無法確認目前訂單；原單可能已成立，重新送出可能產生重複訂單。草稿已保留，請確認後再送出。'
    } else if ((e.status === 400 && e.code === 'input_invalid') || (e.status === 409 && e.code === 'sequence_exhausted') || (e.status === 503 && e.code === 'orders_paused')) {
      error.value = e.code === 'orders_paused' ? '暫停送單，訂單未受理，草稿已保留。' : '訂單未受理，草稿已保留，請確認資料後再送出。'
    } else { unresolvedRisk.value = true; error.value = '無法確認訂單是否成立，原訂單可能已成立；草稿已保留，重新送出可能造成重複訂單，請確認後再送出。' }
  } finally {
    if (operation === operationSequence) { pending.value = null; busy.value = false }
  }
}
function validCompleted(result) {
  const billNo = result?.billNo
  const expectedPrefix = pending.value?.personId?.slice(-2) + pending.value?.billDate?.replaceAll('-', '')
  return /^[0-9]{3}$/.test(pending.value?.personId || '') && result?.status === 'completed' && typeof billNo === 'string' && /^[0-9]{13}$/.test(billNo) && billNo.startsWith(expectedPrefix) && billNo.slice(-3) !== '000'
}
function complete(billNo) {
  draft.value = emptyDraft()
  step.value = 1
  notice.value = `測試訂單已完成，單號 ${billNo}。`
}
function adminHeaders() { return { Authorization: `Bearer ${adminToken.value}` } }
async function loadWarnings() {
  const sequence = ++warningRequest
  warningGroups.value = null; warningError.value = ''
  try {
    const data = await request('/api/admin/catalog-warnings', { headers: adminHeaders() })
    if (!Array.isArray(data?.groups) || !data.groups.every(group => group && typeof group.name === 'string' && typeof group.barcode === 'string' && typeof group.barcodeMissing === 'boolean' && Array.isArray(group.productIds) && group.productIds.length >= 2 && group.productIds.every(id => typeof id === 'string'))) throw new Error('Invalid response')
    if (sequence === warningRequest) warningGroups.value = data.groups
  } catch {
    if (sequence === warningRequest) warningError.value = '無法查詢商品重複警示，請確認查詢權限並重試。'
  }
}
async function readOrders() {
  error.value = ''; notice.value = ''
  resetAdminList()
  const operation = adminReadOperation
  try {
    const data = await request('/api/admin/orders', { headers: adminHeaders() })
    if (operation !== adminReadOperation) return
    adminRows.value = data.rows; adminCount.value = data.orderCount; adminLoaded.value = true
    const duplicates = data?.duplicateBillNos
    duplicateBillNos.value = Array.isArray(duplicates) && duplicates.every(number => typeof number === 'string' && /^[0-9]{13}$/.test(number)) && new Set(duplicates).size === duplicates.length ? duplicates : null
  }
  catch (e) { if (operation === adminReadOperation) { resetAdminList(); error.value = e.message } }
}
async function exportOrders() {
  error.value = ''
  try {
    const response = await fetch('/api/admin/export', { headers: adminHeaders() })
    if (!response.ok) throw new Error(`匯出失敗（${response.status}）`)
    const url = URL.createObjectURL(await response.blob()); const a = document.createElement('a'); a.href = url; a.download = 'fixture-orders.xlsx'; a.click(); URL.revokeObjectURL(url)
  } catch (e) { error.value = e.message }
}
async function previewClear() {
  if (clearConfirming.value || clearReference.value) return
  const operation = ++clearOperation
  preview.value = null; clearResult.value = null
  error.value = ''; notice.value = ''
  try {
    const data = await request('/api/admin/clear/preview', { method: 'POST', headers: adminHeaders() })
    if (operation !== clearOperation) return
    if (!data || typeof data.token !== 'string' || !/^[0-9a-f]{32}$/.test(data.token) || !validClearOrders(data.orders) || !Number.isSafeInteger(data.orderCount) || data.orderCount < 0 || data.orderCount !== data.orders.length) throw new Error('預覽內容無法確認，請重新預覽並人工查核')
    preview.value = data
  } catch (e) { if (operation === clearOperation) error.value = e.message }
}
function validClearOrders(orders) {
  return Array.isArray(orders) && orders.every(order => order && typeof order.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(order.requestId) && typeof order.billNo === 'string' && /^[0-9]{13}$/.test(order.billNo)) && new Set(orders.map(order => order.requestId)).size === orders.length
}
function matchesClearOrders(expected, actual) {
  if (!validClearOrders(actual) || expected.length !== actual.length) return false
  const billNos = new Map(expected.map(order => [order.requestId, order.billNo]))
  return actual.every(order => billNos.get(order.requestId) === order.billNo)
}
async function confirmClear() {
  if (!preview.value || clearConfirming.value || clearReference.value) return
  const { token, orderCount, orders } = preview.value
  try { sessionStorage.setItem(clearReferenceKey, JSON.stringify({ token })) }
  catch { preview.value = null; error.value = '無法保存測試清除參照，未送出清除。'; return }
  clearReference.value = { token }
  preview.value = null
  const operation = ++clearOperation
  clearConfirming.value = true
  error.value = ''; notice.value = ''; resetAdminList()
  try {
    const data = await bounded(request('/api/admin/clear/confirm', { method: 'POST', headers: { ...adminHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }), 5000)
    if (operation !== clearOperation) return
    if (!Number.isSafeInteger(data?.clearedOrders) || data.clearedOrders !== orderCount || !matchesClearOrders(orders, data.clearedOrderDetails)) throw new Error('回應的清除集合無法確認')
    try { sessionStorage.removeItem(clearReferenceKey); clearReference.value = null } catch { /* Keep the reference for manual review. */ }
    notice.value = `已清除 ${data.clearedOrders} 張測試訂單。如有查詢權限，請重新查詢清單。`
    clearResult.value = data.clearedOrderDetails
  } catch (e) {
    if (operation !== clearOperation) return
    if (e.status === 409 && e.code === 'stale_clear_preview') {
      try { sessionStorage.removeItem(clearReferenceKey); clearReference.value = null } catch { /* Keep the reference for manual review. */ }
      error.value = '測試訂單已變更或無法安全區分，本次未清除；請重新預覽並人工查核。'
    } else error.value = `測試清除結果未確認：${e.message}。請重新查詢並人工查核。`
  } finally { clearConfirming.value = false }
}
function acknowledgeClearReview() {
  if (clearConfirming.value || !['fixture-all', 'fixture-clear'].includes(adminToken.value)) return
  try { sessionStorage.removeItem(clearReferenceKey); clearReference.value = null }
  catch { error.value = '無法更新本機待查紀錄，請保留資料並人工查核。' }
}
function pageHide() {
  operationSequence++
  busy.value = false
  pending.value = null
  draft.value = emptyDraft()
  unresolvedRisk.value = false
  error.value = ''
  notice.value = ''
  step.value = 1
}
onMounted(() => { window.addEventListener('pagehide', pageHide); loadCatalog() })
onBeforeUnmount(() => { window.removeEventListener('pagehide', pageHide); operationSequence++ })
</script>

<template>
  <div class="shell">
    <header class="topbar"><div><p class="eyebrow">PO SYSTEM · LOCAL FIXTURE</p><h1>訂單工作台</h1></div><span class="badge">僅供本機測試</span></header>
    <main>
      <div class="disclaimer">使用合成測試資料與本機 API。此版本不連接正式資料，也不能用於實際送單。</div>
      <nav class="tabs" aria-label="功能"><button :class="{ active: tab === 'sales' }" @click="tab = 'sales'">業務下單</button><button :class="{ active: tab === 'admin' }" @click="tab = 'admin'">管理測試</button></nav>
      <div v-if="notice" class="notice" role="status">{{ notice }}</div><div v-if="error" class="error" role="alert">{{ error }}</div>
      <template v-if="tab === 'sales'">
        <p v-if="unresolvedRisk" class="notice" role="status">先前送單結果無法確認，原單可能已成立；再次送出可能產生重複訂單。</p>
        <nav class="steps" aria-label="下單步驟"><button v-for="n in 3" :key="n" :class="{ current: step === n }" :aria-current="step === n ? 'step' : undefined" @click="step = n"><span>{{ n }}</span>{{ ['選擇商品', '輸入數量', '確認訂單'][n - 1] }}</button></nav>
        <p v-if="catalogLoading" role="status">正在載入商品資料，請稍候。</p>
        <p v-if="catalogWarning" class="error" role="alert">商品名稱與顯示的國際條碼相同（包含未填條碼），請聯絡後台人員處理。</p>
        <section v-if="catalogError" class="error" role="alert"><p>無法載入本機測試商品資料，草稿仍會保留。請確認 fixture API 已啟動。</p><button class="secondary catalog-retry" :disabled="catalogLoading" @click="loadCatalog">重新載入商品資料</button></section>
        <section v-if="missingItems.length" class="pending" aria-labelledby="missing-heading"><strong id="missing-heading">草稿中有主檔找不到的商品</strong><p>這些商品及原數量仍保存在草稿中，不能忽略後送單。請重新載入主檔，或確認後取消選取該商品。</p><ul><li v-for="[id, item] in missingItems" :key="id"><span>{{ id }}（訂購 {{ amount(item.quantity) }}，搭贈 {{ amount(item.giftQuantity) }}）</span> <button class="text-button" :disabled="locked" @click="toggle(id, false)">取消選取 {{ id }}</button></li></ul><button class="secondary" :disabled="catalogLoading" @click="loadCatalog">重新載入商品資料</button></section>
        <section v-show="step === 1" class="panel">
          <div class="section-head"><div><p class="eyebrow">STEP 01</p><h2>選擇商品</h2><p>先選擇訂單資訊，再批次勾選商品。</p></div><span class="count">已選 {{ selected.length }} 項</span></div>
          <div class="order-fields"><label>業務<select v-model="draft.personId" :disabled="locked" @change="changePerson"><option value="">請選擇業務</option><option v-for="s in catalog.salespeople" :key="s.id" :value="s.id">{{ s.name }} · {{ s.id }}</option></select></label><label>客戶<select v-model="draft.custId" :disabled="locked || !draft.personId"><option value="">請選擇客戶</option><option v-for="c in customers" :key="c.id" :value="c.id">{{ c.name }} · {{ c.id }}</option></select></label><label>訂單日期<input v-model="draft.billDate" type="date" :disabled="locked"><small>預填日期來自本機裝置；受理範圍由後端台北時間判定。</small></label></div>
          <ProductPicker :products="catalog.products" :items="draft.items" :loaded="catalogLoaded" :disabled="locked" @toggle="toggle" />
          <div class="actions end"><button class="primary" @click="step = 2">下一步：輸入數量 →</button></div>
        </section>
        <section v-show="step === 2" class="panel"><div class="section-head"><div><p class="eyebrow">STEP 02</p><h2>輸入數量</h2><p>可只輸入搭贈；空白或負值視為零。</p></div><span class="count">{{ selected.length }} 項商品</span></div><div class="quantity-head"><span>商品</span><span>訂購</span><span>搭贈</span></div><div v-for="p in selected" :key="p.id" class="quantity-row"><div><strong>{{ p.name }}</strong><small>{{ p.barcode || '無國際條碼' }}</small><small class="product-id">商品編號：{{ p.id }}</small></div><label><span class="sr-only">{{ p.name }} {{ p.id }} 訂購數量</span><input v-model="draft.items.get(p.id).quantity" type="number" min="0" step="1" inputmode="numeric" placeholder="0" :disabled="locked" @blur="normalize(draft.items.get(p.id), 'quantity')"></label><label><span class="sr-only">{{ p.name }} {{ p.id }} 搭贈數量</span><input v-model="draft.items.get(p.id).giftQuantity" type="number" min="0" step="1" inputmode="numeric" placeholder="0" :disabled="locked" @blur="normalize(draft.items.get(p.id), 'giftQuantity')"></label></div><p v-if="!selected.length" class="empty">尚未選取商品，請返回上一步。</p><div class="actions spread"><button class="secondary" @click="step = 1">← 返回選商品</button><button class="primary" @click="step = 3">下一步：確認訂單 →</button></div></section>
        <section v-show="step === 3" class="panel"><div class="section-head"><div><p class="eyebrow">STEP 03</p><h2>確認訂單</h2><p>請確認資訊及數量後送出測試訂單。</p></div></div><div class="summary"><div><small>業務</small>{{ catalog.salespeople.find(s => s.id === draft.personId)?.name || '未選擇' }}</div><div><small>客戶</small>{{ customers.find(c => c.id === draft.custId)?.name || '未選擇' }}</div><div><small>日期</small>{{ draft.billDate || '未選擇' }}</div></div><div v-for="p in positive" :key="p.id" class="summary-row"><span><strong>{{ p.name }}</strong><small>{{ p.barcode || '無國際條碼' }}</small><small class="product-id">商品編號：{{ p.id }}</small></span><span>訂購 {{ amount(draft.items.get(p.id).quantity) }}　搭贈 {{ amount(draft.items.get(p.id).giftQuantity) }}</span></div><p v-if="!positive.length" class="empty">沒有數量大於零的商品。</p><div class="actions spread"><button class="secondary" @click="step = 2">← 返回修改</button><button class="primary" :disabled="locked || !catalogLoaded || catalogLoading || catalogError || !!missingItems.length" @click="sendOrder">送出測試訂單</button></div></section>
      </template>
      <section v-else class="panel"><div class="section-head"><div><p class="eyebrow">LOCAL ADMIN FIXTURE</p><h2>管理功能測試</h2><p>以下身分與權限均為測試替身，不代表 Google 登入或正式授權。</p></div></div><label>測試權限<select v-model="adminToken"><option value="fixture-all">全部操作</option><option value="fixture-read">僅查詢</option><option value="fixture-export">僅匯出</option><option value="fixture-clear">僅清除</option></select></label><div class="actions admin-actions"><button class="secondary" @click="readOrders">查詢訂單</button><button class="secondary" @click="exportOrders">下載測試 Excel</button><button class="danger" :disabled="clearConfirming || !!clearReference" @click="previewClear">清除測試訂單</button></div><p v-if="adminLoaded">訂單 {{ adminCount }} 單，明細 {{ adminRows.length }} 筆</p><p v-else>尚未查詢訂單清單。</p><template v-if="adminLoaded"><p v-if="duplicateBillNos === null" role="status">重號狀態無法確認，請人工查核。</p><p v-else-if="duplicateBillNos.length" class="error" role="alert">發現不同訂單使用相同單號：{{ duplicateBillNos.join('、') }}。請後台人員人工處理。</p><p v-else role="status">本次查詢未發現不同訂單使用相同單號。</p></template><div class="table-wrap"><table><thead><tr><th v-for="column in ['BillDate','BillNo','PersonID','PersonName','CustID','CustName','ProdID','ProdName','Quantity']" :key="column">{{ column }}</th></tr></thead><tbody><tr v-for="(row, i) in adminRows" :key="i"><td v-for="column in ['BillDate','BillNo','PersonID','PersonName','CustID','CustName','ProdID','ProdName','Quantity']" :key="column">{{ row[column] }}</td></tr></tbody></table></div></section>
      <section v-if="tab === 'admin' && clearReference" class="pending" role="status">
        <strong>測試清除結果待確認</strong>
        <p>後端工作可能仍在進行，請先人工查核結果，不要再次清除。此紀錄僅保存在目前瀏覽器分頁的本機測試環境。</p>
        <template v-if="['fixture-all', 'fixture-clear'].includes(adminToken)">
          <p v-if="clearReference.token">測試確認參照：<code>{{ clearReference.token }}</code></p>
          <p v-else>本機待查參照無法讀取，請人工處理。</p>
          <button class="secondary" :disabled="clearConfirming" @click="acknowledgeClearReview">已人工查核，移除本機待查紀錄</button>
        </template>
        <p v-else>請使用具有測試清除權限的身分查看參照並處理。</p>
      </section>
      <section v-if="tab === 'admin' && clearResult && ['fixture-all', 'fixture-clear'].includes(adminToken)" class="panel" aria-label="已確認清除的測試訂單">
        <h2>已確認清除的測試訂單</h2><ul><li v-for="order in clearResult" :key="order.requestId">正式單號：{{ order.billNo }}<br>測試訂單識別：<code>{{ order.requestId }}</code></li></ul><p v-if="!clearResult.length">本次沒有清除訂單。</p>
      </section>
      <section v-if="tab === 'admin'" class="panel" aria-labelledby="warning-heading">
        <h2 id="warning-heading">商品主檔重複警示</h2>
        <p>相同名稱及國際條碼的不同商品需要後台人員處理；此處僅為本機測試，沒有主動通知功能。</p>
        <button class="secondary" @click="loadWarnings">重新查詢商品警示</button>
        <p v-if="warningError" class="error" role="alert">{{ warningError }}</p>
        <p v-else-if="warningGroups === null" role="status">正在查詢商品警示。</p>
        <p v-else-if="!warningGroups.length" role="status">目前未發現相同名稱及條碼的不同商品。</p>
        <ul v-else><li v-for="group in warningGroups" :key="JSON.stringify([group.name, group.barcode])"><strong>{{ group.name }}</strong> · {{ group.barcodeMissing ? '無國際條碼' : group.barcode }}<br>商品 ID：{{ group.productIds.join('、') }}</li></ul>
      </section>
      <section v-if="tab === 'admin'" class="panel sheet-panel" aria-labelledby="sheet-heading"><h2 id="sheet-heading">主檔編輯</h2><p>開啟 Google 試算表後，能否查看或編輯由 Google 試算表的分享權限決定；此處的登入或測試權限不會增加試算表權限。</p><a v-if="masterSheetUrl" class="secondary sheet-link" :href="masterSheetUrl" target="_blank" rel="noopener noreferrer">開啟主檔試算表（新分頁）</a><p v-else class="sheet-unavailable">主檔入口尚未設定或設定無效，請洽管理者。</p></section>
      <q-dialog :model-value="!!preview" @update:model-value="value => { if (!value) preview = null }"><q-card class="dialog"><q-card-section><h2>確認清除測試訂單？</h2><p>請先備份。這次將清除以下 {{ preview?.orderCount }} 單；清單變更時會拒絕清除。</p><ul v-if="preview?.orders?.length"><li v-for="order in preview.orders" :key="order.requestId">正式單號：{{ order.billNo }}<br>測試訂單識別：<code>{{ order.requestId }}</code></li></ul><p v-else>無訂單</p><p v-if="preview && new Set(preview.orders.map(order => order.billNo)).size !== preview.orders.length">有重複單號，無法安全清除，請人工查核。</p></q-card-section><q-card-actions align="right"><button class="secondary" @click="preview = null">取消</button><button class="danger" :disabled="preview && new Set(preview.orders.map(order => order.billNo)).size !== preview.orders.length" @click="confirmClear">確認清除</button></q-card-actions></q-card></q-dialog>
    </main>
  </div>
</template>
