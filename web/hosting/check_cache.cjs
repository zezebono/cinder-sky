// Compare two public.py outputs produced before and after a code-only edit.
// node web/hosting/check_cache.cjs /tmp/build-a /tmp/build-b
const assert = require('node:assert/strict')
const {spawn} = require('node:child_process')
const {once} = require('node:events')
const {readdirSync} = require('node:fs')
const {join, resolve} = require('node:path')
const {chromium} = require('playwright-core')

async function measure(context, site, port) {
  const worker = spawn(process.execPath, [join(__dirname, 'check_duel.cjs'), '--serve', site, port],
    {stdio:['ignore', 'pipe', 'inherit']})
  const stopped = once(worker, 'exit')
  try {
    const line = await Promise.race([once(worker.stdout, 'data'), stopped])
    const base = new URL(String(line[0]).trim())
    const page = await context.newPage()
    const response = await page.goto(new URL('/compare', base).href)
    assert.equal(response.status(), 200)
    assert.match(response.headers()['cache-control'], /must-revalidate/)
    const release = await page.getAttribute('base', 'href')
    const paths = readdirSync(join(site, 'assets'), {recursive:true, withFileTypes:true})
      .filter(file => file.isFile()).map(file =>
        join(file.parentPath, file.name).slice(site.length)).sort()
    const data = await page.evaluate(async paths => {
      await Promise.all([...document.images].map(img => img.decode()))
      const {asset} = await import('./src/asset.js')
      const images = new Set([...document.images].map(img => new URL(img.src).pathname))
      for (const path of paths) {
        const name = path.replace(/^\/assets\/[a-f0-9]{64}\//, './')
        if (asset(name) !== path) throw Error('Unexpected URL for ' + name)
        if (images.has(path)) continue
        const response = await fetch(path)
        if (!response.ok || !response.headers.get('cache-control')?.includes('immutable'))
          throw Error('Not cacheable: ' + path)
        await response.arrayBuffer()
      }
      return performance.getEntriesByType('resource')
        .map(r => ({path:new URL(r.name).pathname, bytes:r.transferSize, size:r.decodedBodySize}))
        .filter(r => r.path.startsWith('/assets/'))
    }, paths)
    await page.close()
    assert.deepEqual([...new Set(data.map(r => r.path))].sort(), paths)
    assert.ok(paths.length > 0 && data.every(r => r.size > 0))
    const bytes = data.reduce((sum, r) => sum + r.bytes, 0)
    console.log(release, paths.length, 'media files,', bytes, 'bytes transferred')
    return {port:base.port, release, paths, bytes, data}
  } finally {
    worker.kill('SIGTERM')
    await stopped
  }
}

async function main() {
  assert.equal(process.argv.length, 4, 'Pass two public build directories')
  // A temporary normal profile includes disk caching for 16 MiB GLB fallbacks.
  const context = await chromium.launchPersistentContext('', {channel:'chrome', headless:true})
  try {
    // One HTTP cache and one origin across two fresh documents. No request
    // interception: Playwright's routing API disables Chrome's HTTP cache.
    const cold = await measure(context, resolve(process.argv[2]), '0')
    const warm = await measure(context, resolve(process.argv[3]), cold.port)
    assert.notEqual(cold.release, warm.release)
    assert.deepEqual(cold.paths, warm.paths)
    assert.ok(cold.bytes > 0)
    assert.deepEqual(warm.data.filter(r => r.bytes), [])
  } finally {
    await context.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
