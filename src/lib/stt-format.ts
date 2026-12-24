export const maxAudioBytes = 4_100_000

export function normalizeSttMime(mime: string) {
  const type = mime.split(';')[0].trim().toLowerCase()
  if (type === 'audio/m4a' || type === 'audio/x-m4a') return 'audio/mp4'
  return type === 'audio/x-wav' ? 'audio/wav' : type
}
