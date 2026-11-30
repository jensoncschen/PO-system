<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import Sales from './Sales.vue'
import LoginHome from './LoginHome.vue'

const clientId = __GOOGLE_CLIENT_ID__
const apiOrigin = __ADMIN_API_ORIGIN__
const masterSheetUrl = __MASTER_SHEET_URL__
const salesPreview = typeof __SALES_PREVIEW_AUTH__ !== 'undefined' && __SALES_PREVIEW_AUTH__ === true
const w2Local = typeof __W2_LOCAL__ !== 'undefined' && __W2_LOCAL__ === true
const isolatedClear = typeof __ISOLATED_CLEAR_LOCAL__ !== 'undefined' && __ISOLATED_CLEAR_LOCAL__ === true
const configured = !!clientId && (!!apiOrigin || salesPreview)
const tab = ref('sales')
const gisButton = ref(null)
const sales = ref(null)
const loading = ref(false)
const ready = ref(false)
const signedIn = ref(false)
const authorizing = ref(false)
const allowedSales = ref(false)
const allowedAdmin = ref(false)
const allowedDataSync = ref(false)
const allowedRetention = ref(false)
const retentionState = ref(null)
const retentionBusy = ref(false)
const retentionMessage = ref('')
const retentionPendingKey = 'po-v1-retention-pending-v1'
const retentionUncertain = ref(false)
try { retentionUncertain.value = sessionStorage.getItem(retentionPendingKey) !== null } catch { retentionUncertain.value = true }
const retentionBlocksClear = computed(() => retentionBusy.value || retentionUncertain.value || retentionState.value?.clearBlocked === true || ['unknown', 'running'].includes(retentionState.value?.status) || retentionState.value?.deletionHistoryVerified === false || !!retentionState.value?.pendingDeletions?.length)
const canRunRetention = computed(() => retentionState.value?.canRun === true && !['unknown', 'running'].includes(retentionState.value.status) && retentionState.value?.deletionHistoryVerified !== false && !retentionState.value?.pendingDeletions?.length && !retentionUncertain.value && !clearPending.value && !clearConfirming.value)
const clearMaintenanceMessage = '每日台北時間 03:30–05:00 暫停一般清除，請於維護結束後再操作；查詢、匯出及下單仍可使用。'
const dataSyncBusy = ref(false)
const dataSyncStatus = ref(null)
const dataSyncLastSuccessAt = ref(null)
const dataSyncMessage = ref('')
const recoveryState = ref(null)
const recoveryBusy = ref(false)
const recoveryMessage = ref('')
const entrance = ref(new URLSearchParams(location.search).get('entry') === 'admin' ? 'admin' : 'sales')
const orderWarning = ref('')
const resumeDraft = ref(null)
let verifiedAccountKey = null
let savedDraft = null
let savedDraftTimer = null
let loginPageHidden = false
function discardSavedDraft() {
  clearTimeout(savedDraftTimer)
  savedDraftTimer = null
  savedDraft = null
  resumeDraft.value = null
}
function saveExpiredDraft() {
  const snapshot = sales.value?.snapshotDraft()
  if (!verifiedAccountKey || !snapshot || !Number.isFinite(snapshot.updatedAt)) return
  const age = Date.now() - snapshot.updatedAt
  if (age < 0 || age >= 24 * 60 * 60 * 1000) return
  savedDraft = { key: verifiedAccountKey, snapshot }
  clearTimeout(savedDraftTimer)
  savedDraftTimer = setTimeout(discardSavedDraft, 24 * 60 * 60 * 1000 - age)
}
function loginPageHide() {
  discardSavedDraft()
  if (!signedIn.value) {
    loginPageHidden = true
    generation++
    acceptCredential = false
    authorizing.value = false
    ready.value = false
    controller.abort()
    controller = new AbortController()
    if (gisButton.value) gisButton.value.replaceChildren()
  }
}
function loginPageShow() {
  if (!loginPageHidden) return
  loginPageHidden = false
  if (salesPreview && !signedIn.value) nextTick(prepareSignIn)
}
const error = ref('')
const rows = ref([])
const ordersLoaded = ref(false)
const orderSnapshotToken = ref(null)
const ordersQueriedAt = ref(null)
const duplicateBillNos = ref(null)
const warningGroups = ref(null)
const sourceWarnings = ref(null)
const clearPreview = ref(null)
const clearToken = ref(null)
const clearDetails = ref(null)
const clearConfirming = ref(false)
const clearDialog = ref(null)
const clearMessage = ref('')
const clearSelection = ref([])
const selectionLoading = ref(false)
const confirmScope = ref(null)
const clearRequestId = ref('')
const exportReference = ref(null)
const clearPendingKey = 'po-v1-formal-clear-pending-v1'
const clearPending = ref(false)
try { clearPending.value = sessionStorage.getItem(clearPendingKey) !== null } catch { clearPending.value = true }
const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const localSubject = ref('')
const columns = ['BillDate', 'BillNo', 'PersonID', 'PersonName', 'CustID', 'CustName', 'ProdID', 'ProdName', 'Quantity']
// Share this reactive object with Sales so session invalidation is visible
// synchronously, even before the parent re-renders after a sign-out.
const session = reactive({ token: null, generation: 0 })
let generation = 0
let readOperation = 0
let exportOperation = 0
let warningOperation = 0
let previewOperation = 0
let acceptCredential = false
let controller = new AbortController()
let googleButtonWidth = 0

function resizeGoogleButton() {
  if (!salesPreview || signedIn.value || !ready.value || !gisButton.value) return
  const width = Math.floor(gisButton.value.getBoundingClientRect().width)
  if (!width || width === googleButtonWidth) return
  const gis = globalThis.google?.accounts?.id
  if (!gis) return
  gisButton.value.replaceChildren()
  gis.renderButton(gisButton.value, { theme: 'outline', size: 'large', width: String(width) })
  googleButtonWidth = width
}

function clearSession() {
  generation++
  readOperation++
  exportOperation++
  warningOperation++
  previewOperation++
  controller.abort()
  controller = new AbortController()
  session.token = null
  verifiedAccountKey = null
  session.generation++
  signedIn.value = false
  authorizing.value = false
  allowedSales.value = false
  allowedAdmin.value = false
  allowedDataSync.value = false
  allowedRetention.value = false
  retentionState.value = null
  retentionBusy.value = false
  retentionMessage.value = ''
  dataSyncBusy.value = false
  dataSyncStatus.value = null
  dataSyncLastSuccessAt.value = null
  dataSyncMessage.value = ''
  recoveryState.value = null
  recoveryBusy.value = false
  recoveryMessage.value = ''
  acceptCredential = false
  rows.value = []
  ordersLoaded.value = false
  orderSnapshotToken.value = null
  ordersQueriedAt.value = null
  duplicateBillNos.value = null
  warningGroups.value = null
  sourceWarnings.value = null
  clearPreview.value = null
  clearToken.value = null
  clearDetails.value = null
  clearSelection.value = []
  confirmScope.value = null
  clearRequestId.value = ''
  exportReference.value = null
  localSubject.value = ''
}

