import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const wrangler = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')

test('production Worker has no public workers.dev or Version URL aliases', () => {
  assert.match(wrangler, /^workers_dev = false$/m)
  assert.match(wrangler, /^preview_urls = false$/m)
  assert.match(wrangler, /pattern = "threadlens\.scholasync\.com", custom_domain = true/)
})

test('production observability redacts query strings and samples log/trace volume', () => {
  const production = wrangler.split('[env.staging]')[0]
  assert.match(production, /^redact_query_string = true$/m)
  assert.match(production, /^head_sampling_rate = 0\.25$/m)
  assert.match(production, /^head_sampling_rate = 0\.05$/m)
  assert.match(production, /^\[observability\.issues\]$/m)
})

test('staging retains its persistent workers.dev endpoint but disables previews', () => {
  const staging = wrangler.slice(wrangler.indexOf('[env.staging]'))
  assert.match(staging, /^workers_dev = true$/m)
  assert.match(staging, /^preview_urls = false$/m)
  assert.match(staging, /name = "threadlens-staging"/)
  assert.match(staging, /database_name = "threadlens-staging"/)
  assert.match(staging, /redact_query_string = true/)
  assert.match(staging, /head_sampling_rate = 0\.25/)
  assert.match(staging, /head_sampling_rate = 0\.05/)
})
