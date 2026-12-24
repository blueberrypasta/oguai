export function speechText(text: string) {
  return text
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[ \t]*(?:[-+>]|\d+[.)])[ \t]+/gm, '')
    .replace(/[*_`#~|]/g, '')
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
}
