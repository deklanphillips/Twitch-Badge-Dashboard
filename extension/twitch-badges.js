// Runs on twitch.tv. When the viewer opens their own chat badge menu, Twitch
// lists every badge they own as a selectable image (role="radio"). We read
// those images, remember their badge image IDs, and save them for the
// extension's "My badges" tab. Nothing is sent anywhere; it stays in Chrome.
(() => {
  const BADGE_IMG = 'img[role="radio"][src*="/badges/v1/"]';
  const syncing = new URLSearchParams(location.search).has("bdsync");
  let banner = null;
  let lastCount = 0;

  function showBanner(text) {
    if (!banner) {
      banner = document.createElement("div");
      banner.setAttribute("role", "status");
      // Inline styles with all:initial so Twitch's CSS can't restyle it.
      banner.style.cssText = "all:initial;position:fixed;top:12px;left:50%;transform:translateX(-50%);" +
        "z-index:2147483647;max-width:90vw;padding:10px 14px;border-radius:8px;background:#9147ff;" +
        "color:#fff;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4);";
      document.documentElement.append(banner);
    }
    banner.textContent = text;
  }

  async function capture() {
    const found = {};
    for (const img of document.querySelectorAll(BADGE_IMG)) {
      const id = (img.src.match(/\/badges\/v1\/([0-9a-f-]{36})\//) || [])[1];
      if (id) found[id] = img.alt || "";
    }
    const count = Object.keys(found).length;
    if (!count || count === lastCount) return;
    lastCount = count;
    // Merge with earlier syncs, in case the menu shows its badges in parts.
    const { collection } = await chrome.storage.local.get("collection");
    const ids = { ...((collection && collection.ids) || {}), ...found };
    await chrome.storage.local.set({ collection: { ids, syncedAt: Date.now() } });
    showBanner(`BadgeDrops saved your badges (${Object.keys(ids).length} found). You can close this tab.`);
  }

  if (syncing) showBanner("BadgeDrops: click the badge icon next to the chat box to open your badges.");

  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (document.querySelector(BADGE_IMG)) capture(); }, 400);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