function signOut(forceRisk = false, preserveDraft = false) {
  const orderHasRisk = forceRisk === true || sales.value?.hasOrderRisk() === true
  if (orderHasRisk) orderWarning.value = '訂單結果無法確認，原訂單可能已成立；請先確認再重新送單。'
  if (!preserveDraft) discardSavedDraft()
  clearSession()
  sales.value?.clearDraftOnSignOut()
  ready.value = false
  if (gisButton.value) gisButton.value.replaceChildren()
  globalThis.google?.accounts?.id?.disableAutoSelect()
  error.value = orderHasRisk ? '登出時有訂單結果無法確認，原訂單可能已成立；未送草稿已清除。' : ''
  if (salesPreview) nextTick(prepareSignIn)
  return orderHasRisk
}

function salesAuthExpired(detail) {
  saveExpiredDraft()
  const kept = !!savedDraft
  const orderHasRisk = signOut(detail?.orderUncertain === true, kept)
  error.value = kept ? '登入已失效，請使用同一帳號重新登入，以恢復本頁未送草稿。' : '登入已失效，請重新登入。未送出的草稿已清除。'
  if (orderHasRisk) orderWarning.value = '訂單結果無法確認，原訂單可能已成立；請先確認再重新送單。'
}

async function prepareSignIn() {
  if (!configured || loading.value) return
  loading.value = true
  const current = generation
  try {
    if (!globalThis.google?.accounts?.id) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = 'https://accounts.google.com/gsi/client'
        script.async = true
        script.onload = resolve
        script.onerror = () => { script.remove(); reject(new Error('GIS unavailable')) }
        document.head.appendChild(script)
      })
    }
    if (current !== generation) return
    const gis = globalThis.google?.accounts?.id
    if (!gis || !gisButton.value) throw new Error('GIS unavailable')
    acceptCredential = true
    gis.initialize({ client_id: clientId, auto_select: false, callback: async response => {
      if (current !== generation || !acceptCredential || typeof response?.credential !== 'string' || !response.credential || response.credential.length > 8192 || /\s/.test(response.credential)) return
      if (salesPreview) {
        acceptCredential = false
        authorizing.value = true
        error.value = ''
        try {
          const origin = entrance.value === 'sales' ? __ORDER_API_ORIGIN__ : apiOrigin
          if (!origin) throw new Error('unavailable')
          const reply = await fetch(`${origin}/api/session`, { method: 'GET', headers: { Authorization: `Bearer ${response.credential}` }, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal })
          if (current !== generation) return
          if (!reply.ok) {
            if (reply.status === 403) discardSavedDraft()
            error.value = reply.status === 403 ? '此帳號尚未開通，請聯絡管理者。' : reply.status === 401 ? '登入資訊已失效，請重新登入。' : '登入服務暫時無法使用，請稍後再試。'
            acceptCredential = true
            return
          }
          const access = await reply.json()
          if (current !== generation) return
          if (typeof access?.sales !== 'boolean' || typeof access?.admin !== 'boolean' || (!access.sales && !access.admin) || typeof access?.accountKey !== 'string' || !/^[0-9a-f]{64}$/.test(access.accountKey)) throw new Error('invalid access')
          if (savedDraft && (savedDraft.key !== access.accountKey || Date.now() < savedDraft.snapshot.updatedAt || Date.now() - savedDraft.snapshot.updatedAt >= 24 * 60 * 60 * 1000)) discardSavedDraft()
          if ((entrance.value === 'sales' && !access.sales) || (entrance.value === 'admin' && !access.admin)) {
            error.value = entrance.value === 'admin' ? '此帳號沒有後台權限，請聯絡管理者。' : '此帳號沒有業務權限，請聯絡管理者。'
            acceptCredential = true
            return
          }
          allowedSales.value = entrance.value === 'sales'
          allowedAdmin.value = entrance.value === 'admin'
          // Older backends may omit the new permission; omission never grants it.
          allowedDataSync.value = entrance.value === 'admin' && access.dataSync === true
          allowedRetention.value = entrance.value === 'admin' && access.retention === true
          tab.value = entrance.value
          verifiedAccountKey = access.accountKey
          if (entrance.value === 'sales' && savedDraft) {
            resumeDraft.value = savedDraft.snapshot
            savedDraft = null
            clearTimeout(savedDraftTimer)
            savedDraftTimer = null
          }
        } catch {
          if (current === generation) { error.value = '登入服務暫時無法使用，請稍後再試。'; acceptCredential = true }
          return
        } finally {
          if (current === generation) {
            authorizing.value = false
            nextTick(() => { if (current === generation) resizeGoogleButton() })
          }
        }
      }
      session.generation++
      session.token = response.credential
      signedIn.value = true
      acceptCredential = false
      error.value = ''
      if (allowedDataSync.value) void dataSyncRequest(false)
    } })
    ready.value = true
    if (salesPreview) {
      googleButtonWidth = 0
      resizeGoogleButton()
    } else {
      gis.renderButton(gisButton.value, { theme: 'outline', size: 'large' })
    }
  } catch {
    if (current === generation) {
      ready.value = false
      error.value = '無法載入 Google 登入功能，請稍後再試。'
    }
  } finally {
    loading.value = false
    if (current !== generation && salesPreview && !signedIn.value) nextTick(prepareSignIn)
  }
}

onMounted(() => {
  window.addEventListener('pagehide', loginPageHide)
  window.addEventListener('pageshow', loginPageShow)
  window.addEventListener('resize', resizeGoogleButton)
  if (salesPreview) nextTick(prepareSignIn)
})
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', loginPageHide)
  window.removeEventListener('pageshow', loginPageShow)
  window.removeEventListener('resize', resizeGoogleButton)
  discardSavedDraft()
})

function openLine() {
  if (authorizing.value) return
  const warnings = []
  if (savedDraft) warnings.push('未送草稿暫存在此頁，離開後將清除。')
  if (orderWarning.value) warnings.push('訂單結果無法確認，原訂單可能已成立；請先確認。')
  if (warnings.length && !globalThis.confirm(warnings.join('\n'))) return
  location.assign('/line?lineLogin=1')
}
function switchEntrance(value) {
  generation++
  controller.abort()
  controller = new AbortController()
  acceptCredential = false
  authorizing.value = false
  ready.value = false
  entrance.value = value
  error.value = ''
  if (gisButton.value) gisButton.value.replaceChildren()
  nextTick(prepareSignIn)
}

