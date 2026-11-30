import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const env = { PO_GOOGLE_CLIENT_ID: 'synthetic.apps.googleusercontent.com', PO_ADMIN_API_ORIGIN: 'https://api.invalid', PO_ORDER_API_ORIGIN: 'https://api.invalid', PO_LINE_LIFF_ID: '1234567890-Abcd1234' }
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }

test('Google callback shows authorization progress then enters sales or admin without another login click', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const entrance of ['sales', 'admin']) {
      const page = await browser.newPage()
      page.setDefaultTimeout(3000)
      let release
      const gate = new Promise(resolve => { release = resolve })
      let requests = 0
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:el=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
      await page.route('https://api.invalid/**', async route => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
        if (route.request().url().endsWith('/api/session')) {
          requests++
          await gate
          return route.fulfill({ headers: cors, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } }).catch(() => {})
        }
        if (route.request().url().endsWith('/api/catalog')) return route.fulfill({ headers: cors, json: { products: [], salespeople: [], customers: [], boundPersonIds: [] } })
        throw new Error('unexpected API')
      })
      try {
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${entrance === 'admin' ? '?entry=admin' : ''}`)
        const request = page.waitForRequest(r => r.url().endsWith('/api/session') && r.method() === 'GET')
        await page.getByRole('button', { name: '使用 Google 登入' }).click()
        await request
        await page.getByRole('status').filter({ hasText: '正在確認 Google 帳號權限，請稍候。' }).waitFor()
        assert.equal(await page.getByRole('button', { name: '使用 Google 登入' }).isVisible(), false)
        if (entrance === 'sales') assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isDisabled(), true)
        assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
        await page.evaluate(() => window.syntheticGoogle({ credential: 'duplicate-token' }))
        release()
        await page.getByRole('button', { name: '登出' }).waitFor()
        assert.equal(await page.getByRole('button', { name: entrance === 'sales' ? '業務下單' : '訂單管理' }).isVisible(), true)
        assert.equal(requests, 1)
      } finally { release(); await page.close() }
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('Google login requests the same width as LINE across mobile and resized screens', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const page = await browser.newPage({ viewport: { width: 280, height: 844 } })
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize(){},renderButton(el,options){window.requestedGoogleWidth=options.width;el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.style.width=options.width+'px'},disableAutoSelect(){}}}}` }))
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    await page.getByRole('button', { name: '使用 Google 登入' }).waitFor()
    for (const width of [280, 390, 800, 320, 280]) {
      await page.setViewportSize({ width, height: 844 })
      await page.waitForFunction(() => window.requestedGoogleWidth === String(Math.floor(document.querySelector('.line-login').getBoundingClientRect().width)))
      const sizes = await page.evaluate(() => ({ google: document.querySelector('[aria-label="使用 Google 登入"] button').getBoundingClientRect().width, line: document.querySelector('.line-login').getBoundingClientRect().width }))
      assert.ok(Math.abs(sizes.google - sizes.line) < 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('Google login restores the current button width after a pending resize and denied or unavailable authorization', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const status of [403, 503]) {
      const page = await browser.newPage({ viewport: { width: 800, height: 844 } })
      let release
      const gate = new Promise(resolve => { release = resolve })
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton(el,options){window.requestedGoogleWidth=options.width;el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.style.width=options.width+'px';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect(){}}}}` }))
      await page.route('https://api.invalid/**', async route => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
        assert.equal(new URL(route.request().url()).pathname, '/api/session')
        await gate
        return route.fulfill({ status, headers: cors, json: { error: 'synthetic' } }).catch(() => {})
      })
      try {
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
        await page.getByRole('button', { name: '使用 Google 登入' }).waitFor()
        assert.equal(await page.evaluate(() => window.requestedGoogleWidth), '320')
        await page.getByRole('button', { name: '使用 Google 登入' }).click()
        await page.getByRole('status').filter({ hasText: '正在確認 Google 帳號權限，請稍候。' }).waitFor()
        await page.setViewportSize({ width: 280, height: 844 })
        assert.equal(await page.getByRole('button', { name: '使用 Google 登入' }).isVisible(), false)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        assert.equal(await page.evaluate(() => window.requestedGoogleWidth), '320')
        release()
        await page.getByRole('alert').waitFor()
        await page.getByRole('button', { name: '使用 Google 登入' }).waitFor()
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        const sizes = await page.evaluate(() => ({ requested: window.requestedGoogleWidth, google: document.querySelector('[aria-label="使用 Google 登入"] button').getBoundingClientRect().width, line: document.querySelector('.line-login').getBoundingClientRect().width, scroll: document.documentElement.scrollWidth, viewport: window.innerWidth }))
        assert.equal(sizes.requested, String(Math.floor(sizes.line)), JSON.stringify(sizes))
        assert.ok(Math.abs(sizes.google - sizes.line) < 1, JSON.stringify(sizes))
        assert.ok(sizes.scroll <= sizes.viewport, JSON.stringify(sizes))
        assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isEnabled(), true)
        assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
      } finally { release(); await page.close() }
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('legacy admin can retry after Google button rendering fails', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', define: { __SALES_PREVIEW_AUTH__: 'false' }, server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const page = await browser.newPage()
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `let calls=0;window.google={accounts:{id:{initialize(){},renderButton(el){if(++calls===1)throw Error('render failed');el.innerHTML='<button>使用 Google 登入</button>'},disableAutoSelect(){}}}}` }))
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    await page.getByRole('button', { name: '訂單管理' }).click()
    const prepare = page.getByRole('button', { name: '準備 Google 登入' })
    await prepare.click()
    await page.getByText('無法載入 Google 登入功能，請稍後再試。').waitFor()
    assert.equal(await prepare.isVisible(), true)
    await prepare.click()
    await page.getByRole('button', { name: '使用 Google 登入' }).waitFor()
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('Google homepage checks server access before entering sales or admin and rejects invalid users', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const base = `http://127.0.0.1:${server.httpServer.address().port}`
    for (const [outcome, entrance] of [['sales','sales'], ['admin','sales'], ['both','sales'], ['sales','admin'], ['admin','admin'], ['both','admin'], ['forbidden','sales'], ['expired','sales'], ['unavailable','sales']]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
      let catalogCalls = 0
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:(el)=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
      await page.route('https://api.invalid/**', route => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
        const path = new URL(route.request().url()).pathname
        assert.equal(route.request().headers().authorization, 'Bearer synthetic-token')
        if (path === '/api/session') {
          const status = outcome === 'forbidden' ? 403 : outcome === 'expired' ? 401 : outcome === 'unavailable' ? 503 : 200
          return route.fulfill({ status, headers: cors, json: status === 200 ? { sales: outcome !== 'admin', admin: outcome !== 'sales', accountKey: 'a'.repeat(64) } : { error: 'synthetic' } })
        }
        if (path === '/api/catalog') {
          catalogCalls++
          return route.fulfill({ headers: cors, json: { products: [], salespeople: [{ id: '001', name: '測試' }], customers: [], boundPersonIds: [] } })
        }
        throw new Error(`unexpected API ${path}`)
      })
      await page.goto(base)
      assert.equal(await page.getByRole('heading', { name: 'PO 訂單系統' }).isVisible(), true)
      assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isVisible(), true)
      assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
      if (entrance === 'admin') {
        await page.getByRole('button', { name: '後台登入' }).click()
        assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).count(), 0)
        assert.equal(await page.getByRole('button', { name: '返回登入首頁' }).isVisible(), true)
      }
      await page.getByRole('button', { name: '使用 Google 登入' }).click()
      if (outcome === 'both' || outcome === entrance) {
        await page.getByRole('button', { name: '登出' }).waitFor()
        const header = await page.locator('.topbar').boundingBox()
        const navigation = await page.getByRole('navigation', { name: '功能' }).boundingBox()
        assert.ok(header.height < 150, `mobile Google header is too tall: ${header.height}`)
        assert.ok(navigation.y < 844, `mobile Google navigation is below the first screen: ${navigation.y}`)
        assert.equal(await page.getByRole('button', { name: '業務下單' }).count(), entrance === 'admin' ? 0 : 1)
        assert.equal(await page.getByRole('button', { name: '訂單管理' }).count(), entrance === 'sales' ? 0 : 1)
        if (entrance === 'admin') assert.equal(catalogCalls, 0)
        await page.getByRole('button', { name: '登出' }).click()
        await page.getByRole('heading', { name: 'PO 訂單系統' }).waitFor()
      } else {
        await page.getByRole('alert').waitFor()
        assert.equal(await page.getByRole('button', { name: '使用 Google 登入' }).isVisible(), true)
        if (entrance === 'sales') assert.equal(await page.getByRole('button', { name: '使用 LINE 登入' }).isEnabled(), true)
        assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
        assert.equal(catalogCalls, 0)
      }
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('expired Google submit shows uncertain-order warning on login and after re-entry', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    const page = await browser.newPage()
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:el=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
    await page.route('https://api.invalid/**', route => {
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if (request.url().endsWith('/api/session')) return route.fulfill({ headers: cors, json: { sales: true, admin: false, accountKey: 'a'.repeat(64) } })
      if (request.url().endsWith('/api/catalog')) return route.fulfill({ headers: cors, json: { boundPersonIds: ['001'], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
      if (request.url().endsWith('/api/orders') && request.method() === 'POST') return route.fulfill({ status: 401, headers: cors, json: { error: 'unauthenticated' } })
      throw new Error('unexpected request')
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    await page.getByRole('button', { name: '使用 Google 登入' }).click()
    await page.locator('.product').first().waitFor()
    await page.getByLabel('搜尋客戶名稱或編號').click()
    await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
    await page.locator('.product input').first().check()
    await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
    await page.getByLabel('測試商品 0001 訂購數量').fill('2')
    await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
    await page.getByRole('button', { name: '送出訂單' }).click()
    await page.getByRole('heading', { name: 'PO 訂單系統' }).waitFor()
    assert.match(await page.getByRole('alert').innerText(), /訂單結果無法確認/)
    await page.getByRole('button', { name: '使用 Google 登入' }).click()
    await page.getByRole('button', { name: '登出' }).waitFor()
    assert.match(await page.getByRole('alert').innerText(), /訂單結果無法確認/)
    await page.getByRole('button', { name: '我已知悉' }).click()
    assert.equal(await page.getByRole('alert').count(), 0)
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('switching entrance invalidates a delayed authorization result', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  let release
  const gate = new Promise(resolve => { release = resolve })
  try {
    await server.listen()
    const page = await browser.newPage()
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:el=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
    await page.route('https://api.invalid/**', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if (route.request().url().endsWith('/api/session')) { await gate; return route.fulfill({ headers: cors, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } }).catch(() => {}) }
      throw new Error('unexpected request')
    })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
    const request = page.waitForRequest(r => r.url().endsWith('/api/session') && r.method() === 'GET')
    await page.getByRole('button', { name: '使用 Google 登入' }).click()
    await request
    await page.getByRole('button', { name: '後台登入' }).click()
    release()
    await page.getByRole('button', { name: '返回登入首頁' }).waitFor()
    await page.waitForTimeout(100)
    assert.equal(await page.getByRole('button', { name: '登出' }).count(), 0)
    assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
  } finally {
    release(); await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('each entrance checks only its own API origin', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, { ...env, PO_ORDER_API_ORIGIN: 'https://sales.invalid', PO_ADMIN_API_ORIGIN: 'https://admin.invalid' })
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const entrance of ['sales', 'admin']) {
      const page = await browser.newPage()
      const origins = []
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:el=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
      await page.route('https://*.invalid/**', route => {
        const request = route.request()
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
        const url = new URL(request.url())
        if (url.pathname === '/api/session') {
          origins.push(url.origin)
          return route.fulfill({ status: url.origin === 'https://admin.invalid' ? 403 : 200, headers: cors, json: { sales: true, admin: true, accountKey: 'a'.repeat(64) } })
        }
        if (url.pathname === '/api/catalog') return route.fulfill({ headers: cors, json: { products: [], salespeople: [], customers: [], boundPersonIds: [] } })
        throw new Error('unexpected API')
      })
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
      if (entrance === 'admin') await page.getByRole('button', { name: '後台登入' }).click()
      await page.getByRole('button', { name: '使用 Google 登入' }).click()
      if (entrance === 'sales') await page.getByRole('button', { name: '登出' }).waitFor()
      else await page.getByRole('alert').waitFor()
      assert.deepEqual(origins, [entrance === 'sales' ? 'https://sales.invalid' : 'https://admin.invalid'])
      if (entrance === 'admin') assert.equal(await page.getByRole('button', { name: '登出' }).count(), 0)
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('pagehide and BFCache return keep in-flight or unknown-order warning while clearing draft', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const outcome of ['inflight', 'unknown']) {
      const page = await browser.newPage()
      let release
      const gate = new Promise(resolve => { release = resolve })
      let postCount = 0
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:el=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
      await page.route('https://api.invalid/**', async route => {
        const request = route.request()
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
        if (request.url().endsWith('/api/session')) return route.fulfill({ headers: cors, json: { sales: true, admin: false, accountKey: 'a'.repeat(64) } })
        if (request.url().endsWith('/api/catalog')) return route.fulfill({ headers: cors, json: { boundPersonIds: ['001'], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
        if (request.url().endsWith('/api/orders') && request.method() === 'POST') {
          postCount++
          if (outcome === 'inflight') await gate
          return route.fulfill({ status: 500, headers: cors, json: { error: 'unknown' } }).catch(() => {})
        }
        throw new Error('unexpected request')
      })
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
      await page.getByRole('button', { name: '使用 Google 登入' }).click()
      await page.locator('.product').first().waitFor()
      await page.getByLabel('搜尋客戶名稱或編號').click()
      await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
      await page.locator('.product input').first().check()
      await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
      await page.getByLabel('測試商品 0001 訂購數量').fill('2')
      await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
      const sent = page.waitForRequest(r => r.url().endsWith('/api/orders') && r.method() === 'POST')
      await page.getByRole('button', { name: '送出訂單' }).click()
      await sent
      if (outcome === 'unknown') await page.getByText(/先前送單結果無法確認/).waitFor()
      await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
      assert.equal(await page.getByText(/先前送單結果無法確認/).isVisible(), true)
      assert.equal(await page.locator('.product input').first().isChecked(), false)
      release()
      await page.waitForTimeout(100)
      assert.equal(postCount, 1)
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})

test('expired draft is restored only to the same verified account while it remains in the page', async () => {
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]))
  Object.assign(process.env, env)
  const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: browserPath, headless: true })
  try {
    await server.listen()
    for (const outcome of ['same', 'different', 'badkey', 'missing', 'no_sales', 'denied', 'unavailable', 'pagehide', 'reload', 'aged', 'admin_same', 'admin_different', 'leave_confirmed']) {
      const page = await browser.newPage()
      let attempts = 0
      let postCount = 0
      await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'application/javascript', body: `window.google={accounts:{id:{initialize:o=>window.syntheticGoogle=o.callback,renderButton:el=>{el.innerHTML='<button>使用 Google 登入</button>';el.firstChild.onclick=()=>window.syntheticGoogle({credential:'synthetic-token'})},disableAutoSelect:()=>{}}}}` }))
      await page.route('https://static.line-scdn.net/**', route => route.fulfill({ contentType: 'application/javascript', body: 'window.liff={init:()=>new Promise(()=>{})}' }))
      await page.route('https://api.invalid/**', route => {
        const request = route.request()
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
        if (request.url().endsWith('/api/session')) {
          attempts++
          const second = attempts === 2
          const status = second && outcome === 'denied' ? 403 : second && outcome === 'unavailable' ? 503 : 200
          const key = second && ['different', 'admin_different'].includes(outcome) ? 'b'.repeat(64) : second && outcome === 'badkey' ? 'not-a-valid-key' : second && outcome === 'missing' ? undefined : 'a'.repeat(64)
          return route.fulfill({ status, headers: cors, json: { sales: !(second && outcome === 'no_sales'), admin: second && ['no_sales', 'admin_same', 'admin_different'].includes(outcome), accountKey: key } })
        }
        if (request.url().endsWith('/api/catalog')) return route.fulfill({ headers: cors, json: { boundPersonIds: ['001'], products: [{ id: '0001', name: '測試商品' }], salespeople: [{ id: '001', name: '測試業務' }], customers: [{ id: '00001', name: '測試客戶', personId: '001' }] } })
        if (request.url().endsWith('/api/orders') && request.method() === 'POST') { postCount++; return route.fulfill({ status: 401, headers: cors, json: { error: 'unauthenticated' } }) }
        throw new Error('unexpected request')
      })
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`)
      await page.getByRole('button', { name: '使用 Google 登入' }).click()
      await page.locator('.product').first().waitFor()
      await page.getByLabel('搜尋客戶名稱或編號').click()
      await page.getByRole('option', { name: '測試客戶 · 00001' }).click()
      await page.locator('.product input').first().check()
      await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
      await page.getByLabel('測試商品 0001 訂購數量').fill('2')
      await page.getByRole('button', { name: '下一步：確認訂單 →' }).click()
      await page.getByRole('button', { name: '送出訂單' }).click()
      await page.getByText(/登入已失效，請使用同一帳號重新登入/).waitFor()
      assert.equal(await page.locator('.product').count(), 0)
      if (outcome === 'same') {
        page.once('dialog', dialog => { assert.match(dialog.message(), /草稿.*清除/); assert.match(dialog.message(), /訂單.*可能已成立/); return dialog.dismiss() })
        await page.getByRole('button', { name: '使用 LINE 登入' }).click()
        assert.equal(new URL(page.url()).pathname, '/')
      }
      if (outcome === 'leave_confirmed') {
        page.once('dialog', dialog => { assert.match(dialog.message(), /草稿.*清除/); assert.match(dialog.message(), /訂單.*可能已成立/); return dialog.accept() })
        await page.getByRole('button', { name: '使用 LINE 登入' }).click()
        await page.waitForURL(url => url.pathname === '/line')
        assert.equal(postCount, 1)
        await page.close()
        continue
      }
      if (outcome === 'pagehide') await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
      if (outcome === 'reload') await page.reload()
      if (outcome === 'aged') await page.evaluate(() => { const now = Date.now(); Date.now = () => now + 25 * 60 * 60 * 1000 })
      if (outcome.startsWith('admin_')) await page.getByRole('button', { name: '後台登入' }).click()
      const accessResponse = page.waitForResponse(r => r.url().endsWith('/api/session') && r.request().method() === 'GET')
      await page.getByRole('button', { name: '使用 Google 登入' }).click()
      await accessResponse
      if (['badkey', 'missing', 'no_sales', 'denied', 'unavailable'].includes(outcome)) {
        await page.getByText(outcome === 'denied' ? /此帳號尚未開通/ : outcome === 'no_sales' ? /此帳號沒有業務權限/ : /登入服務暫時無法使用/).waitFor()
        assert.equal(await page.getByRole('navigation', { name: '功能' }).count(), 0)
        assert.equal(await page.locator('.product').count(), 0)
        await page.getByRole('button', { name: '使用 Google 登入' }).click()
        await page.locator('.product').first().waitFor()
        assert.equal(await page.locator('.product input').first().isChecked(), outcome !== 'denied')
      } else if (outcome.startsWith('admin_')) {
        await page.getByRole('button', { name: '登出' }).waitFor()
        assert.equal(await page.locator('.product').count(), 0)
        await page.getByRole('button', { name: '登出' }).click()
        await page.getByRole('button', { name: '返回登入首頁' }).click()
        await page.getByRole('button', { name: '使用 Google 登入' }).click()
        await page.locator('.product').first().waitFor()
        assert.equal(await page.locator('.product input').first().isChecked(), false)
      } else {
        await page.locator('.product').first().waitFor()
        assert.equal(await page.locator('.product input').first().isChecked(), outcome === 'same')
        if (outcome === 'same') {
          await page.getByRole('button', { name: '下一步：輸入數量 →' }).click()
          assert.equal(await page.getByLabel('測試商品 0001 訂購數量').inputValue(), '2')
          assert.equal(await page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.resumeDraft), null)
          await page.evaluate(() => { const now = Date.now(); Date.now = () => now + 25 * 60 * 60 * 1000; document.dispatchEvent(new Event('visibilitychange')) })
          assert.equal(await page.locator('.product input').first().isChecked(), false)
          assert.equal(await page.evaluate(() => document.querySelector('#app').__vue_app__._instance.setupState.resumeDraft), null)
        }
      }
      assert.equal(postCount, 1)
      assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('synthetic-token')), false)
      await page.close()
    }
  } finally {
    await browser.close(); await server.close()
    for (const name of Object.keys(env)) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name] }
  }
})
