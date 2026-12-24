import { getUser } from '@netlify/identity'
export const json = (data:unknown,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export function allowedEmail(email:string) {
  const allowed=Netlify.env.get('ALLOWED_EMAILS')
  const normalized = email.trim().toLowerCase()
  return Boolean(normalized && allowed?.split(',').some(item => item.trim().toLowerCase() === normalized))
}
export async function account(readUser: () => Promise<{email?: string} | null> = getUser) {
  const email = (await readUser())?.email?.trim().toLowerCase()
  if (!email) return json({error:'Google 로그인이 필요해요.'},401)
  if (!allowedEmail(email)) {
    return json({error:'이 계정은 사용할 수 없어요.'},403)
  }
  return email
}
export const geminiModel = () => Netlify.env.get('GEMINI_MODEL') || 'gemini-4-hydrogen'
export const serverReady = () => Boolean(Netlify.env.get('GEMINI_API_KEY') || Netlify.env.get('GOOGLE_GEMINI_BASE_URL') || Netlify.env.get('NETLIFY_AI_GATEWAY_KEY'))

export const ttsModel = () => Netlify.env.get('GEMINI_TTS_MODEL') || ''
export const ttsReady = () => Boolean(ttsModel() && Netlify.env.get('GEMINI_API_KEY'))
