export function pcmToWav(pcm: Uint8Array, sampleRate: number) {
  const wave = new Uint8Array(44 + pcm.length)
  const view = new DataView(wave.buffer)
  const text = new TextEncoder()
  wave.set(text.encode('RIFF'), 0)
  view.setUint32(4, wave.length - 8, true)
  wave.set(text.encode('WAVEfmt '), 8)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  wave.set(text.encode('data'), 36)
  view.setUint32(40, pcm.length, true)
  wave.set(pcm, 44)
  return wave
}
