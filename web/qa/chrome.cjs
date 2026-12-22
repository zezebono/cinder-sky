// Reuse the Playwright bundled with web/qa's existing Python test environment
// when the Node dependency is not installed separately on this Mac.
const path = require('node:path')
const fs = require('node:fs')
function locate() {
  if (process.env.PLAYWRIGHT_CORE) return process.env.PLAYWRIGHT_CORE
  try { return require.resolve('playwright-core') }
  catch (error) {
    const lib = path.resolve(__dirname, '../../.tools/web/qa/lib')
    if (fs.existsSync(lib)) for (const folder of fs.readdirSync(lib)) {
      if (!/^python3\.\d+$/.test(folder)) continue
      const pkg = path.join(lib,folder,'site-packages/playwright/driver/package')
      if (fs.existsSync(path.join(pkg,'index.js'))) return pkg
    }
    throw error
  }
}
module.exports = require(locate())
