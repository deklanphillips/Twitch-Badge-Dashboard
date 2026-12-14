// Pure helpers for reading the BadgeDrops Discord queue. No Devvit imports, so
// they can be unit tested with plain Node.

/** A queue item posted by BadgeDrops' Discord bot as `BDQ {json}`. */
export type QueueItem = {
  v: 1
  kind: 'new' | 'live'
  title: string
  url: string
  flair: string
}

/** The subset of a Discord message object this app reads. */
export type DiscordMessage = {
  id: string
  content?: string
}

export const QUEUE_PREFIX = 'BDQ '
/** Reddit's maximum post title length. */
export const MAX_TITLE = 300

/**
 * Parses a Discord message into a queue item, or returns undefined if it is
 * not a well-formed BDQ message. Only https://badgedrops.com links are
 * accepted, so the app can never be made to post an arbitrary link.
 */
export function parseQueueMessage(
  content: string | undefined,
): QueueItem | undefined {
  if (!content?.startsWith(QUEUE_PREFIX)) return undefined
  let raw: unknown
  try {
    raw = JSON.parse(content.slice(QUEUE_PREFIX.length))
  } catch {
    return undefined
  }
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (o.v !== 1) return undefined
  if (o.kind !== 'new' && o.kind !== 'live') return undefined
  if (typeof o.title !== 'string' || !o.title.trim()) return undefined
  if (typeof o.url !== 'string' || !isBadgeDropsUrl(o.url)) return undefined
  const flair = typeof o.flair === 'string' ? o.flair : ''
  return {v: 1, kind: o.kind, title: o.title.trim(), url: o.url, flair}
}

export function isBadgeDropsUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'badgedrops.com'
  } catch {
    return false
  }
}

/** Sorts Discord messages oldest first (snowflake IDs, compared as BigInt). */
export function oldestFirst<T extends DiscordMessage>(msgs: readonly T[]): T[] {
  return [...msgs].sort((a, b) => {
    const x = BigInt(a.id)
    const y = BigInt(b.id)
    return x < y ? -1 : x > y ? 1 : 0
  })
}

/** Trims a title to Reddit's 300-character limit. */
export function clampTitle(title: string): string {
  const t = title.replace(/\s+/g, ' ').trim()
  return t.length <= MAX_TITLE ? t : `${t.slice(0, MAX_TITLE - 1).trimEnd()}…`
}

/** Lowercases and strips emoji/symbols so "🟢 Live Now" matches "live now". */
export function normalizeFlair(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Picks the post flair template whose text contains the wanted flair text
 * (case-insensitive, ignoring emoji). Exact matches win over partial ones.
 */
export function pickFlair<T extends {id: string; text: string}>(
  templates: readonly T[],
  wanted: string,
): T | undefined {
  const w = normalizeFlair(wanted)
  if (!w) return undefined
  const exact = templates.find(t => normalizeFlair(t.text) === w)
  return exact ?? templates.find(t => normalizeFlair(t.text).includes(w))
}

/** Redis key that marks a badge link + kind as already posted. */
export function dedupeKey(item: Pick<QueueItem, 'url' | 'kind'>): string {
  return `bdq:posted:${item.kind}:${item.url}`
}