async function getAdmin(path, method = 'GET', body = undefined) {
  if (!session.token || !apiOrigin) return null
  const current = generation
  const isRead = path === '/api/admin/orders'
  const isWarning = path === '/api/admin/catalog-warnings'
  const isPreview = path === '/api/admin/clear/preview'
  const currentOperation = isRead ? ++readOperation : isWarning ? ++warningOperation : isPreview ? ++previewOperation : ++exportOperation
  const isCurrent = () => current === generation && currentOperation === (isRead ? readOperation : isWarning ? warningOperation : isPreview ? previewOperation : exportOperation)
  try {
    const response = await fetch(`${apiOrigin}${path}`, {
      method, headers: { Authorization: `Bearer ${session.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (!isCurrent()) return null
    if (response.status === 401) { salesAuthExpired(); return null }
    if (response.status === 403) { readOperation++; warningOperation++; previewOperation++; rows.value = []; ordersLoaded.value = false; orderSnapshotToken.value = null; ordersQueriedAt.value = null; duplicateBillNos.value = null; warningGroups.value = null; sourceWarnings.value = null; clearPreview.value = null; clearToken.value = null; clearDetails.value = null; error.value = '此帳號沒有執行這項操作的權限。'; return null }
    if (path === '/api/admin/export' && response.status === 409) { error.value = '查詢結果已失效，請重新查詢後再匯出。'; return null }
    if (isPreview && response.status === 503) {
      const rejected = await response.clone().json().catch(() => null)
      if (!isCurrent()) return null
      if (rejected?.error === 'clear_maintenance') { cancelClear(); clearMessage.value = clearMaintenanceMessage; return null }
    }
    if (isPreview && !response.ok) { error.value = '無法確認清除範圍，請重新整理並人工查核。'; return null }
    if (!response.ok) { error.value = '服務目前無法處理此操作，請稍後再試。'; return null }
    return { response, isCurrent }
  } catch {
    if (isCurrent()) error.value = isPreview ? '無法確認清除範圍，請重新整理並人工查核。' : '無法連接服務，請稍後再試。'
    return null
  }
}

async function recoveryRequest(confirmRecovery = false) {
  if (!signedIn.value || !allowedAdmin.value || !allowedDataSync.value || !session.token || !apiOrigin || recoveryBusy.value) return
  const snapshot = recoveryState.value
  if (confirmRecovery && (!snapshot || !snapshot.attempt || !snapshot.activeRevision ||
      !['running', 'unknown'].includes(snapshot.status) ||
      !globalThis.confirm('確認撤銷這次同步的發布資格？既有資料將保留，結果仍需核對。'))) return
  const current = generation
  recoveryBusy.value = true
  recoveryState.value = null
  recoveryMessage.value = ''
  try {
    const response = await fetch(`${apiOrigin}/api/admin/data/sync/recovery`, {
      method: confirmRecovery ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${session.token}`, ...(confirmRecovery ? { 'Content-Type': 'application/json' } : {}) },
      ...(confirmRecovery ? { body: JSON.stringify({ confirmed: true, attempt: snapshot.attempt, epoch: snapshot.epoch, activeRevision: snapshot.activeRevision }) } : {}),
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (current !== generation) return
    if (response.status === 401) { salesAuthExpired(); return }
    if (response.status === 403) { allowedDataSync.value = false; throw new Error('forbidden') }
    if (!response.ok) throw new Error('unavailable')
    const data = await response.json()
    if (current !== generation) return
    if (!['success', 'failed', 'running', 'never', 'unknown'].includes(data?.status) ||
        !(data.attempt === null || uuid4.test(data.attempt)) || !(data.activeRevision === null || uuid4.test(data.activeRevision)) ||
        !Number.isSafeInteger(data.epoch) || data.epoch < 0 ||
        !(data.lastSuccessAt === null || (typeof data.lastSuccessAt === 'string' && !Number.isNaN(Date.parse(data.lastSuccessAt))))) throw new Error('invalid')
    recoveryState.value = data
    if (confirmRecovery) recoveryMessage.value = '已撤銷該次同步資格；同步結果仍需核對。'
  } catch {
    if (current === generation) recoveryMessage.value = confirmRecovery ? '恢復結果未確認，請重新查看狀態並人工核對。' : '無法取得恢復狀態，請稍後再試。'
  } finally { if (current === generation) recoveryBusy.value = false }
}

async function dataSyncRequest(start) {
  if (!signedIn.value || !allowedAdmin.value || !allowedDataSync.value || !session.token || !apiOrigin || dataSyncBusy.value) return
  const current = generation
  dataSyncBusy.value = true
  dataSyncMessage.value = ''
  dataSyncStatus.value = null
  try {
    const response = await fetch(`${apiOrigin}/api/admin/data/sync${start ? '' : '/status'}`, {
      method: start ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.token}` },
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (current !== generation) return
    if (response.status === 401) { salesAuthExpired(); return }
    if (response.status === 403) {
      allowedDataSync.value = false
      error.value = '此帳號沒有同步資料的權限。'
      return
    }
    if (!response.ok) throw new Error('unavailable')
    const data = await response.json()
    if (current !== generation) return
    if (!['success', 'failed', 'running', 'never', 'unknown'].includes(data?.status) ||
        (data.lastSuccessAt !== null && (typeof data.lastSuccessAt !== 'string' || Number.isNaN(Date.parse(data.lastSuccessAt))))) throw new Error('invalid response')
    dataSyncStatus.value = data.status
    dataSyncLastSuccessAt.value = data.lastSuccessAt
  } catch {
    if (current === generation) dataSyncMessage.value = start ? '同步結果未確認，請通知後台人員核對。' : '無法取得同步狀態，請稍後再試。'
  } finally {
    if (current === generation) dataSyncBusy.value = false
  }
}

function validRetentionStatus(data) {
  const markerFields = ['pendingDeletions', 'deletionHistoryVerified', 'deletionHistoryReason']
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).filter(key => !markerFields.includes(key)).sort().join(',') !== 'autoEnabled,autoReason,canRun,clearBlocked,clearedOrders,cutoff,lastRunAt,reason,retainedUncertain,serverTime,status,timezone' ||
      !['never', 'success', 'not_started', 'unknown', 'running'].includes(data.status) ||
      !['autoEnabled', 'canRun', 'clearBlocked'].every(key => typeof data[key] === 'boolean') ||
      ![null, 'outside_window', 'unknown', 'busy', 'safety_unavailable', 'retained_uncertain', 'baseline_unverified', 'pending_deletion', 'marker_unavailable'].includes(data.reason) ||
      ![null, 'safety_unavailable', 'unknown', 'baseline_unverified', 'pending_deletion', 'marker_unavailable'].includes(data.autoReason) || data.timezone !== 'Asia/Taipei' ||
      typeof data.serverTime !== 'string' || Number.isNaN(Date.parse(data.serverTime)) || typeof data.cutoff !== 'string' || !/^\d{8}$/.test(data.cutoff) ||
      !(data.lastRunAt === null || (typeof data.lastRunAt === 'string' && !Number.isNaN(Date.parse(data.lastRunAt)))) ||
      !(data.clearedOrders === null || (Number.isSafeInteger(data.clearedOrders) && data.clearedOrders >= 0)) ||
      !Number.isSafeInteger(data.retainedUncertain) || data.retainedUncertain < 0 ||
      (data.status === 'success' && data.clearedOrders === null)) return false
  if (!markerFields.some(key => Object.hasOwn(data, key))) return true
  return markerFields.every(key => Object.hasOwn(data, key)) && typeof data.deletionHistoryVerified === 'boolean' &&
    (data.deletionHistoryReason === null || typeof data.deletionHistoryReason === 'string') &&
    Array.isArray(data.pendingDeletions) && data.pendingDeletions.every(item => item &&
      Object.keys(item).sort().join(',') === 'kind,metadataId,operationId,startedAt' &&
      Number.isSafeInteger(item.metadataId) && item.metadataId > 0 && typeof item.operationId === 'string' && uuid4.test(item.operationId) &&
      ['selected_clear', 'retention'].includes(item.kind) && typeof item.startedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(item.startedAt) && !Number.isNaN(Date.parse(item.startedAt))) &&
    new Set(data.pendingDeletions.map(item => item.metadataId)).size === data.pendingDeletions.length &&
    new Set(data.pendingDeletions.map(item => item.operationId)).size === data.pendingDeletions.length
}

async function retentionRequest(start = false) {
  if (!signedIn.value || !allowedAdmin.value || !allowedRetention.value || !session.token || !apiOrigin || retentionBusy.value) return
  if (start && (!canRunRetention.value ||
      !globalThis.confirm('僅限已安排的安全維護時段。確認已核對先前清除結果及無未結副作用，目前無其他清除活動，再由伺服器重新讀取並清理到期資料？此確認不會解除已知未結狀態。'))) return
  const current = generation
  retentionBusy.value = true
  retentionMessage.value = ''
  if (start) {
    try { sessionStorage.setItem(retentionPendingKey, 'pending'); retentionUncertain.value = true }
    catch { retentionBusy.value = false; retentionMessage.value = '無法保存待查狀態，未送出到期清理。'; return }
    previewOperation++; clearPreview.value = null; cancelClear()
  }
  retentionState.value = null
  try {
    const response = await fetch(`${apiOrigin}/api/admin/retention/${start ? 'run' : 'status'}`, {
      method: start ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.token}`, ...(start ? { 'Content-Type': 'application/json' } : {}) },
      ...(start ? { body: JSON.stringify({ confirmed: true }) } : {}),
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (current !== generation) return
    if (response.status === 401 || response.status === 403) {
      if (start) { sessionStorage.removeItem(retentionPendingKey); retentionUncertain.value = false }
      if (response.status === 401) salesAuthExpired()
      else { allowedRetention.value = false; error.value = '此帳號沒有到期清理的權限。' }
      return
    }
    if (!response.ok) throw new Error('unavailable')
    const data = await response.json()
    if (current !== generation) return
    if (!validRetentionStatus(data)) throw new Error('invalid response')
    retentionState.value = data
    if (data.status === 'unknown' && (start || !data.pendingDeletions?.length)) {
      retentionUncertain.value = true
      try { sessionStorage.setItem(retentionPendingKey, 'pending') } catch { /* retain the current-page block */ }
    }
    if (start && ['success', 'not_started'].includes(data.status)) {
      sessionStorage.removeItem(retentionPendingKey); retentionUncertain.value = false
    }
  } catch {
    if (current === generation) retentionMessage.value = start ? '到期清理結果未確認，請先人工查核，不要再次清理；後端工作可能仍在進行。' : '無法取得到期清理安全狀態，暫不能補跑；請通知管理者核對。'
  } finally { if (current === generation) retentionBusy.value = false }
}

async function recoverRetention(item) {
  if (!signedIn.value || !allowedAdmin.value || !allowedRetention.value || !session.token || !apiOrigin || retentionBusy.value || clearConfirming.value ||
      retentionState.value?.status === 'running' || !retentionState.value?.pendingDeletions?.some(pending => pending.metadataId === item.metadataId && pending.operationId === item.operationId) ||
      !globalThis.confirm(`確認已核實操作 ${item.operationId} 的清除結果及延遲作用均已結束，沒有未結副作用？只解除這一次待查紀錄，不會重新執行清除，也不會解除其他操作或送單的未知狀態。`)) return
  const current = generation
  retentionBusy.value = true
  retentionMessage.value = ''
  try {
    const response = await fetch(`${apiOrigin}/api/admin/retention/recovery`, {
      method: 'POST', headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true, metadataId: item.metadataId, operationId: item.operationId }),
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (current !== generation) return
    if (response.status === 401) { salesAuthExpired(); return }
    if (response.status === 403) { allowedRetention.value = false; error.value = '此帳號沒有到期清理的權限。'; return }
    const data = await response.json()
    if (current !== generation) return
    if (response.status === 409 && data?.error === 'recovery_busy') {
      retentionState.value = null
      retentionMessage.value = '清除操作仍在進行，不能解除待查；請先核實並稍後手動查看狀態。'
      return
    }
    if (!response.ok || !data || Object.keys(data).sort().join(',') !== 'metadataId,operationId,retentionStatus,status' ||
        data.status !== 'recovered' || data.metadataId !== item.metadataId || data.operationId !== item.operationId ||
        !validRetentionStatus(data.retentionStatus) || !Array.isArray(data.retentionStatus.pendingDeletions) ||
        data.retentionStatus.pendingDeletions.some(pending => pending.metadataId === item.metadataId || pending.operationId === item.operationId)) throw new Error('unconfirmed')
    retentionState.value = data.retentionStatus
    // The old browser flag has no operation identity. Exact server recovery
    // cannot establish that this unrelated, generic uncertainty is resolved.
    retentionMessage.value = '已確認解除這次操作的待查紀錄，未重新執行清除；其他操作及未對應此操作的分頁待查紀錄仍須分別核實。'
  } catch {
    if (current === generation) {
      retentionState.value = null
      retentionMessage.value = '解除結果未確認，待查狀態仍保留；請重新查看並人工核實，不要連續重送。'
    }
  } finally { if (current === generation) retentionBusy.value = false }
}

async function previewClear() {
  if (clearPending.value || clearConfirming.value || retentionBlocksClear.value) return
  error.value = ''; clearMessage.value = ''; clearPreview.value = null; clearToken.value = null; clearDetails.value = null; clearSelection.value = []; confirmScope.value = null
  const selected = isolatedClear ? clearRequestId.value.trim() : null
  if (isolatedClear && !uuid4.test(selected)) { error.value = '請輸入有效的訂單 requestId。'; return }
  const batchReference = !isolatedClear ? exportReference.value : null
  const result = await getAdmin('/api/admin/clear/preview', 'POST', isolatedClear ? { requestIds: [selected] } : batchReference ? { exportReference: batchReference } : undefined)
  if (!result) return
  try {
    const data = await result.response.json()
    if (!result.isCurrent()) return
    if (!Number.isSafeInteger(data?.orderCount) || data.orderCount < 0 || !Array.isArray(data.orders) || data.orders.length !== data.orderCount ||
      !data.orders.every(order => order && typeof order.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(order.requestId) && typeof order.billNo === 'string' && /^[0-9]{13}$/.test(order.billNo)) ||
      new Set(data.orders.map(order => order.requestId)).size !== data.orders.length || new Set(data.orders.map(order => order.billNo)).size !== data.orders.length ||
      (isolatedClear && (data.orders.length !== 1 || data.orders[0].requestId !== selected))) throw new Error('Invalid preview')
    if (batchReference && data.token === undefined) throw new Error('Missing batch confirmation token')
    if (data.token !== undefined) {
      if (typeof data.token !== 'string' || !uuid4.test(data.token) || data.orderCount < 1 ||
          !Number.isSafeInteger(data.rowCount) || data.rowCount < data.orderCount || !Array.isArray(data.rows) || data.rows.length !== data.rowCount ||
          !data.rows.every(row => row && typeof row === 'object' && columns.every(column => column === 'Quantity' ? Number.isSafeInteger(row[column]) && row[column] > 0 : typeof row[column] === 'string' && !!row[column]) &&
            data.orders.some(order => order.requestId === row.requestId && order.billNo === row.BillNo)) ||
          !data.orders.every(order => data.rows.some(row => row.requestId === order.requestId))) throw new Error('Invalid controlled preview')
      if (isolatedClear || batchReference) {
        clearToken.value = data.token
        clearDetails.value = data.rows
        confirmScope.value = data.orders
        if (batchReference) exportReference.value = null
        await nextTick()
        if (!result.isCurrent()) return
        if (!clearDialog.value) throw new Error('Dialog unavailable')
        clearDialog.value.showModal()
      }
    }
    clearPreview.value = batchReference ? null : data.orders
    if (!isolatedClear && !batchReference) clearSelection.value = data.orders.map(order => order.requestId)
  } catch { if (result.isCurrent()) { cancelClear(); error.value = '無法確認清除範圍，請重新整理並人工查核。' } }
}

async function prepareSelectedClear(all = false) {
  if (isolatedClear || !clearPreview.value || clearPending.value || clearConfirming.value || selectionLoading.value || retentionBlocksClear.value) return
  const selected = all ? clearPreview.value : clearPreview.value.filter(order => clearSelection.value.includes(order.requestId))
  if (!selected.length) return
  const frozen = selected.map(order => ({ ...order }))
  if (all) clearSelection.value = frozen.map(order => order.requestId)
  error.value = ''; clearMessage.value = ''; clearToken.value = null; clearDetails.value = null; confirmScope.value = null
  selectionLoading.value = true
  const current = generation
  let isCurrent = () => current === generation
  try {
    const result = await getAdmin('/api/admin/clear/preview', 'POST', { requestIds: frozen.map(order => order.requestId) })
    if (!result) return
    isCurrent = result.isCurrent
    const data = await result.response.json()
    if (!result.isCurrent()) return
    if (data?.token === undefined) { clearMessage.value = '清除功能尚未開放。'; return }
    if (!Array.isArray(data?.orders) || data.orderCount !== frozen.length || data.orders.length !== frozen.length ||
        new Set(data.orders.map(order => order?.requestId)).size !== frozen.length ||
        !frozen.every(order => data.orders.some(actual => actual?.requestId === order.requestId && actual?.billNo === order.billNo)) ||
        typeof data.token !== 'string' || !uuid4.test(data.token) ||
        !Number.isSafeInteger(data.rowCount) || data.rowCount < frozen.length || !Array.isArray(data.rows) || data.rows.length !== data.rowCount ||
        !data.rows.every(row => row && typeof row === 'object' && columns.every(column => column === 'Quantity' ? Number.isSafeInteger(row[column]) && row[column] > 0 : typeof row[column] === 'string' && !!row[column]) &&
          frozen.some(order => order.requestId === row.requestId && order.billNo === row.BillNo)) ||
        !frozen.every(order => data.rows.some(row => row.requestId === order.requestId))) throw new Error('Invalid selected scope')
    clearToken.value = data.token
    clearDetails.value = data.rows
    confirmScope.value = frozen
    await nextTick()
    if (!result.isCurrent()) return
    if (!clearDialog.value) throw new Error('Dialog unavailable')
    clearDialog.value.showModal()
  } catch { if (isCurrent()) { cancelClear(); error.value = '無法確認所選清除範圍，請重新載入並人工查核。' } }
  finally { selectionLoading.value = false }
}

function cancelClear() {
  clearToken.value = null; clearDetails.value = null; confirmScope.value = null
}

function changeClearRequestId() {
  previewOperation++
  clearPreview.value = null; clearToken.value = null; clearDetails.value = null; confirmScope.value = null; clearMessage.value = ''; error.value = ''
}

async function confirmClear() {
  if (!session.token || !clearToken.value || !confirmScope.value?.length || !clearDetails.value?.length || clearPending.value || clearConfirming.value || retentionBlocksClear.value) return
  try { sessionStorage.setItem(clearPendingKey, 'pending') } catch {
    clearToken.value = null; clearPreview.value = null; clearDetails.value = null
    clearMessage.value = '無法保存待查狀態，未送出清除。'; return
  }
  clearPending.value = true
  clearConfirming.value = true
  const token = clearToken.value
  exportReference.value = null
  const expected = confirmScope.value.map(order => ({ requestId: order.requestId, billNo: order.billNo }))
  const current = generation
  clearToken.value = null
  clearPreview.value = null
  clearDetails.value = null
  confirmScope.value = null
  readOperation++
  exportOperation++
  rows.value = []; ordersLoaded.value = false; orderSnapshotToken.value = null; ordersQueriedAt.value = null; duplicateBillNos.value = null
  clearMessage.value = ''
  let timer
  try {
    const request = fetch(`${apiOrigin}/api/admin/clear/confirm`, {
      method: 'POST', headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }), credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    }).then(async response => ({ response, data: await response.json() }))
    const { response, data } = await Promise.race([request, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 120000) })])
    if (current !== generation) throw new Error('session changed')
    if (response.status === 409 && data?.error === 'stale_clear_preview') {
      sessionStorage.removeItem(clearPendingKey); clearPending.value = false
      clearMessage.value = '清除範圍已變更，本次未清除；請重新預覽並人工查核。'; return
    }
    if (response.status === 503 && data?.error === 'clear_maintenance') {
      sessionStorage.removeItem(clearPendingKey); clearPending.value = false
      clearMessage.value = clearMaintenanceMessage; return
    }
    if (!response.ok || data?.clearedOrders !== expected.length || !Array.isArray(data.clearedOrderDetails) || data.clearedOrderDetails.length !== expected.length ||
      new Set(data.clearedOrderDetails.map(order => order?.requestId)).size !== expected.length ||
      !expected.every(order => data.clearedOrderDetails.some(actual => actual?.requestId === order.requestId && actual?.billNo === order.billNo))) throw new Error('unconfirmed')
    sessionStorage.removeItem(clearPendingKey); clearPending.value = false
    clearMessage.value = `已確認清除 ${expected.length} 張訂單。請重新查詢清單。`
  } catch {
    clearMessage.value = '清除結果未確認，請先人工查核，不要再次清除；後端工作可能仍在進行。'
  } finally { clearTimeout(timer); clearConfirming.value = false }
}

