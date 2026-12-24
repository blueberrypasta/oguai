import assert from 'node:assert/strict'
import { test } from 'node:test'
import { account } from '../netlify/shared.mts'
import { sttHandler } from '../netlify/functions/stt.mts'
import { mergeTranscript, normalizeSttMime, pickAudioMime } from '../src/lib/stt'

const email = 'parent@example.test'
const settings: Record<string, string> = {ALLOWED_EMAILS: email}
const original = Object.getOwnPropertyDescriptor(globalThis, 'Netlify')
test.before(() => {
  Object.defineProperty(globalThis, 'Netlify', {configurable: true, value: {env: {get: (key: string) => settings[key]}}})
})
test.after(() => {
  if (original) Object.defineProperty(globalThis, 'Netlify', original)
  else Reflect.deleteProperty(globalThis, 'Netlify')
})
const audio = Buffer.alloc(120, 0x55).toString('base64')
const request = (body: string, type = 'application/json') => new Request('https://example.test/api/stt', {
  method: 'POST', headers: {'Content-Type': type}, body,
})
const encode = (audioBase64 = audio, mimeType = 'audio/webm') => JSON.stringify({audioBase64, mimeType})
const authorized = () => account(async () => ({email}))

test('STT checks authentication before reading the request', async () => {
  for (const [user, status] of [[null, 401], [{email: 'other@example.test'}, 403]] as const) {
    const input = request('broken', 'text/plain')
    assert.equal((await sttHandler(() => account(async () => user))(input)).status, status)
    assert.equal(input.bodyUsed, false)
  }
})

test('STT validates content type, byte size, JSON, MIME and base64 before checking configuration', async () => {
  const handler = sttHandler(authorized)
  assert.equal((await handler(request('{}', 'text/plain'))).status, 415)
  assert.equal((await handler(request('가'.repeat(1_866_667)))).status, 413)
  for (const body of ['broken', 'null', '{}', encode(audio, 'video/mp4'), encode(''), encode(audio + '!'),
    encode('abcd='), encode('YQ=='), encode(Buffer.alloc(4_100_001).toString('base64'))]) {
    assert.equal((await handler(request(body))).status, 400)
  }
  assert.equal((await handler(request(encode()))).status, 503)
})

test('STT normalizes MIME, cleans audio and trims the transcript', async () => {
  settings.GEMINI_API_KEY = 'test-key'
  try {
    for (const [source, mime, transcript] of [
      [' Audio/WebM;codecs=opus ', 'audio/webm', '분유 90mL 먹었어요.'],
      ['audio/m4a', 'audio/mp4', ''],
    ]) {
      const handler = sttHandler(authorized, async (payload, receivedMime, model) => {
        assert.deepEqual([payload, receivedMime, model], [audio, mime, 'gemini-4-hydrogen'])
        return ` \n${transcript} \n`
      })
      const result = await handler(request(encode(audio.slice(0, 4) + '\n ' + audio.slice(4), source)))
      assert.equal(result.status, 200)
      assert.deepEqual(await result.json(), {text: transcript, model: 'gemini-4-hydrogen'})
    }
  } finally { delete settings.GEMINI_API_KEY }
})

test('STT falls back for transient Hydrogen failures and only uses latest after a Flash 404 and sanitizes upstream failures', async () => {
  settings.GEMINI_API_KEY = 'test-key'
  try {
    const models: string[] = []
    const handler = sttHandler(authorized, async (_, __, model) => {
      models.push(model)
      if (models.length === 1) throw {status: 503}
      if (models.length === 2) throw {status: 404}
      return '기저귀를 갈았어요.'
    })
    const result = await handler(request(encode()))
    assert.equal(result.status, 200)
    assert.deepEqual(models, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-flash-latest'])
    assert.equal((await result.json()).model, 'gemini-flash-latest')
    for (const [upstream, expected] of [[429, 429], [500, 502]]) {
      const failed = await sttHandler(authorized, async () => { throw {status: upstream, message: 'private'} })(request(encode()))
      assert.equal(failed.status, expected)
      assert.doesNotMatch(await failed.text(), /private/)
    }
  } finally { delete settings.GEMINI_API_KEY }
})

test('audio MIME preference and transcript merging preserve typed text', () => {
  assert.equal(pickAudioMime(() => true), 'audio/webm;codecs=opus')
  assert.equal(pickAudioMime(type => type === 'audio/mp4'), 'audio/mp4')
  assert.equal(pickAudioMime(() => false), '')
  assert.equal(normalizeSttMime('Audio/X-Wav; codecs=pcm'), 'audio/wav')
  assert.equal(mergeTranscript('기존 내용  ', '\n새 문장  '), '기존 내용 새 문장')
  assert.equal(mergeTranscript('기존 내용  ', '  '), '기존 내용  ')
  assert.equal(mergeTranscript('', '새 문장'), '새 문장')
  assert.equal(mergeTranscript('가'.repeat(1998), '나나라').length, 2000)
})
