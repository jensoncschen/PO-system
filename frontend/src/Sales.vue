<script setup>
import ProductPicker from './ProductPicker.vue'
import { validCatalog } from './catalog-validation.js'
import { hasDuplicateDisplay } from './catalog-duplicates.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { readCatalog } from '@catalog-adapter'
import { available as orderAvailable, sendOrder as sendRequest } from '@order-adapter'
import { safeItems, serializeDraft, validDraft, validPending } from './draft-items.js'
import { createClientReference } from './client-reference.js'

const props = defineProps({ previewAuth: Boolean, authSession: { type: Object, default: () => ({ token: null, generation: 0 }) }, resumeDraft: { type: Object, default: null } })
const emit = defineEmits(['auth-expired', 'catalog-ready', 'catalog-failed', 'resume-consumed'])
const authToken = computed(() => props.authSession.token)
// Drafts and in-flight requests belong to this page only. Historical browser
// evidence is deliberately left untouched.
const draftIdleLimit = 24 * 60 * 60 * 1000
let draftUpdatedAt = Date.now()
let draftTimer = null
const emptyDraft = () => ({ personId: '', custId: '', billDate: new Date().toLocaleDateString('en-CA'), items: safeItems() })
const draft = ref(emptyDraft())
if (props.resumeDraft && validDraft(props.resumeDraft.draft) && Number.isFinite(props.resumeDraft.updatedAt) && Date.now() >= props.resumeDraft.updatedAt && Date.now() - props.resumeDraft.updatedAt < draftIdleLimit) {
  draft.value = { ...props.resumeDraft.draft, items: safeItems(props.resumeDraft.draft.items) }
  draftUpdatedAt = props.resumeDraft.updatedAt
}
const pending = ref(null)
const busy = ref(false)
const hadUnconfirmedOrder = ref(false)
let operationSequence = 0
const orderMessage = ref('')
const catalogMessage = ref('')
const step = ref(1)
const catalog = ref({ products: [], salespeople: [], customers: [] })
const loaded = ref(false)
const catalogWarning = computed(() => loaded.value && hasDuplicateDisplay(catalog.value.products))
const refreshMessage = ref('')
const changedCatalog = ref(null)

function newEditingDraft() {
  const next = emptyDraft()
  const bound = catalog.value.boundPersonIds || []
  if (loaded.value && (!props.previewAuth || props.authSession.token) && bound.length) next.personId = bound[0]
  return next
}
function clearDraftOnSignOut(preserveWarning = false) {
  operationSequence++
  busy.value = false
  pending.value = null
  if (!preserveWarning) hadUnconfirmedOrder.value = false
  draftUpdatedAt = Date.now()
  draft.value = newEditingDraft()
  step.value = 1
  orderMessage.value = ''
}
defineExpose({
  clearDraftOnSignOut,
  snapshotDraft: () => ({ draft: JSON.parse(JSON.stringify(serializeDraft(draft.value))), updatedAt: draftUpdatedAt }),
  hasOrderRisk: () => busy.value || hadUnconfirmedOrder.value,
})
function checkDraftIdle() {
  clearTimeout(draftTimer)
  const remaining = draftIdleLimit - (Date.now() - draftUpdatedAt)
  if (remaining <= 0 && !busy.value) {
    clearDraftOnSignOut(true)
    orderMessage.value = '草稿閒置過久，未送出的內容已清除。'
    return
  }
  draftTimer = setTimeout(checkDraftIdle, remaining <= 0 ? 60 * 1000 : remaining)
}
function pageHide() {
  if (busy.value) hadUnconfirmedOrder.value = true
  clearDraftOnSignOut(true)
}
onMounted(() => {
  if (props.resumeDraft) emit('resume-consumed')
  document.addEventListener('visibilitychange', checkDraftIdle)
  document.addEventListener('pointerdown', closeCustomerOutside)
  window.addEventListener('pagehide', pageHide)
  checkDraftIdle()
})
onBeforeUnmount(() => {
  clearTimeout(draftTimer)
  document.removeEventListener('visibilitychange', checkDraftIdle)
  document.removeEventListener('pointerdown', closeCustomerOutside)
  window.removeEventListener('pagehide', pageHide)
  operationSequence++
  catalogGeneration++
})
watch(draft, () => { draftUpdatedAt = Date.now(); checkDraftIdle() }, { deep: true, flush: 'sync' })

