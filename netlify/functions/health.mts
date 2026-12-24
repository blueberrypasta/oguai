import type { Config } from '@netlify/functions'
import { account, geminiModel, json, serverReady, ttsModel, ttsReady } from '../shared.mts'
export const config:Config = {path:'/api/health',method:'GET'}
export default async (request: Request) => json({ok:true,geminiServerReady:serverReady(),allowlistActive:Boolean(Netlify.env.get('ALLOWED_EMAILS')),model:geminiModel(),ttsServerReady:ttsReady(),sttServerReady:serverReady(),ttsModel:ttsModel(),
  ...(new URL(request.url).searchParams.has('account') ? {accountAllowed:typeof await account()==='string'} : {})})
