import { SITE, isLive, badgeUrl } from "./logic.js";

const DEFAULTS = { notifyLive: true, notifyBadges: true, notifyEmotes: true };
const SYNC_URL = "https://www.twitch.tv/popout/officialdmo/chat?bdsync=1";

// One download each of the badge list and drop schedule, shared by the tabs.
const badgesPromise = fetch(`${SITE}/api/global-badges.json`, { cache: "no-store" }).then((r) => r.json());
const eventsPromise = fetch(`${SITE}/api/events.json`, { cache: "no-store" }).then((r) => r.json());

// Badges a regular viewer can earn at any time, outside any drop.
const EARN_ANYTIME = new Set([
  "bits", "sub-gifter", "sub-gift-leader", "bits-leader", "subscriber", "premium", "turbo",
  "predictions", "glhf-pledge", "no_audio", "no_video", "broadcaster", "moderator", "vip",
]);

// ---- Tabs ----
const tabs = [...document.querySelectorAll(".tab")];
for (const tab of tabs) {
  tab.addEventListener("click", () => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    }
  });
}

// ---- Live now ----
function endsLabel(end, now) {
  if (!end) return "Ongoing";
  const ms = Date.parse(end) - now;
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  if (days > 0) return `Ends in ${days}d ${hours}h`;
  if (hours > 0) return `Ends in ${hours}h`;
  return "Ends soon";
}

async function loadLive() {
  const status = document.getElementById("liveStatus");
  const list = document.getElementById("liveList");
  try {
    const [events, badges] = await Promise.all([eventsPromise, badgesPromise]);
    const now = Date.now();
    const sets = new Map((badges.data || []).map((s) => [s.set_id, s]));
    const live = events
      .filter((e) => e.badge && isLive(e, now))
      .sort((a, b) => (a.end ? Date.parse(a.end) : Infinity) - (b.end ? Date.parse(b.end) : Infinity));

    if (!live.length) {
      status.textContent = "No badges are live right now.";
      return;
    }
    status.textContent = `${live.length} badge${live.length === 1 ? "" : "s"} live right now`;
    for (const ev of live) {
      const set = sets.get(ev.badge.set);
      const version = set && (set.versions.find((v) => v.id === ev.badge.version) || set.versions[0]);

      const link = document.createElement("a");
      link.href = badgeUrl(ev.badge.set, ev.badge.version);
      link.target = "_blank";
      link.rel = "noopener";
      if (version) {
        const img = document.createElement("img");
        img.src = version.image_url_2x || version.image_url_1x;
        img.alt = "";
        // Keep the row tidy if Twitch's image server can't be reached.
        img.addEventListener("error", () => { img.style.visibility = "hidden"; });
        link.append(img);
      }
      const text = document.createElement("div");
      const name = document.createElement("div");
      name.className = "live-name";
      name.textContent = ev.name;
      const meta = document.createElement("div");
      meta.className = "live-meta";
      const ends = document.createElement("span");
      ends.className = "live-ends";
      ends.textContent = endsLabel(ev.end, now);
      meta.append(`${ev.requirement || "See badge page"} · `, ends);
      text.append(name, meta);
      link.append(text);

      const item = document.createElement("li");
      item.className = "live-item";
      item.append(link);
      list.append(item);
    }
  } catch {
    status.textContent = "Couldn't reach badgedrops.com. Check your connection and try again.";
  }
}

// ---- Alert switches ----
async function loadSwitches() {
  const settings = await chrome.storage.sync.get(DEFAULTS);
  for (const sw of document.querySelectorAll(".switch")) {
    const key = sw.dataset.key;
    sw.setAttribute("aria-checked", String(settings[key]));
    sw.addEventListener("click", async () => {
      const on = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(on));
      await chrome.storage.sync.set({ [key]: on });
    });
  }
  const { lastCheck } = await chrome.storage.local.get("lastCheck");
  if (lastCheck) {
    const mins = Math.max(0, Math.round((Date.now() - lastCheck) / 60000));
    document.getElementById("lastCheck").textContent =
      `Checks for new drops every 15 minutes. Last checked ${mins === 0 ? "just now" : `${mins} min ago`}.`;
  }
}

// ---- Test notification ----
// Sends a sample alert so people can check notifications actually reach them.
// Always ends by telling the person what happened, and if Chrome accepted the
// notification but nothing showed up, how to unblock it on their computer.
const OS_HELP = {
  win: "Chrome sent it, so Windows is hiding it. Open Windows Settings → System → Notifications: turn Notifications on, make sure Google Chrome is on, and turn off Do not disturb / Focus. Then try again.",
  mac: "Chrome sent it, so macOS is hiding it. Open System Settings → Notifications → Google Chrome: turn on Allow notifications, set the style to Alerts, and turn off Focus. Then try again.",
  cros: "Chrome sent it, so your Chromebook is hiding it. Click the clock, then make sure Do not disturb is off and notifications are allowed for Chrome.",
  linux: "Chrome sent it, so your desktop is hiding it. Check your system's notification settings and Do not disturb.",
};

