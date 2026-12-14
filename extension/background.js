// BadgeDrops extension background worker: every 2 minutes, read the data
// badgedrops.com already publishes and show a notification for anything new.
// Downloads are conditional ("no-cache"): when a file hasn't changed, the site
// answers "304 Not Modified" in a few hundred bytes instead of resending it.
// Known start times also get their own one-off alarm, so a badge going live is
// announced at that exact minute instead of waiting for the next check.
import { computeUpdates, SITE } from "./logic.js";

const DEFAULTS = { notifyLive: true, notifyBadges: true, notifyEmotes: true };
const ALARM = "badgedrops-check";
const START_PREFIX = "bd-start|";
const CHECK_MINUTES = 2;
const START_LOOKAHEAD_MS = 26 * 60 * 60 * 1000; // schedule starts up to ~a day ahead

async function getJson(path) {
  const res = await fetch(SITE + path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json();
}

async function check() {
  try {
    const [badges, emotes, events] = await Promise.all([
      getJson("/api/global-badges.json"),
      getJson("/api/global-emotes.json"),
      getJson("/api/events.json"),
    ]);
    const settings = await chrome.storage.sync.get(DEFAULTS);
    const { state } = await chrome.storage.local.get("state");
    const result = computeUpdates(state, { badges, emotes, events }, settings);
    for (const n of result.notifications) {
      // The link to open is carried in the notification id, so a click still
      // works after the worker has been shut down and restarted.
      await chrome.notifications.create(`bd|${Date.now()}|${n.kind}|${n.url}`, {
        type: "basic",
        iconUrl: chrome.runtime.getURL("icons/icon128.png"),
        title: n.title,
        message: n.message,
        priority: 1,
      });
    }
    await chrome.storage.local.set({ state: result.state, lastCheck: Date.now() });
    await scheduleStarts(events);
  } catch (err) {
    // Offline or the site is briefly unavailable: try again at the next alarm.
    console.warn("BadgeDrops check failed:", err.message);
  }
}

function schedule() {
  chrome.alarms.create(ALARM, { periodInMinutes: CHECK_MINUTES });
}

// One alarm per upcoming badge start (a few seconds after it), so the
// "now live" alert fires on time. Re-creating an alarm with the same name
// replaces it, so moved dates just move the alarm.
async function scheduleStarts(events) {
  const now = Date.now();
  for (const ev of Array.isArray(events) ? events : []) {
    const start = Date.parse(ev && ev.start);
    const set = ev && ev.badge && ev.badge.set;
    if (!set || isNaN(start) || start <= now || start > now + START_LOOKAHEAD_MS) continue;
    await chrome.alarms.create(START_PREFIX + set, { when: start + 15 * 1000 });
  }
}

chrome.runtime.onInstalled.addListener(() => { schedule(); check(); });
chrome.runtime.onStartup.addListener(() => { schedule(); check(); });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM || alarm.name.startsWith(START_PREFIX)) check();
});

// The Twitch script asks us to close its tab once a "Sync my badges" run has
// saved. Only tabs opened for syncing (marked with ?bdsync) are ever closed.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "bd-close-sync-tab" && sender.tab && /[?&]bdsync\b/.test(sender.url || "")) {
    chrome.tabs.remove(sender.tab.id);
  }
});

chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith("bd|")) return;
  const url = id.split("|").slice(3).join("|");
  if (url.startsWith(SITE)) chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});