function acknowledgeClearReview() {
  if (clearConfirming.value) return
  try { sessionStorage.removeItem(clearPendingKey); clearPending.value = false; clearMessage.value = '' }
  catch { clearMessage.value = '無法移除本機待查狀態，請人工處理。' }
}

async function identifyForLocalPolicy() {
  localSubject.value = ''
  const result = await getAdmin('/api/w2/identity')
  if (!result) return
  try {
    const data = await result.response.json()
    if (result.isCurrent() && typeof data?.sub === 'string' && data.sub) localSubject.value = data.sub
  } catch { if (result.isCurrent()) error.value = '無法確認帳號識別碼。' }
}

async function readOrders() {
  if (clearConfirming.value) return
  error.value = ''
  previewOperation++; clearPreview.value = null; clearSelection.value = []; cancelClear()
  exportOperation++
  rows.value = []; ordersLoaded.value = false; orderSnapshotToken.value = null; ordersQueriedAt.value = null; duplicateBillNos.value = null
  const result = await getAdmin('/api/admin/orders')
  if (!result) return
  try {
    const data = await result.response.json()
    if (!result.isCurrent()) return
    if (!Array.isArray(data?.rows) || data.orderCount !== null || !uuid4.test(data.snapshotToken) || typeof data.queriedAt !== 'string' || Number.isNaN(Date.parse(data.queriedAt)) || !data.rows.every(row => row && typeof row === 'object' && columns.every(column => column === 'Quantity' ? Number.isInteger(row[column]) && row[column] > 0 : typeof row[column] === 'string'))) throw new Error('Invalid response')
    rows.value = data.rows
    orderSnapshotToken.value = data.snapshotToken
    ordersQueriedAt.value = data.queriedAt
    const duplicates = data.duplicateBillNos
    duplicateBillNos.value = Array.isArray(duplicates) && duplicates.every(number => typeof number === 'string' && /^[0-9]{13}$/.test(number)) && new Set(duplicates).size === duplicates.length ? duplicates : null
    ordersLoaded.value = true
  } catch { if (result.isCurrent()) error.value = '服務回應格式不正確，請稍後再試。' }
}

