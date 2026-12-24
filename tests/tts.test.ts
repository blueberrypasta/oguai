import assert from 'node:assert/strict'
import { test } from 'node:test'
import { account, allowedEmail } from '../netlify/shared.mts'
import { ttsHandler } from '../netlify/functions/tts.mts'
import { pcmToWav } from '../netlify/lib/wav.mts'
import { speechText } from '../src/lib/speech-text'

const allowed = 'parent@example.test'
const originalNetlify = globalThis.Netlify
test.before(() => {
  const settings: Record<string, string> = {ALLOWED_EMAILS: allowed}
  Object.defineProperty(globalThis, 'Netlify', {configurable: true, value: {env: {get: (key: string) => settings[key]}}})
})
test.after(() => {
  if (originalNetlify === undefined) Reflect.deleteProperty(globalThis, 'Netlify')
  else Object.defineProperty(globalThis, 'Netlify', {configurable: true, value: originalNetlify})
})

test('PCM is wrapped in a 44-byte 16-bit mono RIFF/WAVE header', () => {
  const pcm = Uint8Array.of(0x34, 0x12, 0xff, 0xff)
  const wav = Buffer.from(pcmToWav(pcm, 24000))
  assert.equal(wav.length, 48)
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(4), 40)
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(wav.readUInt32LE(16), 16)
  assert.equal(wav.readUInt16LE(20), 1)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt32LE(24), 24000)
  assert.equal(wav.readUInt32LE(28), 48000)
  assert.equal(wav.readUInt16LE(32), 2)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.toString('ascii', 36, 40), 'data')
  assert.equal(wav.readUInt32LE(40), 4)
  assert.deepEqual(new Uint8Array(wav.subarray(44)), pcm)
})

test('allowlist normalizes addresses, rejects other accounts and fails closed', () => {
  assert.equal(allowedEmail(' PARENT@EXAMPLE.TEST '), true)
  assert.equal(allowedEmail('other@example.test'), false)
  assert.equal(allowedEmail('parent@example.test.evil'), false)
  assert.equal(allowedEmail(''), false)
  const get = Netlify.env.get
  Netlify.env.get = () => undefined
  try { assert.equal(allowedEmail(allowed), false) }
  finally { Netlify.env.get = get }
})

const request = (body: string, type = 'application/json') => new Request('https://example.test/api/tts', {
  method: 'POST', headers: {'Content-Type': type}, body,
})

test('TTS rejects unsigned and unlisted accounts before reading input', async () => {
  const anonymous = ttsHandler(() => account(async () => null))
  const unlisted = ttsHandler(() => account(async () => ({email: 'other@example.test'})))
  assert.equal((await anonymous(request('malformed'))).status, 401)
  assert.equal((await unlisted(request('malformed'))).status, 403)
})

test('TTS verifies JSON and sanitized character counts before checking model configuration', async () => {
  const handler = ttsHandler(() => account(async () => ({email: allowed})))
  assert.equal((await handler(request('{}', 'text/plain'))).status, 415)
  for (const body of ['broken', '{}', '{"text":1}', '{"text":"**  #"}', JSON.stringify({text: '가'.repeat(1001)})]) {
    assert.equal((await handler(request(body))).status, 400)
  }
  assert.equal((await handler(request('a'.repeat(16001)))).status, 413)
  assert.equal((await handler(request(JSON.stringify({text: '가 '.repeat(1000)})))).status, 503)
  assert.equal(speechText('# 제목\n- **[안녕](https://example.test)**\u0000'), '제목 안녕')
})