const locked = computed(() => busy.value)
const salespeople = computed(() => {
  const bound = catalog.value.boundPersonIds || []
  return bound.length ? catalog.value.salespeople.filter(person => bound.includes(person.id)) : catalog.value.salespeople
})
const customers = computed(() => salespeople.value.some(person => person.id === draft.value.personId)
  ? catalog.value.customers.filter(c => c.personId === draft.value.personId) : [])
const customerSearch = ref('')
const customerText = ref('')
const customerOpen = ref(false)
const customerActive = ref(-1)
const customerField = ref(null)
const customerInput = ref(null)
let customerPointerInside = false
const filteredCustomers = computed(() => {
  const query = customerSearch.value.trim().toLocaleLowerCase()
  return query ? customers.value.filter(c => c.name.toLocaleLowerCase().includes(query) || c.id.toLocaleLowerCase().includes(query)) : customers.value
})
function customerLabel(customer) { return customer ? `${customer.name} · ${customer.id}` : '' }
function restoreCustomerText() {
  customerText.value = customerLabel(customers.value.find(c => c.id === draft.value.custId))
  customerSearch.value = ''
  customerActive.value = -1
}
function closeCustomer() { customerOpen.value = false; customerPointerInside = false; restoreCustomerText() }
function closeCustomerOutside(event) {
  if (!customerField.value?.contains(event.target)) {
    customerPointerInside = false
    if (customerOpen.value) closeCustomer()
  }
}
function customerBlur(event) {
  // A touch on the list can blur the input before Safari delivers the click.
  // Keep the options mounted until the click or an outside interaction.
  if (customerPointerInside) return
  if (event.relatedTarget) {
    if (!customerField.value?.contains(event.relatedTarget)) closeCustomer()
  } else closeCustomer()
}
function customerInsidePointerDown(event) {
  customerPointerInside = true
  if (event.pointerType === 'mouse') event.preventDefault()
}
function customerInsidePointerCancel() { customerPointerInside = false }
function customerFieldKeydown(event) {
  // Options may receive focus after touch; allow Tab to leave and close normally.
  if (event.key === 'Tab' && event.target !== customerInput.value) customerPointerInside = false
}
function customerFieldFocusOut(event) {
  if (event.target === customerInput.value || !customerOpen.value) return
  if (!customerPointerInside && !customerField.value?.contains(event.relatedTarget)) closeCustomer()
}
function openCustomer(event) {
  if (locked.value || !loaded.value || !draft.value.personId) return
  customerOpen.value = true
  customerSearch.value = ''
  customerActive.value = -1
  if (event?.target === customerInput.value) event.target.select()
}
function toggleCustomer() {
  if (customerOpen.value) { closeCustomer(); return }
  customerInput.value?.focus()
  if (!customerOpen.value) openCustomer()
}
function updateCustomerText(event) {
  customerText.value = event.target.value
  customerSearch.value = event.target.value
  customerOpen.value = true
  customerActive.value = -1
}
function chooseCustomer(customer) {
  if (!customers.value.some(c => c.id === customer.id)) return
  draft.value.custId = customer.id
  closeCustomer()
}
function customerKeydown(event) {
  if (event.isComposing) return
  if (event.key === 'Tab' && customerOpen.value) { closeCustomer(); return }
  if (event.key === 'Escape' && customerOpen.value) { event.preventDefault(); closeCustomer(); return }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!customerOpen.value) openCustomer()
    const count = filteredCustomers.value.length
    if (!count) return
    customerActive.value = event.key === 'ArrowDown'
      ? Math.min(customerActive.value + 1, count - 1)
      : (customerActive.value < 0 ? count - 1 : Math.max(customerActive.value - 1, 0))
    nextTick(() => {
      const list = document.getElementById('customer-options')
      const option = document.getElementById(`customer-option-${customerActive.value}`)
      if (!list || !option) return
      if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop
      else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight
    })
  } else if (event.key === 'Enter' && customerOpen.value && customerActive.value >= 0) {
    event.preventDefault()
    const customer = filteredCustomers.value[customerActive.value]
    if (customer) chooseCustomer(customer)
  }
}
watch(() => [draft.value.personId, draft.value.custId], () => {
  customerOpen.value = false
  customerPointerInside = false
  restoreCustomerText()
}, { flush: 'sync' })
function changePerson() { draft.value.custId = ''; closeCustomer() }
const selected = computed(() => catalog.value.products.filter(p => draft.value.items.get(p.id) && draft.value.items.get(p.id).selected !== false))
const missingItems = computed(() => {
  if (!loaded.value) return []
  const ids = new Set(catalog.value.products.map(p => p.id))
  return [...draft.value.items].filter(([id, item]) => item && item.selected !== false && !ids.has(id))
})
const positive = computed(() => selected.value.filter(p => amount(draft.value.items.get(p.id).quantity) || amount(draft.value.items.get(p.id).giftQuantity)))
function amount(value) { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 }
function toggle(id, checked) { if (!draft.value.items.has(id)) draft.value.items.set(id, { quantity: '', giftQuantity: '' }); draft.value.items.get(id).selected = checked }
function normalize(item, field) { item[field] = amount(item[field]) || '' }
async function bounded(promise, ms) {
  let timer
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms) })]) }
  finally { clearTimeout(timer) }
}