async function readWarnings() {
  error.value = ''; warningGroups.value = null; sourceWarnings.value = null
  const result = await getAdmin('/api/admin/catalog-warnings')
  if (!result) return
  try {
    const data = await result.response.json()
    if (!result.isCurrent()) return
    if (!Array.isArray(data?.groups) || !data.groups.every(group => group && typeof group.name === 'string' && typeof group.barcode === 'string' && typeof group.barcodeMissing === 'boolean' && Array.isArray(group.productIds) && group.productIds.length >= 2 && group.productIds.every(id => typeof id === 'string'))) throw new Error('Invalid response')
    if (data.sourceWarnings !== undefined && (!data.sourceWarnings ||
      Object.keys(data.sourceWarnings).sort().join(',') !== 'invalidPolicyBindings,unavailableCustomers' ||
      !Object.values(data.sourceWarnings).every(count => Number.isSafeInteger(count) && count >= 0 && count <= 1000000))) throw new Error('Invalid response')
    warningGroups.value = data.groups
    sourceWarnings.value = data.sourceWarnings || null
  } catch { if (result.isCurrent()) error.value = '服務回應格式不正確，請稍後再試。' }
}

async function exportOrders() {
  if (clearPending.value || clearConfirming.value) return
  error.value = ''
  previewOperation++
  exportReference.value = null
  clearPreview.value = null; clearToken.value = null; clearDetails.value = null
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date())
  const timestamp = ['year', 'month', 'day', 'hour', 'minute'].map(part => parts.find(item => item.type === part).value).join('')
  let token = orderSnapshotToken.value
  if (!token) {
    // Export-only users may create an export-authorized snapshot without read permission.
    const prepared = await getAdmin('/api/admin/export/snapshot', 'POST', {})
    if (!prepared) return
    try {
      const data = await prepared.response.json()
      if (!prepared.isCurrent()) return
      if (!uuid4.test(data.snapshotToken) || typeof data.queriedAt !== 'string' || Number.isNaN(Date.parse(data.queriedAt))) throw new Error('Invalid snapshot')
      token = data.snapshotToken
      ordersQueriedAt.value = data.queriedAt
    } catch { if (prepared.isCurrent()) error.value = '無法準備匯出資料，請稍後再試。'; return }
  }
  const result = await getAdmin('/api/admin/export', 'POST', { snapshotToken: token })
  if (!result) return
  try {
    if (!result.response.headers.get('content-type')?.startsWith('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) throw new Error('Invalid response')
    const blob = await result.response.blob()
    if (!result.isCurrent()) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a'); link.href = url; link.download = `orders_${timestamp}.xlsx`; link.click()
    URL.revokeObjectURL(url)
    const reference = result.response.headers.get('X-Order-Export-Reference')
    if (reference && uuid4.test(reference)) exportReference.value = reference
  } catch { if (result.isCurrent()) error.value = '下載內容格式不正確，請稍後再試。' }
}
</script>

<template>
  <LoginHome v-if="salesPreview && !signedIn" :admin-mode="entrance === 'admin'" :line-disabled="authorizing" :message="[orderWarning, error].filter(Boolean).join(' ')" @line="openLine" @admin="switchEntrance('admin')" @back="switchEntrance('sales')">
    <template #google>
      <div v-if="configured" v-show="!authorizing" ref="gisButton" aria-label="使用 Google 登入"></div>
      <p v-else class="empty">登入或服務尚未設定，請洽管理者。</p>
      <p v-if="authorizing" role="status">正在確認 Google 帳號權限，請稍候。</p>
    </template>
  </LoginHome>
  <div v-else class="shell">
    <header class="topbar"><div><p class="eyebrow">PO SYSTEM</p><h1>訂單工作台</h1></div></header>
    <main>
      <div class="disclaimer">{{ isolatedClear ? '此介面僅供另行授權的 W1 隔離測試；預覽不會清除，確認後才會執行清除。' : clearToken ? '此介面仍在開發，正式資料、權限及實際環境尚未驗證；請確認所選訂單與清除範圍。' : '此介面仍在開發，正式資料、權限及實際環境尚未驗證。' }}</div>
      <div v-if="salesPreview" class="line-status">已使用 Google 登入 <button class="secondary" @click="signOut">登出</button></div>
      <p v-if="orderWarning" class="error" role="alert">{{ orderWarning }} <button class="secondary" @click="orderWarning = ''">我已知悉</button></p>
      <nav class="tabs" aria-label="功能"><button v-if="!salesPreview || allowedSales" :class="{ active: tab === 'sales' }" @click="tab = 'sales'">業務下單</button><button v-if="!salesPreview || allowedAdmin" :class="{ active: tab === 'admin' }" @click="tab = 'admin'">訂單管理</button></nav>
      <section v-if="!salesPreview" v-show="tab === 'admin'" class="panel">
        <h2>{{ salesPreview ? 'Google 登入' : '管理登入' }}</h2>
        <p v-if="!configured" class="empty">登入或服務尚未設定，請洽管理者。</p>
        <template v-else>
          <p v-if="!signedIn" class="empty">請以個人 Google 帳號登入；每項操作的權限由服務端確認。</p>
          <p v-else class="empty">已取得登入憑證；各項操作仍由服務端確認權限。</p>
          <button v-if="!signedIn && !ready" class="secondary" :disabled="loading" @click="prepareSignIn">準備 Google 登入</button>
          <div v-show="!signedIn" ref="gisButton"></div>
          <button v-if="signedIn" class="secondary" @click="signOut">登出</button>
          <template v-if="w2Local && signedIn"><button class="secondary" @click="identifyForLocalPolicy">確認測試帳號識別碼</button><p v-if="localSubject">測試帳號識別碼：{{ localSubject }}</p></template>
        </template>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </section>
      <p v-if="salesPreview && error" class="error" role="alert">{{ error }}</p>
      <div v-if="!salesPreview || allowedSales" v-show="tab === 'sales'"><Sales ref="sales" :preview-auth="salesPreview" :auth-session="session" :resume-draft="resumeDraft" @resume-consumed="resumeDraft = null" @auth-expired="salesAuthExpired" /></div>
      <div v-if="!salesPreview || allowedAdmin" v-show="tab === 'admin'">
      <p v-if="signedIn && !apiOrigin" class="empty">管理服務尚未設定，請洽管理者。</p>
      <section v-if="signedIn && apiOrigin" class="panel sheet-panel">
        <h2>訂單查詢與匯出</h2>
        <div class="actions admin-actions"><button class="secondary" :disabled="clearConfirming" @click="readOrders">查詢訂單</button><button class="secondary" :disabled="clearPending || clearConfirming" @click="exportOrders">下載 Excel</button></div>
        <p v-if="ordersQueriedAt">資料查詢時間：{{ new Date(ordersQueriedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) }}</p>
        <p v-if="ordersLoaded">明細 {{ rows.length }} 筆；訂單數無法由目前資料確認。</p>
        <template v-if="ordersLoaded"><p v-if="duplicateBillNos === null" role="status">重號狀態無法確認，請人工查核。</p><p v-else-if="duplicateBillNos.length" class="error" role="alert">可能重號，請助理人工確認：{{ duplicateBillNos.join('、') }}。</p><p v-else role="status">本次查詢未發現不同訂單使用相同單號。</p></template>
        <div class="table-wrap"><table><thead><tr><th v-for="column in columns" :key="column">{{ column }}</th></tr></thead><tbody><tr v-for="(row, index) in rows" :key="index"><td v-for="column in columns" :key="column">{{ row[column] }}</td></tr></tbody></table></div>
      </section>
      <section v-if="signedIn && apiOrigin" class="panel" aria-labelledby="clear-heading">
        <h2 id="clear-heading">清除範圍預覽</h2>
        <p>{{ clearMaintenanceMessage }}</p>
        <p v-if="isolatedClear">此操作僅限另行授權的 W1 隔離測試。預覽不會清除資料；確認後才會執行清除，資料變動時將拒絕。</p>
        <p v-else>載入清單後可選擇本次範圍；預覽不會清除資料，確認後才會執行清除。</p>
        <template v-if="isolatedClear"><label for="clear-request-id">隔離測試：輸入一筆訂單 requestId</label><input id="clear-request-id" v-model="clearRequestId" :disabled="clearPending || clearConfirming" autocomplete="off" spellcheck="false" @input="changeClearRequestId"></template>
        <button class="secondary" :disabled="clearPending || clearConfirming || selectionLoading || !!clearToken || retentionBlocksClear" @click="previewClear">{{ isolatedClear ? '預覽清除範圍' : '載入清除清單' }}</button>
        <template v-if="clearPreview !== null && !isolatedClear">
          <p role="status">已載入 {{ clearPreview.length }} 張訂單；已選 {{ clearSelection.length }} 張。</p>
          <button class="secondary" :disabled="selectionLoading || !!clearToken" @click="clearSelection = clearPreview.map(order => order.requestId)">全選</button>
          <button class="secondary" :disabled="selectionLoading || !!clearToken" @click="clearSelection = []">取消全選</button>
          <ul><li v-for="order in clearPreview" :key="order.requestId"><label><input v-model="clearSelection" type="checkbox" :value="order.requestId" :disabled="selectionLoading || !!clearToken"> 單號：{{ order.billNo }}；訂單識別：{{ order.requestId }}</label></li></ul>
          <button class="danger" :disabled="!clearSelection.length || selectionLoading || clearPending || clearConfirming || !!clearToken || retentionBlocksClear" @click="prepareSelectedClear(false)">清除已選</button>
          <button class="danger" :disabled="!clearPreview.length || selectionLoading || clearPending || clearConfirming || !!clearToken || retentionBlocksClear" @click="prepareSelectedClear(true)">全清</button>
        </template>
        <template v-if="clearPreview !== null && isolatedClear"><p role="status">本次預覽 {{ clearPreview.length }} 張訂單。</p><ul><li v-for="order in clearPreview" :key="order.requestId">單號：{{ order.billNo }}；訂單識別：{{ order.requestId }}</li></ul></template>
        <dialog v-if="clearToken" ref="clearDialog" aria-labelledby="clear-confirm-heading" @cancel.prevent="cancelClear"><h3 id="clear-confirm-heading">確認清除 {{ confirmScope.length }} 張訂單</h3><p>以下 {{ clearDetails.length }} 筆明細將一併清除：</p><ul><li v-for="order in confirmScope" :key="order.requestId">{{ order.billNo }}（{{ order.requestId }}）</li></ul><div class="table-wrap"><table><thead><tr><th v-for="column in columns" :key="column">{{ column }}</th><th>訂單識別</th></tr></thead><tbody><tr v-for="(row, index) in clearDetails" :key="index"><td v-for="column in columns" :key="column">{{ row[column] }}</td><td>{{ row.requestId }}</td></tr></tbody></table></div><button class="secondary" :disabled="clearConfirming" @click="cancelClear">取消</button><button class="danger" :disabled="clearConfirming" @click="confirmClear">確認清除</button></dialog>
        <div v-if="clearPending" class="pending" role="status"><p>清除結果待人工查核，請勿再次清除；後端工作可能仍在進行。此待查標記僅保存在目前瀏覽器分頁。</p><button class="secondary" :disabled="clearConfirming" @click="acknowledgeClearReview">已人工查核，移除本機待查標記</button></div>
        <p v-if="clearMessage" role="status">{{ clearMessage }}</p>
      </section>
      <section v-if="signedIn && apiOrigin" class="panel" aria-labelledby="warning-heading">
        <h2 id="warning-heading">商品主檔重複警示</h2>
        <p>查詢相同名稱及國際條碼（包含未填條碼）的不同商品。結果由服務端授權後提供，請後台人員處理；此處不會主動傳送通知。</p>
        <button class="secondary" @click="readWarnings">查詢商品警示</button>
        <p v-if="sourceWarnings && (sourceWarnings.unavailableCustomers || sourceWarnings.invalidPolicyBindings)" role="status">{{ sourceWarnings.unavailableCustomers }} 筆客戶因業務不存在而暫不可選；{{ sourceWarnings.invalidPolicyBindings }} 筆帳號業務綁定失效，已拒絕授權。請修正試算表後重新同步。</p>
        <p v-if="warningGroups && !warningGroups.length" role="status">目前未發現相同名稱及條碼的不同商品。</p>
        <ul v-else-if="warningGroups"><li v-for="group in warningGroups" :key="JSON.stringify([group.name, group.barcode])"><strong>{{ group.name }}</strong> · {{ group.barcodeMissing ? '無國際條碼' : group.barcode }}<br>商品 ID：{{ group.productIds.join('、') }}</li></ul>
      </section>
      <section v-if="signedIn && apiOrigin" class="panel sheet-panel" aria-labelledby="sheet-heading">
        <h2 id="sheet-heading">主檔編輯</h2>
        <p>開啟 Google 試算表後，能否查看或編輯由 Google 試算表的分享權限決定；此處登入不會增加試算表權限。</p>
        <a v-if="masterSheetUrl" class="secondary sheet-link" :href="masterSheetUrl" target="_blank" rel="noopener noreferrer">開啟主檔試算表（新分頁）</a>
        <p v-else class="sheet-unavailable">主檔入口尚未設定或設定無效，請洽管理者。</p>
      </section>
      <section v-if="signedIn && allowedAdmin && allowedDataSync && apiOrigin" class="panel" aria-labelledby="data-sync-heading">
        <h2 id="data-sync-heading">同步資料</h2>
        <p>將 Google Sheets 主檔及權限資料同步至 D1。</p>
        <button class="secondary" :disabled="dataSyncBusy || dataSyncStatus === 'running'" @click="dataSyncRequest(true)">{{ dataSyncBusy ? '同步處理中…' : '同步資料' }}</button>
        <button class="secondary" :disabled="dataSyncBusy" @click="dataSyncRequest(false)">查看同步狀態</button>
        <p v-if="dataSyncStatus" role="status">{{ { success: '同步成功', failed: '上次同步失敗', running: '同步處理中', never: '尚無同步紀錄', unknown: '同步結果未確認，請通知後台人員核對。' }[dataSyncStatus] }}</p>
        <p v-if="dataSyncLastSuccessAt">最後成功時間：{{ new Date(dataSyncLastSuccessAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) }}</p>
        <p v-if="dataSyncMessage" role="alert">{{ dataSyncMessage }}</p>
        <button class="secondary" :disabled="recoveryBusy" @click="recoveryRequest(false)">查看同步恢復狀態</button>
        <template v-if="recoveryState">
          <p>同步狀態：{{ { success: '成功', failed: '失敗', running: '處理中', never: '尚無紀錄', unknown: '結果未確認' }[recoveryState.status] }}；執行識別：{{ recoveryState.attempt || '無' }}；版本序號：{{ recoveryState.epoch }}；目前資料版本：{{ recoveryState.activeRevision || '無' }}</p>
          <p v-if="recoveryState.lastSuccessAt">最後成功時間：{{ new Date(recoveryState.lastSuccessAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) }}</p>
          <button v-if="recoveryState.attempt && recoveryState.activeRevision && ['running', 'unknown'].includes(recoveryState.status)" class="secondary" :disabled="recoveryBusy" @click="recoveryRequest(true)">恢復同步</button>
        </template>
        <p v-if="recoveryMessage" role="status">{{ recoveryMessage }}</p>
      </section>
      <section v-if="signedIn && allowedAdmin && allowedRetention && apiOrigin" class="panel" aria-labelledby="retention-heading">
        <h2 id="retention-heading">到期資料清理</h2>
        <p>通常等待每日台北時間 04:00 排程；未執行或遲到時，等待下一次安全排程。必要補跑僅限已安排、無其他清除的 04:00–04:30 維護時段，由伺服器重新核對及計算到期範圍。</p>
        <button class="secondary" :disabled="retentionBusy" @click="retentionRequest(false)">查看到期清理狀態</button>
        <button class="danger" :disabled="retentionBusy || !canRunRetention" @click="retentionRequest(true)">{{ retentionBusy ? '清理狀態處理中…' : '安全維護補跑' }}</button>
        <template v-if="retentionState">
          <p role="status">{{ { never: '目前程序尚無清理紀錄', success: `本次確認清理 ${retentionState.clearedOrders} 張到期訂單`, not_started: '本次未啟動清理', unknown: '清理結果未確認，禁止再次清理', running: '清理仍在進行，請勿重送' }[retentionState.status] }}。</p>
          <p>伺服器時間：{{ new Date(retentionState.serverTime).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) }}；到期截止日期：{{ retentionState.cutoff }}（含當日）。</p>
          <p v-if="retentionState.retainedUncertain" role="status">另有 {{ retentionState.retainedUncertain }} 張到期訂單因狀態未確認而保留，請人工查核；不代表已全部清除。</p>
          <p v-if="!retentionState.autoEnabled" role="status">自動清理暫不能啟用：{{ { unknown: '存在已知未結清除。', pending_deletion: '有未結清除待核實。', baseline_unverified: '清除保護的啟用核對尚未完成。', marker_unavailable: '未能確認未結清除狀態，請管理者核實。' }[retentionState.autoReason] || '缺少跨重啟可信的刪除安全資訊，請管理者先核對。' }}</p>
          <p v-if="retentionState.reason === 'outside_window'">目前不在合法補跑時段，請等待下一次安全凌晨排程。</p>
          <p v-if="retentionState.reason === 'safety_unavailable'">無法取得可信安全資訊，暫不能補跑。</p>
          <p v-if="retentionState.clearBlocked" role="status">一般清除目前暫停；維護結束或時間經過不會解除已知未結清除。</p>
          <template v-if="retentionState.pendingDeletions">
            <p>清除保護啟用核對：{{ retentionState.deletionHistoryVerified ? '已完成適用範圍核對' : '尚未完成，請通知管理者核對' }}；這不代表所有送單都沒有未知結果。</p>
            <p v-if="!retentionState.pendingDeletions.length" role="status">目前沒有已登記的未結清除；不代表既有分頁待查或其他送單已解除。</p>
            <ul v-else aria-label="未結清除操作">
              <li v-for="item in retentionState.pendingDeletions" :key="item.operationId">
                <p>{{ item.kind === 'selected_clear' ? '一般清除' : '到期清理' }}；開始時間：{{ new Date(item.startedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) }}；{{ retentionState.status === 'running' ? '仍在處理，不能解除' : '待人工核實' }}。</p>
                <p>操作識別：{{ item.operationId }}</p>
                <button class="secondary" :disabled="retentionBusy || clearConfirming || retentionState.status === 'running'" @click="recoverRetention(item)">已核實，解除此筆待查</button>
              </li>
            </ul>
          </template>
        </template>
        <p>狀態僅涵蓋已核對範圍的未結清除及可取得的紀錄，不能證明所有送單都沒有未知結果。請管理者透過可信狀態及官方日誌核實清除結果與延遲作用，確認無未結副作用後，才解除指定的一次待查；解除不會重跑刪除，也不能用重啟或時間經過代替核實。</p>
        <p v-if="retentionUncertain" role="alert">此分頁有到期清理待查紀錄，尚未對應至確切操作，已暫停後續清除；重新查詢或解除另一筆待查不會自動移除此紀錄，請另外核實。</p>
        <p v-if="retentionMessage" role="status">{{ retentionMessage }}</p>
      </section>
      </div>
    </main>
  </div>
</template>
