<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import Sales from './Sales.vue'
import LoginHome from './LoginHome.vue'
import { initializeLine } from './line-session.js'

const session = reactive({ token: null, generation: 0, provider: 'line' })
const state = ref('loading')
const orderUncertain = ref(false)
const sales = ref(null)
const retainedDraft = shallowRef(null)
let retainedTimer = null
function discardRetainedDraft() {
  clearTimeout(retainedTimer)
  retainedTimer = null
  retainedDraft.value = null
}
function retainDraftUntilPageLeave() {
  const snapshot = sales.value?.snapshotDraft()
  if (!snapshot || !Number.isFinite(snapshot.updatedAt)) return
  const age = Date.now() - snapshot.updatedAt
  if (age < 0 || age >= 24 * 60 * 60 * 1000) return
  retainedDraft.value = snapshot
  clearTimeout(retainedTimer)
  retainedTimer = setTimeout(discardRetainedDraft, 24 * 60 * 60 * 1000 - age)
}
let sdk = null
let inClient = false
const loginMessage = computed(() => {
  const notice = orderUncertain.value ? '送單結果不明，訂單可能已成立；重新送單可能產生重複訂單，請先確認。 ' : ''
  const messages = {
    loading: '正在準備 LINE 登入，請稍候。',
    redirecting: '正在前往 LINE 登入，請稍候。',
    unconfigured: 'LINE 登入尚未設定，請聯絡管理員。',
    line_unbound: '此 LINE 帳號尚未開通，請聯絡管理員。',
    forbidden: '此 LINE 帳號沒有業務權限，請聯絡管理員。',
    reopen_line: 'LINE 登入無法確認，請從 LINE 重新開啟此頁。',
    expired: inClient ? (retainedDraft.value ? 'LINE 登入已失效，未送草稿暫存於此頁；重新開啟將清除，請從 LINE 重新開啟此頁。' : 'LINE 登入已失效，請從 LINE 重新開啟此頁。') : (retainedDraft.value ? 'LINE 登入已失效，未送草稿暫存於此頁；重新登入將清除。' : 'LINE 登入已失效，請重新登入。'),
    unavailable: retainedDraft.value ? 'LINE 登入無法使用，未送草稿暫存於此頁；重新開啟將清除。' : 'LINE 登入無法使用，請稍後重新開啟此頁。',
  }
  return notice + (messages[state.value] || '')
})

onMounted(async () => {
  window.addEventListener('pagehide', discardRetainedDraft)
  window.addEventListener('pageshow', restoreLoginPage)
  const loginRequested = new URLSearchParams(location.search).get('lineLogin') === '1'
  try {
    const result = await initializeLine(__LINE_LIFF_ID__, __ORDER_API_ORIGIN__)
    // Consume only our explicit intent after LIFF has finished processing its URL.
    // The login redirect returns to clean /line, so cancellation cannot retry it.
    if (loginRequested) {
      const url = new URL(location.href)
      url.searchParams.delete('lineLogin')
      history.replaceState(history.state, '', url)
    }
    sdk = result.sdk || null
    inClient = result.inClient === true
    if (result.status === 'ready') {
      session.generation++
      session.token = result.token
      state.value = 'checking'
    } else {
      state.value = result.status
      if (loginRequested) signIn()
    }
  } catch { state.value = 'unavailable' }
})
onBeforeUnmount(() => { window.removeEventListener('pagehide', discardRetainedDraft); window.removeEventListener('pageshow', restoreLoginPage); discardRetainedDraft() })

function restoreLoginPage(event) {
  if (event.persisted && state.value === 'redirecting') state.value = 'login_required'
}

function signIn() {
  if (!sdk || inClient || !['login_required', 'expired'].includes(state.value)) return
  if (!confirmPageLeave()) return
  try {
    if (state.value === 'expired' && sdk.isLoggedIn()) sdk.logout()
    state.value = 'redirecting'
    sdk.login({ redirectUri: location.origin + '/line' })
  }
  catch { state.value = 'unavailable' }
}
function expired(detail) {
  if (detail?.orderUncertain) orderUncertain.value = true
  retainDraftUntilPageLeave()
  session.token = null
  session.generation++
  state.value = 'expired'
}
function catalogReady() { if (state.value === 'checking') state.value = 'ready' }
function catalogFailed(reason) {
  if (state.value !== 'checking') return
  session.token = null
  session.generation++
  state.value = reason
}
function signOut() {
  discardRetainedDraft()
  if (sales.value?.hasOrderRisk() === true) orderUncertain.value = true
  sales.value?.clearDraftOnSignOut()
  session.token = null
  session.generation++
  if (sdk && !inClient && sdk.isLoggedIn()) sdk.logout()
  state.value = inClient ? 'reopen_line' : 'login_required'
}
function openGoogle(event) {
  if (!confirmPageLeave()) event.preventDefault()
}
function openAdmin() {
  if (!confirmPageLeave()) return
  location.assign('/?entry=admin')
}
function confirmPageLeave() {
  const warnings = []
  if (retainedDraft.value) warnings.push('未送草稿暫存在此頁，離開後將清除。')
  if (orderUncertain.value) warnings.push('送單結果不明，訂單可能已成立；請先確認。')
  return !warnings.length || globalThis.confirm(warnings.join('\n'))
}
</script>

<template>
  <LoginHome v-if="state !== 'ready' && state !== 'checking'" :message="loginMessage" :line-disabled="!sdk || inClient || !['login_required', 'expired'].includes(state)" @line="signIn" @admin="openAdmin">
    <template #google><a class="secondary login-google-link" href="/" @click="openGoogle">使用 Google 登入</a></template>
  </LoginHome>
  <div v-if="state === 'checking' || state === 'ready'">
    <header class="topbar"><div><p class="eyebrow">PO SYSTEM</p><h1>訂單工作台</h1></div></header>
    <main class="shell">
      <section v-if="state === 'checking'" class="panel" role="status">
        <p>正在確認 LINE 帳號及讀取資料，請稍候。</p>
      </section>
      <div v-if="state === 'checking' || state === 'ready'" v-show="state === 'ready'">
        <p class="line-status">已使用 LINE 登入 <button class="secondary" @click="signOut">登出</button></p>
        <Sales ref="sales" :preview-auth="true" :auth-session="session" @auth-expired="expired" @catalog-ready="catalogReady" @catalog-failed="catalogFailed" />
      </div>
    </main>
  </div>
</template>
