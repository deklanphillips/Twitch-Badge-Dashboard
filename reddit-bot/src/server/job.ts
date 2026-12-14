// Reads new BadgeDrops queue messages from a private Discord channel and posts
// each one to the subreddit this app is installed on.
import {context, reddit, redis, settings} from '@devvit/web/server'
import {
  type DiscordMessage,
  clampTitle,
  dedupeKey,
  oldestFirst,
  parseQueueMessage,
  pickFlair,
} from './queue.ts'

const DISCORD_API = 'https://discord.com/api/v10'
const LAST_ID_KEY = 'bdq:lastId'
/** BadgeDrops' private #reddit-queue channel (used when the setting is empty). */
const DEFAULT_CHANNEL_ID = '1582147206872571975'
/** Never post more than this many items in one run. */
const MAX_POSTS_PER_RUN = 5
/** How long a posted badge link is remembered, to avoid double posting. */
const DEDUPE_SECONDS = 30 * 24 * 60 * 60

export type RunResult = {posted: number; note: string}

export async function checkQueue(): Promise<RunResult> {
  const subredditName = context.subredditName
  if (!subredditName) return done(0, 'no subreddit in context')

  const [token, channelSetting] = await Promise.all([
    settings.get<string>('discordBotToken'),
    settings.get<string>('queueChannelId'),
  ])
  const channelId = channelSetting || DEFAULT_CHANNEL_ID
  if (!token) return done(0, 'discordBotToken secret is not set')
  if (!channelId || !/^\d+$/.test(channelId.trim())) {
    return done(0, 'queueChannelId setting is missing or not a number')
  }

  const lastId = await redis.get(LAST_ID_KEY)

  // First run: remember where the channel is now and post nothing, so an
  // install never floods the subreddit with old announcements.
  if (!lastId) {
    const latest = await discordMessages(token, channelId.trim(), {limit: 1})
    if (!latest.ok) return done(0, latest.note)
    const newest = latest.messages[0]
    await redis.set(LAST_ID_KEY, newest ? newest.id : '0')
    return done(0, `first run; starting after message ${newest?.id ?? '0'}`)
  }

  const page = await discordMessages(token, channelId.trim(), {after: lastId, limit: 50})
  if (!page.ok) return done(0, page.note)
  const messages = oldestFirst(page.messages)
  if (!messages.length) return done(0, 'no new messages')

  let posted = 0
  let flairTemplates: {id: string; text: string}[] | undefined
  for (const msg of messages) {
    const item = parseQueueMessage(msg.content)
    if (item) {
      if (posted >= MAX_POSTS_PER_RUN) {
        // Stop before this message; the next run picks up from here.
        return done(posted, `hit ${MAX_POSTS_PER_RUN}-post limit; rest next run`)
      }
      const key = dedupeKey(item)
      if (await redis.exists(key)) {
        console.log(`skip duplicate ${item.kind} ${item.url}`)
      } else {
        flairTemplates ??= await loadFlairTemplates(subredditName)
        const flair = pickFlair(flairTemplates, item.flair)
        const post = await reddit.submitPost({
          subredditName,
          title: clampTitle(item.title),
          url: item.url,
          ...(flair ? {flairId: flair.id} : {}),
        })
        await redis.set(key, post.id, {
          expiration: new Date(Date.now() + DEDUPE_SECONDS * 1000),
        })
        posted++
        console.log(`posted ${post.id} (${item.kind}) ${item.url}${flair ? ` flair "${flair.text}"` : ''}`)
      }
    }
    // Advance after each handled message so a failure resumes from here.
    await redis.set(LAST_ID_KEY, msg.id)
  }
  return done(posted, `checked ${messages.length} message(s)`)
}

async function loadFlairTemplates(subredditName: string): Promise<{id: string; text: string}[]> {
  try {
    const templates = await reddit.getPostFlairTemplates(subredditName)
    return templates.map(t => ({id: t.id, text: t.text}))
  } catch (err) {
    console.log(`could not load flair templates; posting without flair: ${err}`)
    return []
  }
}

type DiscordPage =
  | {ok: true; messages: DiscordMessage[]}
  | {ok: false; note: string}

async function discordMessages(
  token: string,
  channelId: string,
  query: {after?: string; limit: number},
): Promise<DiscordPage> {
  const params = new URLSearchParams({limit: String(query.limit)})
  if (query.after) params.set('after', query.after)
  const rsp = await fetch(`${DISCORD_API}/channels/${channelId}/messages?${params}`, {
    headers: {Authorization: `Bot ${token}`},
  })
  if (rsp.status === 401 || rsp.status === 403) {
    return {ok: false, note: `Discord refused access (${rsp.status}); check the bot token and that the bot can read the queue channel`}
  }
  if (rsp.status === 429) {
    return {ok: false, note: 'Discord rate limited this request; will retry next run'}
  }
  if (!rsp.ok) return {ok: false, note: `Discord error ${rsp.status}`}
  const body = (await rsp.json()) as unknown
  if (!Array.isArray(body)) return {ok: false, note: 'unexpected Discord response'}
  return {
    ok: true,
    messages: body
      .filter((m): m is DiscordMessage => !!m && typeof m.id === 'string')
      .map(m => ({id: m.id, content: m.content})),
  }
}

function done(posted: number, note: string): RunResult {
  console.log(`[badgedrops-bot] posted ${posted}; ${note}`)
  return {posted, note}
}
