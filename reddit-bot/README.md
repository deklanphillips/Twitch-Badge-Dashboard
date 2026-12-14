# BadgeDrops Bot

BadgeDrops Bot keeps **r/TwitchBadgeDrops** up to date with Twitch badge drops. Whenever
[BadgeDrops](https://badgedrops.com) spots a new Twitch global badge, or a badge drop going
live, this app posts it to the subreddit as a link to that badge's page on badgedrops.com, so
community members can see what's new and how to earn it.

**Who it's for:** the moderators of r/TwitchBadgeDrops (it is built for, and only used in,
that one community) and its members, who get badge news without leaving Reddit.

**Critical operational notes**

- The app posts **only to the subreddit it is installed on**, as the app's own account. It
  never posts, comments or messages anywhere else, and never acts on behalf of any user.
- It only ever posts links to `https://badgedrops.com/...`. Any other link is ignored.
- It posts at most 5 items per run and never posts the same badge announcement twice.
- On the first run after installing, it posts nothing: it only remembers where the queue is,
  so installing never floods the subreddit with old announcements.
- It does not collect, store or process any information about Reddit users.

## How it works

1. BadgeDrops' own Discord bot (run by the BadgeDrops team) writes a short machine-readable
   line to a **private channel in the BadgeDrops Discord server** whenever a badge is added or
   goes live, e.g.
   `BDQ {"v":1,"kind":"live","title":"🟢 LIVE: Witcher Holidays Ciri Twitch Badge","url":"https://badgedrops.com/badge/witcher-holidays-ciri/","flair":"Live Now"}`
2. Every 15 minutes, this app reads new messages from that one channel.
3. For each new announcement it submits a link post with that title and link, and applies
   the subreddit's matching post flair (for example "🟢 Live Now" or "🆕 New Badge") if the
   community has one. Messages that are not in this format are ignored.

## Setup (moderators)

1. Install the app on the subreddit.
2. In the app's **Install Settings** for the subreddit, set **Discord queue channel ID** to
   the ID of the private BadgeDrops queue channel (Discord: Settings → Advanced → Developer
   Mode, then right-click the channel → Copy Channel ID).
3. The developer sets the Discord bot token once with
   `npx devvit settings set discordBotToken`. It is stored as an encrypted app secret.
4. Optional: create post flairs named "Live Now" and "New Badge" (emoji are fine). The app
   matches them by name, ignoring emoji and capitalization.

## Using it

- It runs on its own every 15 minutes; nothing else is needed.
- To post right away (handy for testing), open the subreddit's mod menu (⋯) and choose
  **BadgeDrops bot: check now**. A message shows how many posts were made, or why none were.
- Problems (for example, a wrong channel ID or token) are shown in that message and in the
  app logs (`npx devvit logs r/TwitchBadgeDrops`).

## Fetch Domains

The following domains are requested for this app:

- `discord.com` - Reads new-badge announcements that BadgeDrops' own Discord bot posts to a
  private channel in the BadgeDrops Discord server. The app only reads that one channel, using
  the BadgeDrops server's own bot token, and only uses the badge title, link and flair name in
  each announcement. Nothing is sent to Discord except the read request.

## Terms and privacy

- Terms of Service: https://badgedrops.com/terms
- Privacy Policy: https://badgedrops.com/privacy

BadgeDrops is a fan-made project and is not affiliated with or endorsed by Twitch.
