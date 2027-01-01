import { readFileSync } from 'node:fs'

const config = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')
const defaultConfig = config.split('[env.production]')[0]
const productionConfig = (config.split('[env.production]')[1] || '').split('[env.staging]')[0]
const failures = []

for (const [label, present, message] of [
  ['default worker name', defaultConfig.includes('name = "threadlens-unconfigured"'), 'The implicit Wrangler target must be threadlens-unconfigured.'],
  ['default sandbox billing', defaultConfig.includes('SASPAY_MODE = "sandbox"'), 'The implicit Wrangler target must never enable live SasPay.'],
  ['default staging D1', defaultConfig.includes('database_name = "threadlens-staging"') && defaultConfig.includes('database_id = "0e22bfb3-46ed-450a-9bf3-e5bf96747cf3"'), 'The implicit Wrangler target must use only the staging D1 database.'],
  ['no production custom domain', !defaultConfig.includes('threadlens.scholasync.com'), 'The implicit Wrangler target must not bind the production hostname.'],
  ['no live billing by default', !defaultConfig.includes('SASPAY_MODE = "live"'), 'Live billing must not be active in the implicit Wrangler target.'],
  ['no production database by default', !defaultConfig.includes('database_name = "threadlens-prod"') && !defaultConfig.includes('59644570-a332-4a5b-88ba-6cb0219e7840'), 'The implicit Wrangler target must not reference production D1.'],
  ['explicit production worker', productionConfig.includes('name = "threadlens"') && productionConfig.includes('pattern = "threadlens.scholasync.com"'), 'Production must be configured only under [env.production].'],
  ['explicit live billing', productionConfig.includes('SASPAY_MODE = "live"'), 'Live SasPay must exist only in the explicit production environment.'],
  ['explicit production D1', productionConfig.includes('database_name = "threadlens-prod"') && productionConfig.includes('59644570-a332-4a5b-88ba-6cb0219e7840'), 'Production D1 must be configured only in [env.production].'],
]) {
  if (!present) failures.push(message)
}

if (failures.length) {
  for (const failure of failures) console.error('[ThreadLens deployment config] ' + failure)
  process.exit(1)
}
console.log('[ThreadLens deployment config] Default Wrangler target is isolated; production requires --env production.')
