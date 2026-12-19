// Homepage preview rows, kept fresh automatically:
//   Global badges: the first 5 on the Events page (live first, soonest to
//   end at the top, then upcoming), from api/events.json.
//   Global emotes: the 5 newest, in the order the Discord bot first spotted
//   them (api/announced.json lists them oldest -> newest).
//   Channel badges: a random mix from these channels on every visit.
const MIX_CHANNELS = ["kaicenat", "ishowspeed", "xqc"];
const PREVIEW_COUNT = 5;

const homeStatus = document.getElementById("homeStatus");

function fillRow(rowId, items) {
  const row = document.getElementById(rowId);
  row.replaceChildren();
  for (const item of items.slice(0, PREVIEW_COUNT)) {
    const img = document.createElement("img");
    img.src = item.src;
    img.alt = item.alt;
    img.title = item.alt;
    img.loading = "lazy";
    row.append(img);
  }
  if (!items.length) {
    const note = document.createElement("span");
    note.className = "preview-loading";
    note.textContent = "Nothing to show";
    row.append(note);
  }
}

function rowError(rowId, message) {
  const row = document.getElementById(rowId);
  row.replaceChildren();
  const note = document.createElement("span");
  note.className = "preview-loading";
  note.textContent = message;
  row.append(note);
}

function badgeVersions(sets) {
  const items = [];
  for (const set of sets) {
    for (const version of set.versions) {
      items.push({
        src: version.image_url_2x || version.image_url_1x,
        alt: version.title || set.set_id,
      });
    }
  }
  return items;
}

// Newest first: walk the "first spotted" list backwards and keep what still exists.
function newestFirst(order, byId) {
  const out = [];
  for (let i = (order || []).length - 1; i >= 0; i--) {
    const item = byId.get(order[i]);
    if (item) out.push(item);
  }
  return out;
}

// One shuffled pile per channel, then take from each in turn, so every
// channel shows up in the mix.
function mixChannels(lists) {
  const piles = lists.map((items) => items.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]));
  const out = [];
  while (out.length < PREVIEW_COUNT && piles.some((p) => p.length)) {
    for (const p of piles) if (p.length && out.length < PREVIEW_COUNT) out.push(p.shift());
  }
  return out;
}

// Same order as the Events page: live drops first (soonest to end at the top,
// open-ended last), then upcoming. Returns badge refs, one per badge.
function eventsPageOrder(events) {
  const now = Date.now();
  const status = (e) => {
    const s = Date.parse(e.start), end = e.end ? Date.parse(e.end) : null;
    if (end !== null && end < now) return 2;
    return s <= now ? 0 : 1;
  };
  const endOf = (e) => (e.end ? Date.parse(e.end) : Infinity);
  const seen = new Set();
  return (events || [])
    .filter((e) => e.badge && e.start && status(e) < 2)
    .sort((a, b) => status(a) - status(b) || endOf(a) - endOf(b) || Date.parse(a.start) - Date.parse(b.start))
    .map((e) => e.badge)
    .filter((b) => !seen.has(b.set) && seen.add(b.set));
}

async function load() {
  try {
    const [global, emotes, announced, events, ...channels] = await Promise.allSettled([
      twitchData("/api/badges/global", "/api/global-badges.json"),
      twitchData("/api/emotes/global", "/api/global-emotes.json"),
      fetch("/api/announced.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})),
      fetch("/api/events.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])),
      ...MIX_CHANNELS.map((c) => twitchData(`/api/badges/channel?login=${c}`, `/api/channel-badges/${c}.json`)),
    ]);
    const seen = announced.status === "fulfilled" ? announced.value : {};

    if (global.status === "fulfilled") {
      const sets = global.value.data;
      const byId = new Map(sets.map((s) => [s.set_id, s]));
      const picks = eventsPageOrder(events.status === "fulfilled" ? events.value : [])
        .map((ref) => {
          const set = byId.get(ref.set);
          const ver = set && (set.versions.find((v) => v.id === ref.version) || set.versions[0]);
          return ver ? { ...set, versions: [ver] } : null;
        })
        .filter(Boolean);
      // Fall back to the newest-spotted badges if there's nothing on the calendar.
      const fallback = newestFirst(seen.detected, byId).map((s) => ({ ...s, versions: s.versions.slice(0, 1) }));
      fillRow("globalBadgesRow", badgeVersions(picks.length ? picks : fallback));
    } else rowError("globalBadgesRow", "Couldn't load");

    const channelLists = channels.filter((c) => c.status === "fulfilled").map((c) => badgeVersions(c.value.data || []));
    if (channelLists.length) fillRow("channelBadgesRow", mixChannels(channelLists));
    else rowError("channelBadgesRow", "Couldn't load");

    if (emotes.status === "fulfilled") {
      const list = emotes.value.data;
      const byId = new Map(list.map((e) => [e.id, e]));
      const newest = newestFirst(seen.emotes, byId);
      fillRow(
        "globalEmotesRow",
        (newest.length ? newest : list).map((e) => ({
          src: e.images.url_2x || e.images.url_1x,
          alt: e.name,
        }))
      );
    } else rowError("globalEmotesRow", "Couldn't load");

    if (global.status === "rejected" && /TWITCH_CLIENT_ID/.test(global.reason.message)) {
      homeStatus.textContent =
        "Server isn't connected to Twitch yet — set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET and restart (see README).";
      homeStatus.hidden = false;
    }
  } catch (err) {
    homeStatus.textContent = `Couldn't load data: ${err.message}`;
    homeStatus.hidden = false;
  }
}

load();
