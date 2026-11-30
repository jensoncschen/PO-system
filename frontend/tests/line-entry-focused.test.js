import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { initializeLine } from '../src/line-session.js'

const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

test('one homepage LINE click starts login and the authorized return enters sales without a second click', async () => {
  const env = { PO_LINE_LIFF_ID: '1234567890-Abcd1234', PO_ORDER_API_ORIGIN: 'https://line-api.invalid', PO_ADMIN_API_ORIGIN: 'https://line-api.invalid', PO_GOOGLE_CLIENT_ID: 'synthetic.apps.googleusercontent.com' }
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const base = `http://127.0.0.1:${server.httpServer.address().port}`
    const page = await browser.newPage()
    page.setDefaultTimeout(3000)
    const logins = []
    await page.exposeFunction('syntheticLineLogin', options => { logins.push(options) })
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: 'window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}}' }))
    await page.route('https://static.line-scdn.net/**', route => route.fulfill({ contentType: 'application/javascript', body: `window.liff={init:async()=>{},isInClient:()=>false,isLoggedIn:()=>location.search.includes('syntheticReturn=1'),getIDToken:()=>'synthetic-line-token',logout(){},login(options){window.syntheticLineLogin(options).then(()=>location.assign(options.redirectUri+'?syntheticReturn=1'))}}` }))
    let catalogCalls = 0
    await page.route('https://line-api.invalid/**', route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      assert.equal(new URL(route.request().url()).pathname, '/api/catalog')
      assert.equal(route.request().headers().authorization, 'LINE synthetic-line-token')
      catalogCalls++
      return route.fulfill({ headers, json: { boundPersonIds: ['001'], products: [], salespeople: [{ id: '001', name: '測試業務' }], customers: [] } })
    })
    await page.goto(base)
    await page.getByRole('button', { name: '使用 LINE 登入' }).click()
    await page.getByRole('navigation', { name: '下單步驟' }).waitFor({ state: 'visible' })
    assert.deepEqual(logins, [{ redirectUri: base + '/line' }])
    assert.equal(catalogCalls, 1)
    assert.equal(await page.getByRole('button', { name: '訂單管理' }).count(), 0)
    await page.getByRole('button', { name: '登出' }).click()
    await page.getByRole('heading', { name: 'PO 訂單系統' }).waitFor()
    assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isEnabled(), true)
    assert.equal(logins.length, 1)
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('synthetic-line-token')), false)
    await page.close()
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('pending synthetic LINE initialization leaves path, query and fragment unchanged', async () => {
  const names = ['PO_LINE_LIFF_ID', 'PO_ORDER_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_LINE_LIFF_ID: '1234567890-Abcd1234', PO_ORDER_API_ORIGIN: 'https://line-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const base = `http://127.0.0.1:${server.httpServer.address().port}`
    const page = await browser.newPage()
    let otherExternalRequests = 0
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === base) return route.continue()
      if (url.origin === 'https://static.line-scdn.net') return route.fulfill({
        contentType: 'application/javascript',
        body: 'window.liff={init:()=>{window.syntheticInitStarted=true;return new Promise(()=>{})}}',
      })
      otherExternalRequests++
      return route.abort()
    })
    for (const path of ['/line?liff.state=%2Fnext%3Fx%3D1#synthetic', '/line?lineLogin=1&liff.state=%2Fnext%3Fx%3D1#synthetic', '/line/secondary?test=1#synthetic']) {
      await page.goto(base + path)
      await page.waitForFunction(() => window.syntheticInitStarted === true)
      assert.equal(page.url(), base + path)
    }
    assert.equal(otherExternalRequests, 0)
    await page.close()
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('LINE consumes the explicit intent after init and avoids cancellation, in-client and login-failure loops', async () => {
  const env = { PO_LINE_LIFF_ID: '1234567890-Abcd1234', PO_ORDER_API_ORIGIN: 'https://line-api.invalid' }
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const base = `http://127.0.0.1:${server.httpServer.address().port}`
    for (const outcome of ['cancel', 'in_client', 'login_failure']) {
      const page = await browser.newPage()
      page.setDefaultTimeout(3000)
      const logins = []
      await page.exposeFunction('syntheticLineLogin', options => { logins.push(options) })
      await page.route('https://static.line-scdn.net/**', route => route.fulfill({ contentType: 'application/javascript', body: `window.liff={init:()=>new Promise(resolve=>{window.finishSyntheticInit=resolve}),isInClient:()=>${outcome === 'in_client'},isLoggedIn:()=>false,login(options){window.syntheticLineLogin(options);${outcome === 'login_failure' ? "throw Error('synthetic failure')" : ''}}}` }))
      let catalogCalls = 0
      await page.route('https://line-api.invalid/**', route => { catalogCalls++; return route.abort() })
      const path = '/line?lineLogin=1&liff.state=%2Fnext%3Fx%3D1#synthetic'
      await page.goto(base + path)
      await page.waitForFunction(() => typeof window.finishSyntheticInit === 'function')
      assert.equal(page.url(), base + path)
      assert.equal(logins.length, 0)
      await page.evaluate(() => window.finishSyntheticInit())
      const message = outcome === 'in_client' ? 'LINE 登入無法確認，請從 LINE 重新開啟此頁。'
        : outcome === 'login_failure' ? 'LINE 登入無法使用，請稍後重新開啟此頁。' : '正在前往 LINE 登入，請稍候。'
      await page.getByText(message).waitFor()
      assert.equal(page.url(), base + '/line?liff.state=%2Fnext%3Fx%3D1#synthetic')
      assert.equal(logins.length, outcome === 'in_client' ? 0 : 1)
      if (outcome === 'cancel') {
        assert.deepEqual(logins, [{ redirectUri: base + '/line' }])
        assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isDisabled(), true)
        await page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        })
        await page.waitForFunction(() => !document.querySelector('.line-login').disabled, null, { timeout: 3000 })
        assert.equal(logins.length, 1)
        await page.goto(base + '/line?error=access_denied')
      } else await page.reload()
      await page.waitForFunction(() => typeof window.finishSyntheticInit === 'function')
      await page.evaluate(() => window.finishSyntheticInit())
      if (outcome === 'in_client') await page.getByText('LINE 登入無法確認，請從 LINE 重新開啟此頁。').waitFor()
      else await page.waitForFunction(() => !document.querySelector('.line-login').disabled)
      assert.equal(logins.length, outcome === 'in_client' ? 0 : 1)
      assert.equal(catalogCalls, 0)
      assert.equal(await page.getByRole('navigation', { name: '下單步驟' }).count(), 0)
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('missing config, missing token and failed initialization stay closed', async () => {
  let loaded = false
  assert.equal((await initializeLine('', 'https://api.invalid', () => { loaded = true })).status, 'unconfigured')
  assert.equal((await initializeLine('123-test', 'http://api.invalid', () => { loaded = true })).status, 'unconfigured')
  assert.equal(loaded, false)
  const sdk = { init: async () => {}, isInClient: () => false, isLoggedIn: () => true, getIDToken: () => null }
  assert.equal((await initializeLine('123-test', 'https://api.invalid', async () => sdk)).status, 'expired')
  sdk.init = async () => { throw new Error('synthetic') }
  await assert.rejects(initializeLine('123-test', 'https://api.invalid', async () => sdk))
})