async function submit() {
  if (!orderAvailable || busy.value || (props.previewAuth && !props.authSession.token)) return
  orderMessage.value = ''
  if (changedCatalog.value || !loaded.value || missingItems.value.length || !salespeople.value.some(p => p.id === draft.value.personId) || !customers.value.some(c => c.id === draft.value.custId) || !positive.value.length || !globalThis.crypto?.randomUUID) {
    orderMessage.value = '請確認業務、客戶、日期及商品資料後再送出。'; return
  }
  let clientReference
  try { clientReference = createClientReference(draft.value.personId, draft.value.billDate) } catch { orderMessage.value = '無法建立送單參考號，請確認業務、訂單日期及裝置時間。'; return }
  const person = salespeople.value.find(p => p.id === draft.value.personId)
  const customer = customers.value.find(c => c.id === draft.value.custId)
  const payload = {
    requestId: crypto.randomUUID(), clientReference, billDate: draft.value.billDate,
    personId: draft.value.personId, custId: draft.value.custId,
    items: positive.value.map(p => ({ productId: p.id, quantity: amount(draft.value.items.get(p.id).quantity), giftQuantity: amount(draft.value.items.get(p.id).giftQuantity) })),
    catalogSnapshot: {
      person: { id: person.id, name: person.name },
      customer: { id: customer.id, name: customer.name, personId: customer.personId },
      products: positive.value.map(p => ({ id: p.id, name: p.name, barcode: p.barcode || '' })),
    },
  }
  if (!validPending(payload)) { orderMessage.value = '請確認日期及數量。'; return }
  pending.value = payload
  busy.value = true
  const operation = ++operationSequence
  const token = props.previewAuth ? props.authSession.token : null
  const authGeneration = props.authSession.generation
  const sameSession = () => !props.previewAuth || (props.authSession.generation === authGeneration && props.authSession.token === token)
  const unknownMessage = '無法確認訂單是否成立，原訂單可能已成立。草稿已保留，請確認後再送出；重新送出可能產生重複訂單。'
  try {
    const result = await bounded(sendRequest(payload, { firstIntent: true, token, provider: props.authSession.provider }), 10000)
    if (operation !== operationSequence || !sameSession()) return
    const prefix = payload.personId.slice(-2) + payload.billDate.replaceAll('-', '')
    const validBill = typeof result?.billNo === 'string' && /^[0-9]{13}$/.test(result.billNo) && result.billNo.startsWith(prefix) && !result.billNo.endsWith('000')
    if (result?.status === 'completed' && validBill) {
      draft.value = newEditingDraft()
      step.value = 1
      orderMessage.value = `訂單已完成，單號 ${result.billNo}。` + (result.capacityWarning === 'next_similar_order_may_not_fit'
        ? ' 訂單或流水號剩餘空間不足以再容納相近的訂單，請通知後台人員。' : '')
    } else if (result?.status === 'not_started' && result.reason === 'catalog_changed') {
      // The server rejected this submission before writing. Refresh only after
      // that explicit response; no periodic or visibility-driven requests.
      try {
        const data = await bounded(readCatalog({ token, provider: props.authSession.provider }), 10000)
        if (operation !== operationSequence || !sameSession()) return
        if (!validCatalog(data)) throw new Error('invalid catalog')
        hideRevokedCatalog(data)
        changedCatalog.value = data
        refreshMessage.value = '已選的業務、客戶或商品資料有變動。草稿與數量已保留，請套用新資料並重新確認後再送單。'
      } catch (error) {
        if (operation !== operationSequence || !sameSession()) return
        if (props.previewAuth && error?.status === 401) emit('auth-expired', { orderUncertain: false })
        else refreshMessage.value = '訂單未送出，資料已變動但無法取得新資料，請稍後再試。草稿已保留。'
      }
    } else if (result?.status === 'not_started' && result.reason === 'bill_date_expired') {
      orderMessage.value = '訂單日期已超出新送單允許範圍，本次送出未寫入。草稿、訂購與搭贈數量已保留；請先人工查核原訂單或相關紀錄，勿直接重送。'
    } else if (result?.status === 'not_started') {
      orderMessage.value = result.reason === 'orders_paused' ? '暫停送單，購物車保留，完成後可自行送出。' : '訂單未送出，草稿已保留；確認後可重新送出。'
    } else {
      hadUnconfirmedOrder.value = true
      orderMessage.value = unknownMessage
    }
  } catch (error) {
    if (operation !== operationSequence || !sameSession()) return
    if (props.previewAuth && error?.status === 401) {
      emit('auth-expired', { orderUncertain: true })
      hadUnconfirmedOrder.value = true
      orderMessage.value = '登入已失效，無法確認訂單是否成立，原訂單可能已成立；未送草稿已清除。'
    } else {
      hadUnconfirmedOrder.value = true
      orderMessage.value = error?.reason === 'progress_initialization_required'
        ? '測試目標尚未完成新版初始化。' + unknownMessage
        : props.previewAuth && error?.status === 403 ? '此帳號沒有送單權限。' + unknownMessage : unknownMessage
    }
  } finally {
    if (operation === operationSequence) {
      pending.value = null
      busy.value = false
    }
  }
}

