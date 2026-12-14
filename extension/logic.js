// Pure notification logic for the BadgeDrops extension (no chrome.* calls),
// so it can be tested on its own. Given what we saw last time and the
// current data from badgedrops.com, decide which notifications to show.

export const SITE = "https://badgedrops.com";

// A badge counts as live from its start until its end (or forever, if open-ended).
export function isLive(ev, now) {
  const start = Date.parse(ev.start);
  const end = ev.end ? Date.parse(ev.end) : Infinity;
  return !isNaN(start) && start <= now && now < end;
}

export function badgeUrl(set, version = "1") {
  // Clean badge page URL (matches badgePath() on the site).
  const v = version == null || version === "" ? "1" : String(version);
  return `${SITE}/badge/${encodeURIComponent(set)}/` + (v === "1" ? "" : `${encodeURIComponent(v)}/`);
}

// Several items found in one check become one notification, not a flood.
function bundle(kind, items, url) {
  if (!items.length) return [];
  if (items.length === 1) return [{ kind, title: items[0].title, message: items[0].message, url: items[0].url }];
  const names = items.map((i) => i.name);
  const shown = names.slice(0, 4).join(", ") + (names.length > 4 ? ` +${names.length - 4} more` : "");
  const titles = { live: `${items.length} badges are live now`, badge: `${items.length} new Twitch badges`, emote: `${items.length} new Twitch emotes` };
  return [{ kind, title: titles[kind], message: shown, url }];
}

// state:    { seeded, seenBadges[], seenEmotes[], liveNotified[] }
// data:     { badges: global-badges.json, emotes: global-emotes.json, events: events.json }
// settings: { notifyLive, notifyBadges, notifyEmotes }
export function computeUpdates(state, data, settings, now = Date.now()) {
  const badgeSets = (data.badges && data.badges.data) || [];
  const emotes = (data.emotes && data.emotes.data) || [];
  const events = Array.isArray(data.events) ? data.events : [];

  const liveNow = events.filter((e) => e.badge && isLive(e, now));
  const next = {
    seeded: true,
    seenBadges: badgeSets.map((s) => s.set_id),
    seenEmotes: emotes.map((e) => e.id),
    // Keep only badges that are still live, so the list can't grow forever.
    liveNotified: liveNow.map((e) => e.badge.set),
  };

  // First run: remember everything as-is without notifying, so installing
  // the extension doesn't fire a notification for every existing badge.
  if (!state || !state.seeded) return { notifications: [], state: next };

  const seenBadges = new Set(state.seenBadges || []);
  const seenEmotes = new Set(state.seenEmotes || []);
  const liveBefore = new Set(state.liveNotified || []);

  const newBadges = badgeSets.filter((s) => !seenBadges.has(s.set_id)).map((s) => {
    const v = s.versions[0] || {};
    const name = v.title || s.set_id;
    return { name, title: `New Twitch badge: ${name}`, message: v.description || "A new global badge was just added.", url: badgeUrl(s.set_id, v.id) };
  });
  const newEmotes = emotes.filter((e) => !seenEmotes.has(e.id)).map((e) => ({
    name: e.name, title: `New Twitch emote: ${e.name}`, message: "A new global emote was just added.", url: `${SITE}/emote?id=${encodeURIComponent(e.id)}`,
  }));
  const newlyLive = liveNow.filter((e) => !liveBefore.has(e.badge.set)).map((e) => ({
    name: e.name, title: `Live now: ${e.name}`, message: e.requirement ? `Earn it: ${e.requirement}` : "This badge is live now.", url: badgeUrl(e.badge.set, e.badge.version),
  }));

  const notifications = [
    ...(settings.notifyLive ? bundle("live", newlyLive, `${SITE}/events`) : []),
    ...(settings.notifyBadges ? bundle("badge", newBadges, `${SITE}/badges`) : []),
    ...(settings.notifyEmotes ? bundle("emote", newEmotes, `${SITE}/emotes`) : []),
  ];
  return { notifications, state: next };
}
