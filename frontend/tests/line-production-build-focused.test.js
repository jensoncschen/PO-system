import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { preview } from 'vite'

test('build includes bounded LINE proxy rules and preserves navigation paths in Vite preview', async () => {
  const outDir = process.env.LINE_BUILD_DIR || 'dist'
  const rules = (await readFile(resolve(outDir, '_redirects'), 'utf8')).trim().split(/\r?\n/)
  assert.deepEqual(rules, ['/line / 200', '/line/* / 200'])
  // Vite preview uses SPA fallback; it does not execute Cloudflare _redirects.
  const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  try {
    const base = `http://127.0.0.1:${server.httpServer.address().port}`
    for (const path of ['/', '/line', '/line?liff.state=%2Fnext%3Fx%3D1', '/line/?liff.state=%2Fnext%3Fx%3D1', '/line/secondary?test=1']) {
      const response = await fetch(base + path, { redirect: 'manual' })
      assert.equal(response.status, 200, path)
      assert.equal(response.url, base + path)
      const html = await response.text()
      const script = html.match(/<script[^>]+src="([^"]+)"/)
      assert.ok(script, path)
      assert.equal((await fetch(new URL(script[1], base))).status, 200)
    }
  } finally { await new Promise(resolve => server.httpServer.close(resolve)) }
})
