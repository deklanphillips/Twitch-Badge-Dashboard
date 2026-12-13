import { SITE, isLive, badgeUrl } from "./logic.js";

const DEFAULTS = { notifyLive: true, notifyBadges: true, notifyEmotes: true };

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
    const [events, badges] = await Promise.all([
      fetch(`${SITE}/api/events.json`, { cache: "no-store" }).then((r) => r.json()),
      fetch(`${SITE}/api/global-badges.json`, { cache: "no-store" }).then((r) => r.json()),
    ]);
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
document.getElementById("testNotification").addEventListener("click", async () => {
  const status = document.getElementById("testStatus");
  if ((await chrome.notifications.getPermissionLevel()) === "denied") {
    status.textContent = "Notifications are blocked for BadgeDrops. Allow them in Chrome's extension settings, then try again.";
    return;
  }
  // Same id format as real alerts, so clicking it opens the Events page.
  await chrome.notifications.create(`bd|${Date.now()}|test|${SITE}/events`, {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "BadgeDrops test notification",
    message: "Notifications are working. You'll get alerts like this when a badge goes live.",
    priority: 1,
  });
  status.textContent = "Sent! If nothing appeared, check your computer's notification settings for Chrome.";
});

loadLive();
loadSwitches();
