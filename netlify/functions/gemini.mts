import { FinishReason,GoogleGenAI } from '@google/genai'
import type { Config } from '@netlify/functions'
import { contents,instruction,isPrompt,parseGeminiActions } from '../../src/lib/gemini'
import { account,geminiModel,json,serverReady } from '../shared.mts'
import { generateWithFallback,lowThinking,upstreamStatus } from '../lib/gemini-model.mts'
export const config:Config = {path:'/api/gemini',method:['POST'],rateLimit:{windowSize:60,windowLimit:30,aggregateBy:['ip','domain']}}
export default async (request:Request) => {
  try {
    const email = await account()
    if (typeof email !== 'string') return email
    if (!serverReady()) return json({error:'서버 Gemini 설정이 필요해요.'},503)
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      return json({error:'JSON 요청이 필요해요.'},415)
    }
    const raw=await request.arrayBuffer()
    if(raw.byteLength>700_000) return json({error:'질문이 너무 길어요.'},413)
    let input:unknown
    try {input=JSON.parse(new TextDecoder().decode(raw))} catch {return json({error:'JSON을 확인해 주세요.'},400)}
    if(!isPrompt(input)) return json({error:'질문 형식을 확인해 주세요.'},400)
    const ai = new GoogleGenAI({})
    const {model,result:response} = await generateWithFallback(geminiModel(), model => ai.models.generateContent({
      model,contents:contents(input),config:{systemInstruction:instruction,maxOutputTokens:2048,...lowThinking(model)},
    }))
    if (!response.text) return json({error:'응답을 생성하지 못했어요.'},502)
    const finish=response.candidates?.[0]?.finishReason
    const reply=finish&&finish!==FinishReason.STOP?parseGeminiActions(response.text).text:response.text
    if (!reply) return json({error:'응답을 생성하지 못했어요.'},502)
    return json({reply,model})
  } catch (error) {
    if (upstreamStatus(error)===429) return json({error:'AI 요청이 많아요. 잠시 후 다시 시도해 주세요.'},429)
    return json({error:'Gemini 응답을 가져오지 못했어요.'},502)}
}