document.getElementById("testNotification").addEventListener("click", async () => {
  const status = document.getElementById("testStatus");
  status.textContent = "Sending…";
  try {
    if ((await chrome.notifications.getPermissionLevel()) === "denied") {
      status.textContent = "Notifications are blocked for BadgeDrops. Go to chrome://extensions → BadgeDrops → Details → Site settings, allow Notifications, then try again.";
      return;
    }
    // Same id format as real alerts, so clicking it opens the Events page.
    // requireInteraction keeps it on screen until dismissed, so it can't flash past unseen.
    const id = await chrome.notifications.create(`bd|${Date.now()}|test|${SITE}/events`, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title: "BadgeDrops test notification",
      message: "Notifications are working. You'll get alerts like this when a badge goes live.",
      priority: 2,
      requireInteraction: true,
    });
    const shown = id && id in (await chrome.notifications.getAll());
    const { os } = await chrome.runtime.getPlatformInfo();
    status.textContent = shown
      ? `Sent! It should be on your screen now. If you can't see it: ${OS_HELP[os] || OS_HELP.linux}`
      : "Chrome didn't accept the notification. Restart Chrome and try again.";
  } catch (err) {
    status.textContent = `Couldn't send the test notification: ${err && err.message ? err.message : err}`;
  }
});

// ---- My badges ----
// Twitch's badge menu identifies each badge by the ID in its image address;
// the same ID appears in badgedrops.com's global badge list, so we match on it.
let mineView = "have";
let showUnavailable = false;

function catalogFrom(badges) {
  const byId = new Map();
  for (const set of badges.data || []) {
    for (const v of set.versions) {
      const id = ((v.image_url_1x || "").match(/\/badges\/v1\/([0-9a-f-]{36})\//) || [])[1];
      if (id && !byId.has(id)) byId.set(id, { id, set: set.set_id, version: v.id, title: v.title || set.set_id, img: v.image_url_2x || v.image_url_1x });
    }
  }
  return [...byId.values()];
}

async function renderMine() {
  const count = document.getElementById("mineCount");
  const filter = document.getElementById("mineFilter");
  const grid = document.getElementById("mineGrid");
  let catalog;
  try {
    catalog = catalogFrom(await badgesPromise);
  } catch {
    count.textContent = "Couldn't reach badgedrops.com. Check your connection and try again.";
    return;
  }
  const { collection } = await chrome.storage.local.get("collection");
  const owned = new Set(Object.keys((collection && collection.ids) || {}));
  const have = catalog.filter((b) => owned.has(b.id));

  grid.replaceChildren();
  if (!collection) {
    count.textContent = "You haven't synced your badges yet.";
    filter.hidden = true;
    return;
  }
  const mins = Math.max(0, Math.round((Date.now() - collection.syncedAt) / 60000));
  count.replaceChildren(`You have ${have.length} of ${catalog.length} global badges `);
  const when = document.createElement("span");
  when.textContent = `· synced ${mins === 0 ? "just now" : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`}`;
  count.append(when);
  filter.hidden = false;

  const row = (className, child) => {
    const li = document.createElement("li");
    li.className = className;
    li.append(child);
    grid.append(li);
  };
  const section = (title, list) => {
    if (!list.length) return;
    row("mine-section", `${title} (${list.length})`);
    for (const b of list) grid.append(badgeCell(b));
  };

  if (mineView === "have") {
    for (const b of have) grid.append(badgeCell(b));
    return;
  }

  // Missing: what can still be earned first; badges with no current drop
  // stay tucked away, since there's nothing to do about them right now.
  let events = [];
  try { events = await eventsPromise; } catch { /* no schedule: nothing counts as live */ }
  const now = Date.now();
  const liveSets = new Set();
  const soonSets = new Set();
  for (const e of events) {
    if (!e.badge) continue;
    if (isLive(e, now)) liveSets.add(e.badge.set);
    else if (Date.parse(e.start) > now) soonSets.add(e.badge.set);
  }
  const groups = { live: [], soon: [], anytime: [], unavailable: [] };
  for (const b of catalog) {
    if (owned.has(b.id)) continue;
    if (liveSets.has(b.set)) groups.live.push(b);
    else if (soonSets.has(b.set)) groups.soon.push(b);
    else if (EARN_ANYTIME.has(b.set)) groups.anytime.push(b);
    else groups.unavailable.push(b);
  }

  if (!groups.live.length && !groups.soon.length && !groups.anytime.length) {
    row("mine-section", "Nothing left to earn right now!");
  }
  section("Live now", groups.live);
  section("Coming soon", groups.soon);
  section("Earn anytime", groups.anytime);
  if (groups.unavailable.length) {
    if (showUnavailable) {
      section("Not available right now", groups.unavailable);
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = `Show ${groups.unavailable.length} not available right now`;
      btn.addEventListener("click", () => { showUnavailable = true; renderMine(); });
      row("mine-more", btn);
    }
  }
}

function badgeCell(b) {
  const link = document.createElement("a");
  link.href = badgeUrl(b.set, b.version);
  link.target = "_blank";
  link.rel = "noopener";
  link.title = b.title;
  const img = document.createElement("img");
  img.src = b.img;
  img.alt = b.title;
  img.loading = "lazy";
  img.addEventListener("error", () => { img.style.visibility = "hidden"; });
  link.append(img);
  const item = document.createElement("li");
  item.append(link);
  return item;
}

for (const btn of document.querySelectorAll("#mineFilter button")) {
  btn.addEventListener("click", () => {
    mineView = btn.dataset.view;
    for (const b of document.querySelectorAll("#mineFilter button")) b.setAttribute("aria-pressed", String(b === btn));
    renderMine();
  });
}

document.getElementById("syncBadges").addEventListener("click", () => {
  chrome.tabs.create({ url: SYNC_URL });
});

// Refresh the tab if a sync finishes while the popup is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.collection) renderMine();
});

loadLive();
loadSwitches();
renderMine();
