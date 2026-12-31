import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// The dev server has no CSP, so a blocked photo only shows on the live app (31 Dec 2026).
test('the live app may show meal photos from Supabase', () => {
  const rule = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8').match(/"img-src [^"]*"/)?.[0]
  assert.match(rule ?? '', /https:\/\/\*\.supabase\.co/)
})
