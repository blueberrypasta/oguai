import type { Config } from '@netlify/functions'
import { account, json } from '../shared.mts'

export default async (req: Request) => {
  if (req.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'private, no-store' } })
  const email = await account()
  if (typeof email !== 'string') { email.headers.set('Cache-Control', 'private, no-store'); return email }
  const res = json({ email })
  res.headers.set('Cache-Control', 'private, no-store')
  return res
}

export const config: Config = { path: '/api/session' }
