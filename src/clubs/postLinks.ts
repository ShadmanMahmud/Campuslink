export type TextPart = { text: string; href?: string }
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = []; let cursor = 0
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const start = match.index
    if (start > cursor) parts.push({ text: text.slice(cursor, start) })
    let candidate = match[0].replace(/[.,!?;:]+$/, '')
    while (candidate.endsWith(')') && (candidate.match(/\)/g)?.length ?? 0) > (candidate.match(/\(/g)?.length ?? 0)) candidate = candidate.slice(0, -1)
    try {
      const url = new URL(candidate)
      if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error()
      parts.push({ text: candidate, href: url.href })
      if (candidate.length < match[0].length) parts.push({ text: match[0].slice(candidate.length) })
    } catch { parts.push({ text: match[0] }) }
    cursor = start + match[0].length
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) })
  return parts
}
