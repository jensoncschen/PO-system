import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

test('deployable modes reject disabled sales sign-in while local fixture modes keep their behavior', async () => {
  const previous = process.env.PO_SALES_PREVIEW_AUTH
  process.env.PO_SALES_PREVIEW_AUTH = 'false'
  try {
    for (const mode of ['production', 'admin-readonly', 'custom']) {
      await assert.rejects(createServer({ mode, logLevel: 'silent' }), /Sales sign-in cannot be disabled/)
    }
    for (const mode of ['fixture', 'w2-local-readonly', 'isolated-clear-local']) {
      const server = await createServer({ mode, logLevel: 'silent' })
      await server.close()
    }
  } finally {
    if (previous === undefined) delete process.env.PO_SALES_PREVIEW_AUTH
    else process.env.PO_SALES_PREVIEW_AUTH = previous
  }
})

test('production defaults to requiring sales sign-in before catalog access', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  delete process.env.PO_SALES_PREVIEW_AUTH
  Object.assign(process.env, { PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const calls = []
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'});e.appendChild(b)},disableAutoSelect(){}}}}` }))
    await page.route('https://preview-api.invalid/**', route => {
      const request = route.request()
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (request.url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      calls.push({ path: new URL(request.url()).pathname, authorization: request.headers().authorization })
      return route.fulfill({ headers, json: { boundPersonIds: [], products: [], salespeople: [], customers: [] } })
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    assert.equal(await page.getByRole('heading', { name: 'PO 訂單系統' }).isVisible(), true)
    assert.equal(await page.getByRole('button', { name: 'Synthetic GIS' }).isVisible(), true)
    assert.deepEqual(calls, [])
    const catalogResponse = page.waitForResponse(response => response.url().endsWith('/api/catalog'))
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await catalogResponse
    assert.deepEqual(calls, [{ path: '/api/catalog', authorization: 'Bearer synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature' }])
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('a late 401 POST after account change does not revoke the new session', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_SALES_PREVIEW_AUTH: 'true', PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  let releasePost
  const postGate = new Promise(resolve => { releasePost = resolve })
  try {
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'});e.appendChild(b)},disableAutoSelect(){}}}}` }))
    await page.route('https://preview-api.invalid/**', async route => {
      const request = route.request()
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (request.url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      if (request.url().endsWith('/api/catalog')) return route.fulfill({ headers, json: { boundPersonIds: [], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
      if (request.method() !== 'POST') throw new Error('unexpected lookup')
      await postGate
      return route.fulfill({ status: 401, headers, json: { error: 'unauthenticated' } }).catch(() => {})
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await page.locator('.product').first().waitFor()
    await page.locator('.order-fields select').nth(0).selectOption('001')
    await page.getByLabel('搜尋客戶名稱或編號').click()
    await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
    await page.locator('.order-fields input[type=date]').fill('2026-11-01')
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
    await page.getByLabel('測試商品 0001 訂購數量').fill('3')
    await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
    const post = page.waitForRequest(request => request.url().endsWith('/api/orders') && request.method() === 'POST')
    await page.getByRole('button', { name: '送出訂單' }).click()
    await post
    await page.getByRole('button', { name: '登出' }).click()
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await page.locator('.product').first().waitFor()
    const response = page.waitForResponse(response => response.url().endsWith('/api/orders'))
    releasePost()
    await response
    assert.equal(await page.getByRole('button', { name: '登出' }).isVisible(), true)
    assert.equal(await page.getByText('登入已失效，請重新登入。').count(), 0)
    assert.equal(await page.locator('.order-fields select').first().inputValue(), '')
  } finally {
    releasePost(); await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('sales authorization failures preserve evidence and restore the same account cart after expiry', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_SALES_PREVIEW_AUTH: 'true', PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const target of ['catalog', 'post']) for (const status of [401, 403]) {
      const page = await browser.newPage()
    page.setDefaultTimeout(8000)
      const calls = []
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'});e.appendChild(b)},disableAutoSelect(){}}}}` }))
      await page.route('https://preview-api.invalid/**', route => {
        const request = route.request()
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        if (request.url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
        const kind = request.url().endsWith('/api/catalog') ? 'catalog' : request.method() === 'POST' ? 'post' : 'lookup'
        calls.push(kind)
        if (kind === target) return route.fulfill({ status, headers, json: { error: status === 401 ? 'unauthenticated' : 'forbidden' } })
        if (kind === 'catalog') return route.fulfill({ headers, json: { boundPersonIds: [], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
        return route.fulfill({ headers, json: { status: 'unknown' } })
      })
      try {
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
        await page.getByRole('button', { name: 'Synthetic GIS' }).click()
        if (target !== 'catalog') {
          await page.locator('.product').first().waitFor()
          await page.locator('.order-fields select').nth(0).selectOption('001')
          await page.getByLabel('搜尋客戶名稱或編號').click()
          await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
          await page.locator('.order-fields input[type=date]').fill('2026-11-01')
          await page.locator('.product input').first().check()
          await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
          await page.getByLabel('測試商品 0001 訂購數量').fill('3')
          await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
          await page.getByRole('button', { name: '送出訂單' }).click()
          if (status === 401) await page.getByText(/登入已失效，請使用同一帳號重新登入/).waitFor()
          else await page.getByText(/此帳號沒有送單權限/).waitFor()
          if (status === 401) assert.equal(await page.locator('.quantity-row').count(), 0)
          else assert.equal(await page.locator('.quantity-row input').first().inputValue(), '3')
          assert.equal(calls.filter(kind => kind === 'post').length, 1)
          assert.equal(calls.filter(kind => kind === 'lookup').length, 0)
        }
        if (status === 401) {
          await page.getByText(/登入已失效，請使用同一帳號重新登入/).waitFor()
          assert.equal(await page.getByRole('button', { name: '登出' }).count(), 0)
          if (target !== 'catalog') {
            await page.getByRole('button', { name: 'Synthetic GIS' }).click()
            await page.locator('.product').first().waitFor()
            assert.equal(await page.locator('.order-fields select').nth(0).inputValue(), '001')
            assert.equal(await page.locator('.product input').first().isChecked(), true)
          }
        } else {
          const message = target === 'catalog' ? '此帳號沒有讀取商品資料的權限' : '此帳號沒有送單權限'
          await page.getByText(new RegExp(message)).waitFor()
          assert.equal(await page.getByRole('button', { name: '登出' }).isVisible(), true)
        }
        assert.equal((await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes('synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'), false)
      } finally { await page.close() }
    }
  } finally {
    await browser.close()
    await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('preview requires transient GIS identity for catalog and orders and stops using it on sign-out', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, {
    PO_SALES_PREVIEW_AUTH: 'true',
    PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com',
    PO_ORDER_API_ORIGIN: 'https://preview-api.invalid',
    PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid',
  })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  const calls = []
  const intentIds = []
  let delayCatalog = false
  let releaseCatalog
  const catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  try {
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      contentType: 'application/javascript',
      body: `window.google = { accounts: { id: { initialize(config) { window.testCredential = config.callback }, renderButton(target) { const b = document.createElement('button'); b.textContent = 'Synthetic GIS'; b.onclick = () => window.testCredential({ credential: 'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature' }); target.appendChild(b) }, disableAutoSelect() {} } } }`,
    }))
    await page.route('https://preview-api.invalid/**', async route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (request.url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      calls.push({ path: new URL(request.url()).pathname, method: request.method(), authorization: request.headers().authorization })
      if (request.method() === 'POST') intentIds.push(request.postDataJSON().requestId)
      if (request.url().endsWith('/api/catalog')) {
        if (delayCatalog) await catalogGate
        return route.fulfill({ status: 200, headers, json: {
          boundPersonIds: [],
          products: [{ id: '0001', name: '測試商品' }],
          salespeople: [{ id: '001', name: '測試業務' }],
          customers: [{ id: '00001', name: '測試客戶', personId: '001' }],
        } }).catch(() => {})
      }
      if (request.method() === 'GET' && new URL(request.url()).pathname.startsWith('/api/orders/')) throw Error('unexpected lookup')
      return route.fulfill({ status: 500, headers, json: { error: 'unavailable' } })
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    assert.equal(await page.getByRole('heading', { name: 'PO 訂單系統' }).isVisible(), true)
    assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
    assert.deepEqual(calls, [])
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await page.getByRole('button', { name: '選擇商品' }).click()
    await page.locator('.product').first().waitFor()
    assert.deepEqual(calls, [{ path: '/api/catalog', method: 'GET', authorization: 'Bearer synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature' }])
    await page.locator('.order-fields select').nth(0).selectOption('001')
    await page.getByLabel('搜尋客戶名稱或編號').click()
    await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
    await page.locator('.order-fields input[type=date]').fill('2026-11-01')
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
    await page.getByLabel('測試商品 0001 訂購數量').fill('1')
    await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
    await page.getByRole('button', { name: '送出訂單' }).click()
    await page.getByText(/無法確認訂單是否成立，原訂單可能已成立/).waitFor()
    assert.deepEqual(calls[1], { path: '/api/orders', method: 'POST', authorization: 'Bearer synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature' })
    assert.equal(calls.length, 2)
    assert.equal(await page.getByText(/訂單未送出/).count(), 0)
    await page.getByRole('button', { name: '送出訂單' }).click()
    await page.getByText(/無法確認訂單是否成立，原訂單可能已成立/).waitFor()
    assert.equal(intentIds.length, 2)
    assert.notEqual(intentIds[0], intentIds[1])
    assert.equal(calls[2].path, '/api/orders')
    assert.equal(calls[2].authorization, 'Bearer synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature')
    assert.equal(await page.getByText(/訂單未送出/).count(), 0)
    await page.getByRole('button', { name: '登出' }).click()
    assert.equal(await page.getByRole('heading', { name: 'PO 訂單系統' }).isVisible(), true)
    assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
    assert.equal(await page.evaluate(() => sessionStorage.getItem('po-v1-sales-draft-v1-tab-draft')), null)
    assert.equal(await page.locator('.product').count(), 0)
    const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))
    assert.equal(stored.includes('synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'), false)
    assert.equal(calls.length, 3)
    delayCatalog = true
    const delayedRequest = page.waitForRequest(request => request.url().endsWith('/api/catalog') && request.method() === 'GET')
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await delayedRequest
    await page.getByRole('button', { name: '登出' }).click()
    const delayedResponse = page.waitForResponse(response => response.url().endsWith('/api/catalog'))
    releaseCatalog()
    await delayedResponse
    assert.equal(await page.locator('.product').count(), 0)
    assert.equal(calls.length, 4)
  } finally {
    releaseCatalog()
    await browser.close()
    await server.close()
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]
      else process.env[name] = previous[name]
    }
  }
})

test('preview with missing client ID stays closed; an invalid preview flag rejects configuration', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  process.env.PO_SALES_PREVIEW_AUTH = 'true'
  process.env.PO_ORDER_API_ORIGIN = 'https://preview-api.invalid'
  delete process.env.PO_GOOGLE_CLIENT_ID
  let server
  let browser
  try {
    server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
    browser = await chromium.launch({ executablePath: browserPath, headless: true })
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const requests = []
    page.on('request', request => { if (request.url().startsWith('https://')) requests.push(request.url()) })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    assert.equal(await page.getByText('登入或服務尚未設定，請洽管理者。').isVisible(), true)
    assert.equal(await page.getByRole('heading', { name: 'PO 訂單系統' }).isVisible(), true)
    assert.deepEqual(requests, [])
    process.env.PO_SALES_PREVIEW_AUTH = 'TRUE'
    await assert.rejects(createServer({ mode: 'production', logLevel: 'silent' }), /PO_SALES_PREVIEW_AUTH/)
  } finally {
    await browser?.close()
    await server?.close()
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]
      else process.env[name] = previous[name]
    }
  }
})

test('sign-out clears the cart and a delayed POST cannot change a later account', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, {
    PO_SALES_PREVIEW_AUTH: 'true',
    PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com',
    PO_ORDER_API_ORIGIN: 'https://preview-api.invalid',
    PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid',
  })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  let releasePost
  const postGate = new Promise(resolve => { releasePost = resolve })
  const posts = []
  const lookups = []
  try {
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      contentType: 'application/javascript',
      body: `window.google = { accounts: { id: { initialize(config) { window.testCredential = config.callback }, renderButton(target) { const b = document.createElement('button'); b.textContent = 'Synthetic GIS'; b.onclick = () => window.testCredential({ credential: window.syntheticToken }); target.appendChild(b) }, disableAutoSelect() {} } } }`,
    }))
    await page.route('https://preview-api.invalid/**', async route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (request.url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      if (request.url().endsWith('/api/catalog')) return route.fulfill({ headers, json: {
        boundPersonIds: [],
        products: [{ id: '0001', name: '測試商品' }],
        salespeople: [{ id: '001', name: '測試業務' }],
        customers: [{ id: '00001', name: '測試客戶', personId: '001' }],
      } })
      if (request.method() === 'POST') {
        posts.push({ id: request.postDataJSON().requestId, auth: request.headers().authorization })
        if (posts.length === 1) {
          await postGate
          return route.fulfill({ headers, json: { status: 'completed', billNo: '0120261101008' } }).catch(() => {})
        }
        return route.fulfill({ headers, json: { status: 'unknown' } })
      }
      lookups.push({ path: new URL(request.url()).pathname, auth: request.headers().authorization })
      return route.abort()
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    async function signIn(value) {
      await page.evaluate(token => { window.syntheticToken = token }, value)
      await page.getByRole('button', { name: 'Synthetic GIS' }).click()
      await page.locator('.product').first().waitFor({ state: 'attached' })
    }
    await signIn('synthetic.eyJzdWIiOiJ0b2tlbi1BIn0.signature')
    await page.locator('.order-fields select').nth(0).selectOption('001')
    await page.getByLabel('搜尋客戶名稱或編號').click()
    await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
    await page.locator('.order-fields input[type=date]').fill('2026-11-01')
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
    await page.getByLabel('測試商品 0001 訂購數量').fill('4')
    await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
    const firstPost = page.waitForRequest(request => request.url().endsWith('/api/orders') && request.method() === 'POST')
    await page.getByRole('button', { name: '送出訂單' }).click()
    await firstPost
    await page.getByRole('button', { name: '登出' }).click()
    assert.equal(await page.getByText('先前訂單尚未確認建立').count(), 0)
    await signIn('synthetic.eyJzdWIiOiJ0b2tlbi1CIn0.signature')
    const oldPostResponse = page.waitForResponse(response => response.url().endsWith('/api/orders') && response.request().method() === 'POST')
    releasePost()
    await oldPostResponse
    assert.equal(await page.getByText(/訂單已完成，單號 0120261101008/).count(), 0)
    assert.equal(await page.evaluate(() => localStorage.getItem('po-v1-sales-draft-v1')), null)
    assert.equal(await page.locator('.order-fields select').nth(0).inputValue(), '')
    assert.equal(lookups.length, 0)
    await page.locator('.order-fields select').nth(0).selectOption('001')
    await page.getByLabel('搜尋客戶名稱或編號').click()
    await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
    await page.locator('.order-fields input[type=date]').fill('2026-11-01')
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
    await page.getByLabel('測試商品 0001 訂購數量').fill('4')
    await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
    await page.getByRole('button', { name: '送出訂單' }).click()
    await page.getByText(/無法確認訂單是否成立，原訂單可能已成立/).waitFor()
    assert.equal(posts[1].auth, 'Bearer synthetic.eyJzdWIiOiJ0b2tlbi1CIn0.signature')
    assert.deepEqual(lookups, [])
    await page.getByRole('button', { name: '登出' }).click()
    assert.equal(await page.getByText('查看未確認的送單紀錄（2 筆）').count(), 0)
    await signIn('synthetic.eyJzdWIiOiJ0b2tlbi1DIn0.signature')
    assert.equal(await page.evaluate(() => localStorage.getItem('po-v1-sales-draft-v1')), null)
    assert.equal(await page.locator('.order-fields select').nth(0).inputValue(), '')
    assert.equal(lookups.length, 0)
  } finally {
    releasePost()
    await browser.close()
    await server.close()
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]
      else process.env[name] = previous[name]
    }
  }
})

test('sign-out clears its page memory cart without affecting another tab', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_SALES_PREVIEW_AUTH: 'true', PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const context = await browser.newContext()
    await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'});e.appendChild(b)},disableAutoSelect(){}}}}` }))
    await context.route('https://preview-api.invalid/**', route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (route.request().url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      return route.fulfill({ headers, json: { boundPersonIds: [], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
    })
    const url = `http://127.0.0.1:${server.httpServer.address().port}/`
    const owner = await context.newPage()
    owner.setDefaultTimeout(8000)
    await owner.goto(url)
    await owner.getByRole('button', { name: 'Synthetic GIS' }).click()
    await owner.locator('.product').first().waitFor()
    await owner.locator('.order-fields select').nth(0).selectOption('001')
    await owner.locator('.product input').first().check()
    const other = await context.newPage()
    other.setDefaultTimeout(8000)
    await other.goto(url)
    await other.getByRole('button', { name: 'Synthetic GIS' }).click()
    await other.getByRole('button', { name: '登出' }).click()
    assert.equal(await other.getByText('無法清除本機草稿', { exact: false }).count(), 0)
    assert.equal(await owner.locator('.order-fields select').nth(0).inputValue(), '001')
    assert.equal(await owner.locator('.product input').first().isChecked(), true)
    await owner.evaluate(() => {
      window.originalSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) { if (name === 'po-v1-sales-draft-v1') throw new Error('storage unavailable'); return window.originalSetItem.call(this, name, value) }
    })
    await owner.getByRole('button', { name: '登出' }).click()
    assert.equal(await owner.getByText('無法清除本機草稿', { exact: false }).count(), 0)
    await owner.evaluate(() => { Storage.prototype.setItem = window.originalSetItem })
    await owner.getByRole('button', { name: 'Synthetic GIS' }).click()
    await owner.locator('.product').first().waitFor()
    assert.equal(await owner.locator('.order-fields select').nth(0).inputValue(), '')
    assert.equal(await owner.locator('.product input').first().isChecked(), false)
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('switching to admin clears a sales draft and admin 401 requires a new sign-in', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_SALES_PREVIEW_AUTH: 'true', PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:window.syntheticToken});e.appendChild(b)},disableAutoSelect(){}}}}` }))
    await page.route('https://preview-api.invalid/**', route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (route.request().url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      if (route.request().url().endsWith('/api/admin/orders')) return route.fulfill({ status: 401, headers, json: { error: 'unauthenticated' } })
      return route.fulfill({ headers, json: { boundPersonIds: [], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    async function signIn(token) {
      await page.evaluate(value => { window.syntheticToken = value }, token)
      await page.getByRole('button', { name: 'Synthetic GIS' }).click()
      await page.locator('.product').first().waitFor({ state: 'attached' })
    }
    await signIn('synthetic.eyJzdWIiOiJ0b2tlbi1BIn0.signature')
    await page.locator('.order-fields select').nth(0).selectOption('001')
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '登出' }).click()
    await page.getByRole('button', { name: '後台登入' }).click()
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await page.getByRole('button', { name: '查詢訂單' }).click()
    await page.getByText('登入已失效，請重新登入。未送出的草稿已清除。').waitFor()
    await page.getByRole('button', { name: '返回登入首頁' }).click()
    await signIn('synthetic.eyJzdWIiOiJ0b2tlbi1CIn0.signature')
    assert.equal(await page.locator('.order-fields select').nth(0).inputValue(), '')
    assert.equal(await page.locator('.product input').first().isChecked(), false)
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('idle cleanup clears memory cart and retains pending evidence', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_SALES_PREVIEW_AUTH: 'true', PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  const key = 'po-v1-sales-draft-v1'
  const request = { requestId: 'fe492f77-4343-40a4-ac71-0eb31d964a58', billDate: '2026-11-01', personId: '001', custId: '00001', items: [{ productId: '0001', quantity: 3, giftQuantity: 0 }] }
  try {
    await server.listen()
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    await page.addInitScript(({ key, request }) => localStorage.setItem(key, JSON.stringify({ storageVersion: 1, pending: null, unconfirmed: [request], lookupAttempted: false })), { key, request })
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'});e.appendChild(b)},disableAutoSelect(){}}}}` }))
    await page.route('https://preview-api.invalid/**', route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (route.request().url().endsWith('/api/session')) return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      return route.fulfill({ headers, json: { boundPersonIds: [], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await page.locator('.product').first().waitFor()
    await page.locator('.order-fields select').nth(0).selectOption('001')
    await page.locator('.product input').first().check()
    await page.evaluate(() => { const now = Date.now(); Date.now = () => now + 25 * 60 * 60 * 1000; document.dispatchEvent(new Event('visibilitychange')) })
    await page.getByText('草稿閒置過久', { exact: false }).waitFor()
    assert.equal(await page.locator('.order-fields select').nth(0).inputValue(), '')
    assert.equal(await page.locator('.product input').first().isChecked(), false)
    assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).unconfirmed, key), [request])
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('old browser evidence stays unchanged through sign-in and sign-out', async () => {
  const names = ['PO_SALES_PREVIEW_AUTH', 'PO_GOOGLE_CLIENT_ID', 'PO_ORDER_API_ORIGIN', 'PO_ADMIN_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_SALES_PREVIEW_AUTH: 'true', PO_GOOGLE_CLIENT_ID: 'synthetic-client.apps.googleusercontent.com', PO_ORDER_API_ORIGIN: 'https://preview-api.invalid', PO_ADMIN_API_ORIGIN: 'https://preview-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  const key = 'po-v1-sales-draft-v1'
  const pending = { requestId: 'fe492f77-4343-40a4-ac71-0eb31d964a58', billDate: '2026-11-01', personId: '001', custId: '00001', items: [{ productId: '0001', quantity: 3, giftQuantity: 0 }] }
  const raw = JSON.stringify({ storageVersion: 1, pending, personId: '001', custId: '00001', billDate: '2026-11-01', items: { '0001': { quantity: 3 } } })
  const tabRaw = JSON.stringify({ draft: { items: { '0001': { quantity: 3 } } }, draftUpdatedAt: 1 })
  try {
    await server.listen()
    const context = await browser.newContext()
    await context.addInitScript(({ key, raw, tabRaw }) => {
      if (localStorage.getItem(key) === null) {
        localStorage.setItem(key, raw)
        sessionStorage.setItem(key + '-tab-draft', tabRaw)
      }
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) throw new Error('storage unavailable')
        return setItem.call(this, name, value)
      }
    }, { key, raw, tabRaw })
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (url.hostname === '127.0.0.1') return route.continue()
      if (url.href === 'https://accounts.google.com/gsi/client') return route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(c){window.cb=c.callback},renderButton(e){const b=document.createElement('button');b.textContent='Synthetic GIS';b.onclick=()=>window.cb({credential:'synthetic.eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9.signature'});e.appendChild(b)},disableAutoSelect(){}}}}` })
      if (url.href === 'https://preview-api.invalid/api/session') return route.fulfill({ headers, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
      if (url.href === 'https://preview-api.invalid/api/catalog') return route.fulfill({ headers, json: { boundPersonIds: [], products: [], salespeople: [], customers: [] } })
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const url = `http://127.0.0.1:${server.httpServer.address().port}/`
    await page.goto(url)
    const other = await context.newPage()
    other.setDefaultTimeout(8000)
    await other.goto(url)
    await other.getByRole('button', { name: 'Synthetic GIS' }).click()
    await other.getByRole('button', { name: '登出' }).click()
    assert.equal(await other.evaluate(key => localStorage.getItem(key), key), raw)
    await other.close()
    await page.getByRole('button', { name: 'Synthetic GIS' }).click()
    await page.getByRole('button', { name: '登出' }).click()
    assert.equal(await page.evaluate(key => localStorage.getItem(key), key), raw)
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key + '-tab-draft'), key), tabRaw)
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})