test('sales adapters use LINE only when explicitly requested', async () => {
  globalThis.__ORDER_API_ORIGIN__ = 'https://line-api.invalid'
  const { sendOrder, lookupOrder } = await import('../src/order-http.js')
  const originalFetch = globalThis.fetch
  const seen = []
  try {
    globalThis.fetch = async (url, options) => {
      seen.push([url, options.headers.Authorization])
      return { ok: true, json: async () => ({ status: 'completed' }) }
    }
    await sendOrder({}, { token: 'synthetic', provider: 'line' })
    await lookupOrder('fe492f77-4343-40a4-ac71-0eb31d964a58', { token: 'synthetic', provider: 'line' })
    await sendOrder({}, { token: 'synthetic' })
    assert.deepEqual(seen.map(([, header]) => header), ['LINE synthetic', 'LINE synthetic', 'Bearer synthetic'])
  } finally { globalThis.fetch = originalFetch }
})

test('LINE entry uses original sales component and raw LINE token, denies unbound users and keeps admin out', async () => {
  const names = ['PO_LINE_LIFF_ID', 'PO_ORDER_API_ORIGIN', 'PO_GOOGLE_CLIENT_ID']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_LINE_LIFF_ID: '1234567890-Abcd1234', PO_ORDER_API_ORIGIN: 'https://line-api.invalid', PO_GOOGLE_CLIENT_ID: 'synthetic.apps.googleusercontent.com' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const result of ['success', 'unbound', 'expired', 'login', 'in_client_logged_out', 'in_client_expired']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
      let calls = 0
      await page.route('https://static.line-scdn.net/**', route => route.fulfill({ contentType: 'application/javascript', body: `window.liff={init:async()=>{},isInClient:()=>${result.startsWith('in_client_')},isLoggedIn:()=>${!['login','in_client_logged_out'].includes(result)},getIDToken:()=>${['expired','in_client_expired'].includes(result) ? 'null' : "'synthetic-line-token'"},logout:()=>{window.logoutCalled=true},login:()=>{window.loginCalled=true}}` }))
      await page.route('https://line-api.invalid/**', route => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        calls++
        assert.equal(route.request().headers().authorization, 'LINE synthetic-line-token')
        assert.equal(new URL(route.request().url()).pathname, '/api/catalog')
        return result === 'unbound'
          ? route.fulfill({ status: 403, headers, json: { error: 'line_unbound' } })
          : route.fulfill({ headers, json: { boundPersonIds: ['001'], products: [], salespeople: [{ id: '001', name: '測試業務' }], customers: [] } })
      })
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}${result === 'success' ? '/line/secondary' : '/line'}`)
      if (result === 'success') {
        await page.getByText('選擇商品', { exact: true }).first().waitFor()
        const header = await page.locator('.topbar').boundingBox()
        const steps = await page.getByRole('navigation', { name: '下單步驟' }).boundingBox()
        assert.ok(header.height < 150, `mobile LINE header is too tall: ${header.height}`)
        assert.ok(steps.y < 844, `mobile LINE steps are below the first screen: ${steps.y}`)
        assert.equal(await page.locator('.order-fields select').first().inputValue(), '001')
        await page.getByRole('button', { name: '登出' }).click()
        await page.getByRole('heading', { name: 'PO 訂單系統' }).waitFor()
        assert.equal(await page.evaluate(() => window.logoutCalled), true)
        assert.equal(await page.getByRole('navigation', { name: '下單步驟' }).count(), 0)
      } else if (result === 'unbound') await page.getByText('此 LINE 帳號尚未開通，請聯絡管理員。').waitFor()
      else if (result === 'expired') {
        await page.getByRole('button', { name: '使用 LINE 登入' }).click()
        assert.deepEqual(await page.evaluate(() => [window.logoutCalled, window.loginCalled]), [true, true])
      } else if (result.startsWith('in_client_')) {
        await page.getByText(result === 'in_client_expired' ? 'LINE 登入已失效，請從 LINE 重新開啟此頁。' : 'LINE 登入無法確認，請從 LINE 重新開啟此頁。').waitFor()
        assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isDisabled(), true)
        assert.deepEqual(await page.evaluate(() => [window.logoutCalled, window.loginCalled]), [undefined, undefined])
      }
      else await page.getByRole('button', { name: '使用 LINE 登入' }).waitFor()
      assert.equal(await page.getByRole('button', { name: '訂單管理' }).count(), 0)
      assert.equal(await page.getByRole('button', { name: '準備 Google 登入' }).count(), 0)
      assert.equal(calls, ['success', 'unbound'].includes(result) ? 1 : 0)
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('synthetic-line-token') || JSON.stringify(sessionStorage).includes('synthetic-line-token')), false)
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('LINE POST 401 keeps uncertainty warning visible before re-login', async () => {
  const names = ['PO_LINE_LIFF_ID', 'PO_ORDER_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_LINE_LIFF_ID: '1234567890-Abcd1234', PO_ORDER_API_ORIGIN: 'https://line-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const page = await browser.newPage()
    await page.route('https://static.line-scdn.net/**', route => route.fulfill({ contentType: 'application/javascript', body: "window.liff={init:async()=>{},isInClient:()=>false,isLoggedIn:()=>true,getIDToken:()=>'synthetic-line-token',logout:()=>{},login:()=>{throw new Error('synthetic login failure')}}" }))
    await page.route('https://line-api.invalid/**', route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (route.request().url().endsWith('/api/catalog')) return route.fulfill({ headers, json: { boundPersonIds: ['001'], products: [{ id: '0001', name: '合成商品' }], salespeople: [{ id: '001', name: '合成業務' }], customers: [{ id: '00001', name: '合成客戶', personId: '001' }] } })
      return route.fulfill({ status: 401, headers, json: { error: 'unauthenticated' } })
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/line`)
    await page.locator('.product').first().waitFor()
    await page.getByLabel('搜尋客戶名稱或編號').click()
    await page.getByRole('option', { name: '合成客戶 · 00001' }).click()
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
    await page.getByLabel('合成商品 0001 訂購數量').fill('2')
    await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
    await page.getByRole('button', { name: '送出訂單' }).click()
    await page.getByText('送單結果不明，訂單可能已成立；重新送單可能產生重複訂單，請先確認。').waitFor()
    assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isVisible(), true)
    await page.getByText(/未送草稿暫存於此頁；重新登入將清除/).waitFor()
    assert.equal(await page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.retainedDraft.draft.items['0001'].quantity), 2)
    assert.equal(await page.locator('.quantity-row').count(), 0)
    for (const action of ['google', 'admin']) {
      page.once('dialog', dialog => { assert.match(dialog.message(), /草稿.*清除/); assert.match(dialog.message(), /訂單.*可能已成立/); return dialog.dismiss() })
      if (action === 'google') await page.getByRole('link', { name: '使用 Google 登入' }).click()
      else await page.getByRole('button', { name: '後台登入' }).click()
      assert.equal(await page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.retainedDraft.draft.items['0001'].quantity), 2)
    }
    page.once('dialog', dialog => { assert.match(dialog.message(), /草稿.*清除/); assert.match(dialog.message(), /訂單.*可能已成立/); return dialog.accept() })
    await page.getByRole('button', { name: '使用 LINE 登入' }).click()
    await page.getByText(/LINE 登入無法使用，未送草稿暫存於此頁/).waitFor()
    assert.equal(await page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.retainedDraft.draft.items['0001'].quantity), 2)
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
    assert.equal(await page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.retainedDraft), null)
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('LINE never exposes sales steps until the single catalog request authorizes and validates', async () => {
  const names = ['PO_LINE_LIFF_ID', 'PO_ORDER_API_ORIGIN']
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]))
  Object.assign(process.env, { PO_LINE_LIFF_ID: '1234567890-Abcd1234', PO_ORDER_API_ORIGIN: 'https://line-api.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const outcome of ['valid', 'unbound', 'forbidden', 'expired', 'invalid', 'network']) {
      const page = await browser.newPage()
      let release
      let arrived
      const gate = new Promise(resolve => { release = resolve })
      const received = new Promise(resolve => { arrived = resolve })
      let count = 0
      await page.route('https://static.line-scdn.net/**', route => route.fulfill({ contentType: 'application/javascript', body: "window.liff={init:async()=>{},isInClient:()=>false,isLoggedIn:()=>true,getIDToken:()=>'synthetic-line-token',logout:()=>{},login:()=>{}}" }))
      await page.route('https://line-api.invalid/**', async route => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        count++
        arrived()
        await gate
        if (outcome === 'network') return route.abort()
        if (outcome === 'unbound') return route.fulfill({ status: 403, headers, json: { error: 'line_unbound' } })
        if (outcome === 'forbidden') return route.fulfill({ status: 403, headers, json: { error: 'forbidden' } })
        if (outcome === 'expired') return route.fulfill({ status: 401, headers, json: { error: 'unauthenticated' } })
        if (outcome === 'invalid') return route.fulfill({ headers, json: { boundPersonIds: [], products: 'invalid' } })
        return route.fulfill({ headers, json: { boundPersonIds: ['001'], products: [], salespeople: [{ id: '001', name: '測試業務' }], customers: [] } })
      })
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/line`)
      await received
      await page.getByText('正在確認 LINE 帳號及讀取資料，請稍候。').waitFor()
      assert.equal(await page.getByRole('navigation', { name: '下單步驟' }).isVisible(), false)
      release()
      if (outcome === 'valid') {
        await page.getByRole('navigation', { name: '下單步驟' }).waitFor({ state: 'visible' })
      } else {
        const message = outcome === 'unbound' ? '此 LINE 帳號尚未開通，請聯絡管理員。'
          : outcome === 'forbidden' ? '此 LINE 帳號沒有業務權限，請聯絡管理員。'
          : outcome === 'expired' ? 'LINE 登入已失效，未送草稿暫存於此頁；重新登入將清除。' : 'LINE 登入無法使用，請稍後重新開啟此頁。'
        await page.getByText(message).waitFor()
        assert.equal(await page.getByRole('navigation', { name: '下單步驟' }).count(), 0)
      }
      assert.equal(count, 1)
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})
