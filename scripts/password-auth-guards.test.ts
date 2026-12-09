import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// Structural regression checks only. They do not simulate PostgreSQL locking
// or prove that the deployment's database has the required migration.
test('password login and session validation reject conflicting user emails', async () => {
  const routes = await readFile(new URL('../server/routes/password-auth.ts', import.meta.url), 'utf8')
  const auth = await readFile(new URL('../server/auth.ts', import.meta.url), 'utf8')
  const login = routes.split("passwordAuth.post('/login'")[1].split("passwordAuth.post('/forgot'")[0]
  const session = auth.split('export async function sessionUser')[1].split('/** API key')[0]
  for (const source of [login, session]) {
    assert.match(source, /not exists\s*\(\s*select 1 from users u where lower\(btrim\(u\.email\)\) = ec\.email and u\.id <> ec\.user_id/s)
  }
})

test('GitHub always takes the email lock and password links are consumed only on success', async () => {
  const github = await readFile(new URL('../server/routes/auth.ts', import.meta.url), 'utf8')
  const routes = await readFile(new URL('../server/routes/password-auth.ts', import.meta.url), 'utf8')
  const callback = github.split('const [user] = await sql.begin')[1].split('// First login')[0]
  assert.match(callback, /if \(email\) \{\s*await tx`select pg_advisory_xact_lock/)
  assert.doesNotMatch(callback, /EMAIL_PASSWORD_AUTH_ENABLED/)
  const register = routes.split("passwordAuth.post('/register'")[1].split("passwordAuth.post('/verify'")[0]
  const verify = routes.split("passwordAuth.post('/verify'")[1].split("passwordAuth.post('/login'")[0]
  const forgot = routes.split("passwordAuth.post('/forgot'")[1].split("passwordAuth.post('/reset'")[0]
  const reset = routes.split("passwordAuth.post('/reset'")[1]
  assert.doesNotMatch(register, /set consumed_at = now\(\)/)
  assert.doesNotMatch(forgot, /set consumed_at = now\(\)/)
  assert.match(verify, /set consumed_at = now\(\).*purpose = 'verify'/)
  assert.match(reset, /set consumed_at = now\(\).*purpose = 'reset'/)
})