let catalogGeneration = 0
function acceptCatalogChanges() {
  if (!changedCatalog.value || busy.value) return
  catalog.value = changedCatalog.value
  if (!customerOpen.value) restoreCustomerText()
  changedCatalog.value = null
  refreshMessage.value = '主檔已更新，請重新確認業務、客戶與商品後再送出。'
}
function hideRevokedCatalog(next) {
  // Keep the draft and product objects, but never keep customer or salesperson
  // data that the most recent authorized response no longer makes visible.
  const bound = next.boundPersonIds || []
  const allowedPeople = new Set(next.salespeople.filter(person => !bound.length || bound.includes(person.id)).map(person => person.id))
  const allowedCustomers = new Set(next.customers.map(customer => `${customer.personId}\u0000${customer.id}`))
  const visiblePeople = catalog.value.salespeople.filter(person => allowedPeople.has(person.id))
  const visibleCustomers = catalog.value.customers.filter(customer =>
    allowedPeople.has(customer.personId) && allowedCustomers.has(`${customer.personId}\u0000${customer.id}`))
  const customerStillVisible = !draft.value.custId || visibleCustomers.some(customer =>
    customer.id === draft.value.custId && customer.personId === draft.value.personId)
  catalog.value = { ...catalog.value, salespeople: visiblePeople, customers: visibleCustomers, boundPersonIds: next.boundPersonIds || [] }
  if (!customerStillVisible) closeCustomer()
}
watch(() => props.previewAuth ? [true, props.authSession.token, props.authSession.generation] : [false, null, 0], async ([previewAuth, authToken, generation], previous) => {
  if (previous && (previewAuth || previous[0]) &&
      (previewAuth !== previous[0] || authToken !== previous[1] || generation !== previous[2])) {
    if (previewAuth !== previous[0] || authToken !== previous[1]) clearDraftOnSignOut()
    else {
      if (busy.value) hadUnconfirmedOrder.value = true
      operationSequence++
      busy.value = false
      pending.value = null
    }
  }
  const current = ++catalogGeneration
  changedCatalog.value = null
  refreshMessage.value = ''
  catalog.value = { products: [], salespeople: [], customers: [] }
  loaded.value = false
  catalogMessage.value = ''
  if (previewAuth && !authToken) return
  try {
    const request = readCatalog({ token: previewAuth ? authToken : null, provider: props.authSession.provider })
    const data = props.authSession.provider === 'line' ? await bounded(request, 10000) : await request
    if (current !== catalogGeneration) return
    if (!validCatalog(data)) {
      if (props.authSession.provider === 'line') emit('catalog-failed', 'unavailable')
      return
    }
    catalog.value = data
    const priorDraftUpdatedAt = draftUpdatedAt
    const bound = data.boundPersonIds || []
    if (bound.length && !bound.includes(draft.value.personId)) {
      draft.value.personId = bound[0]
      draft.value.custId = ''
    }
    if (!customerOpen.value) restoreCustomerText()
    draftUpdatedAt = priorDraftUpdatedAt
    checkDraftIdle()
    loaded.value = true
    if (!data.products.length || !data.salespeople.length || !data.customers.length || missingItems.value.length ||
      (draft.value.personId && !salespeople.value.some(person => person.id === draft.value.personId)) ||
      (draft.value.custId && !customers.value.some(customer => customer.id === draft.value.custId))) {
      catalogMessage.value = '部分主檔選項已不存在，目前無法使用；草稿已保留，請重新確認後再送出。'
    }
    if (props.authSession.provider === 'line') emit('catalog-ready')
  } catch (error) {
    if (current !== catalogGeneration) return
    if (previewAuth && error?.status === 401) emit('auth-expired')
    else if (props.authSession.provider === 'line') emit('catalog-failed', error?.reason === 'line_unbound' ? 'line_unbound' : error?.status === 403 ? 'forbidden' : 'unavailable')
    else if (previewAuth && error?.reason === 'line_unbound') catalogMessage.value = '此 LINE 帳號尚未開通，請聯絡管理員。'
    else if (previewAuth && error?.status === 403) catalogMessage.value = '此帳號沒有讀取商品資料的權限，請聯絡管理者。'
    /* Catalog remains unavailable; saved draft is not cleared. */
  }
}, { immediate: true, flush: 'sync' })
</script>

<template>
  <p v-if="orderMessage" class="pending" role="status">{{ orderMessage }}</p>
  <p v-if="hadUnconfirmedOrder" class="pending" role="status">先前送單結果無法確認，原單可能已成立；再次送出可能產生重複訂單。</p>
  <p v-if="busy" class="pending" role="status">正在送出訂單；若離開或登出，訂單仍可能已成立。</p>
  <p v-if="previewAuth && !authToken" class="pending" role="status">請先登入 Google 帳號，再讀取主檔或送出訂單。</p>
  <p v-if="catalogMessage" class="error" role="alert">{{ catalogMessage }}</p>
  <p v-if="refreshMessage" class="pending" role="status">{{ refreshMessage }} <button v-if="changedCatalog" type="button" class="text-button" :disabled="locked" @click="acceptCatalogChanges">套用新資料</button></p>
  <fieldset class="sales-fields" :disabled="locked">
  <nav class="steps" aria-label="下單步驟"><button v-for="n in 3" :key="n" :class="{ current: step === n }" :aria-current="step === n ? 'step' : undefined" @click="step = n"><span>{{ n }}</span>{{ ['選擇商品', '輸入數量', '確認訂單'][n - 1] }}</button></nav>
  <p v-if="!loaded" class="error" role="status">商品與客戶資料尚未開放，本頁草稿暫時保留。</p>
  <p v-if="catalogWarning" class="error" role="alert">商品名稱與顯示的國際條碼相同（包含未填條碼），請聯絡後台人員處理。</p>
  <section v-if="missingItems.length" class="pending" aria-labelledby="missing-sales-heading"><strong id="missing-sales-heading">草稿中有主檔找不到的商品</strong><p>這些商品與數量仍保存在草稿中。</p><ul><li v-for="[id, item] in missingItems" :key="id">{{ id }}（訂購 {{ amount(item.quantity) }}，搭贈 {{ amount(item.giftQuantity) }}） <button class="text-button" @click="toggle(id, false)">取消選取 {{ id }}</button></li></ul></section>
  <section v-show="step === 1" class="panel">
    <div class="section-head"><div><p class="eyebrow">STEP 01</p><h2>選擇商品</h2><p>先選擇訂單資訊，再批次勾選商品。</p></div><span class="count">已選 {{ selected.length }} 項</span></div>
    <div class="order-fields">
      <label>業務<select v-model="draft.personId" :disabled="!loaded" @change="changePerson"><option value="">請選擇業務</option><option v-for="s in salespeople" :key="s.id" :value="s.id">{{ s.name }} · {{ s.id }}</option></select></label>
      <div ref="customerField" class="customer-field" @keydown="customerFieldKeydown" @focusout="customerFieldFocusOut">
        <label for="customer-input">客戶</label>
        <div class="customer-select">
          <input id="customer-input" ref="customerInput" type="text" role="combobox" aria-label="搜尋客戶名稱或編號" aria-autocomplete="list" :aria-expanded="customerOpen" :aria-controls="customerOpen ? 'customer-options' : undefined" :aria-activedescendant="customerOpen && customerActive >= 0 ? `customer-option-${customerActive}` : undefined" autocomplete="off" placeholder="請選擇客戶" :disabled="locked || !loaded || !draft.personId" :value="customerText" @focus="openCustomer" @click="!customerOpen && openCustomer($event)" @input="updateCustomerText" @keydown="customerKeydown" @blur="customerBlur">
          <button type="button" class="customer-toggle" aria-label="展開客戶選項" tabindex="-1" :disabled="locked || !loaded || !draft.personId" @pointerdown="customerInsidePointerDown" @pointercancel="customerInsidePointerCancel" @mousedown.prevent @click="toggleCustomer"><span class="customer-chevron" aria-hidden="true"></span></button>
        </div>
        <div v-if="customerOpen" id="customer-options" class="customer-options" role="listbox" aria-label="客戶選項" @pointerdown="customerInsidePointerDown" @pointercancel="customerInsidePointerCancel">
          <button v-for="(customer, index) in filteredCustomers" :id="`customer-option-${index}`" :key="customer.id" type="button" tabindex="-1" role="option" :aria-selected="customer.id === draft.custId" :class="{ active: index === customerActive }" @click="chooseCustomer(customer)">{{ customerLabel(customer) }}</button>
          <div v-if="!filteredCustomers.length" class="customer-no-option" role="status">找不到符合的客戶</div>
        </div>
      </div>
      <label>訂單日期<input v-model="draft.billDate" type="date"></label>
    </div>
    <ProductPicker :products="catalog.products" :items="draft.items" :loaded="loaded" :disabled="!loaded" @toggle="toggle" />
    <div class="actions end"><button class="primary" @click="step = 2">下一步：輸入數量 →</button></div>
  </section>
  <section v-show="step === 2" class="panel"><div class="section-head"><div><p class="eyebrow">STEP 02</p><h2>輸入數量</h2><p>可只輸入搭贈；空白或負值視為零。</p></div><span class="count">{{ selected.length }} 項商品</span></div><div class="quantity-head"><span>商品</span><span>訂購</span><span>搭贈</span></div><div v-for="p in selected" :key="p.id" class="quantity-row"><div><strong>{{ p.name }}</strong><small>{{ p.barcode || '無國際條碼' }}</small><small class="product-id">商品編號：{{ p.id }}</small></div><label><span class="sr-only">{{ p.name }} {{ p.id }} 訂購數量</span><input v-model="draft.items.get(p.id).quantity" type="number" min="0" step="1" inputmode="numeric" placeholder="0" @blur="normalize(draft.items.get(p.id), 'quantity')"></label><label><span class="sr-only">{{ p.name }} {{ p.id }} 搭贈數量</span><input v-model="draft.items.get(p.id).giftQuantity" type="number" min="0" step="1" inputmode="numeric" placeholder="0" @blur="normalize(draft.items.get(p.id), 'giftQuantity')"></label></div><p v-if="!selected.length" class="empty">尚未選取商品，請返回上一步。</p><div class="actions spread"><button class="secondary" @click="step = 1">← 返回選商品</button><button class="primary" @click="step = 3">下一步：確認訂單 →</button></div></section>
  <section v-show="step === 3" class="panel"><div class="section-head"><div><p class="eyebrow">STEP 03</p><h2>確認訂單</h2><p v-if="orderAvailable">請確認訂單內容後送出，未送草稿僅保留於此頁面，重新整理或關閉後清除。</p><p v-else>送單功能尚未開放，未送草稿僅保留於此頁面，重新整理或關閉後清除。</p></div></div><div class="summary"><div><small>業務</small>{{ catalog.salespeople.find(s => s.id === draft.personId)?.name || '未選擇' }}</div><div><small>客戶</small>{{ customerLabel(customers.find(c => c.id === draft.custId)) || '未選擇' }}</div><div><small>日期</small>{{ draft.billDate || '未選擇' }}</div></div><div v-for="p in positive" :key="p.id" class="summary-row"><span><strong>{{ p.name }}</strong><small>{{ p.barcode || '無國際條碼' }}</small><small class="product-id">商品編號：{{ p.id }}</small></span><span>訂購 {{ amount(draft.items.get(p.id).quantity) }}　搭贈 {{ amount(draft.items.get(p.id).giftQuantity) }}</span></div><p v-if="!positive.length" class="empty">沒有數量大於零的商品。</p><div class="actions spread"><button class="secondary" @click="step = 2">← 返回修改</button><button v-if="orderAvailable" class="primary" :disabled="locked || (previewAuth && !authToken)" @click="submit">送出訂單</button><button v-else class="primary" disabled>送單功能尚未開放</button></div></section>
  </fieldset>
</template>
