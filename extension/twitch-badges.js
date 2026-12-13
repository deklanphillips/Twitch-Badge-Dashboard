// Runs on twitch.tv. When the viewer's own chat badge menu is open, Twitch
// lists every badge they own as a selectable image (role="radio"). We read
// those images, remember their badge image IDs, and save them for the
// extension's "My badges" tab. Nothing is sent anywhere; it stays in Chrome.
//
// When the tab was opened by "Sync my badges" (?bdsync), we open the badge
// menu ourselves, save, and close the tab. Otherwise we only read the menu
// if the viewer opens it.
(() => {
  const BADGE_IMG = 'img[role="radio"][src*="/badges/v1/"]';
  // The button next to the chat box that opens the badge menu.
  const MENU_BUTTON = 'button[data-a-target="chat-badge-carousel-badge-icon"], button[aria-label="ChatBadgeCarousel"]';
  const syncing = new URLSearchParams(location.search).has("bdsync");
  let banner = null;
  let lastCount = 0;
  let closeTimer = null;
  let fallbackTimer = null;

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

  function askToOpenManually() {
    showBanner("BadgeDrops: click the badge icon next to the chat box to open your badges. (Not logged in to Twitch? Log in first.)");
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
    clearTimeout(fallbackTimer);
    // Merge with earlier syncs, in case the menu shows its badges in parts.
    const { collection } = await chrome.storage.local.get("collection");
    const ids = { ...((collection && collection.ids) || {}), ...found };
    await chrome.storage.local.set({ collection: { ids, syncedAt: Date.now() } });
    const total = Object.keys(ids).length;
    if (syncing) {
      showBanner(`BadgeDrops saved your badges (${total} found). Closing this tab…`);
      // Wait until no more badges appear, then close the sync tab.
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => chrome.runtime.sendMessage({ type: "bd-close-sync-tab" }), 2000);
    } else {
      showBanner(`BadgeDrops saved your badges (${total} found).`);
      setTimeout(() => banner && banner.remove(), 4000);
    }
  }

  let debounce = null;
  new MutationObserver(() => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { if (document.querySelector(BADGE_IMG)) capture(); }, 400);
  }).observe(document.documentElement, { childList: true, subtree: true });

  if (syncing) {
    showBanner("BadgeDrops: syncing your badges…");
    // Chat loads after the page, so wait for the badge button (up to 15s).
    const started = Date.now();
    const waitForButton = setInterval(() => {
      const button = document.querySelector(MENU_BUTTON);
      if (button) {
        clearInterval(waitForButton);
        if (!document.querySelector(BADGE_IMG)) button.click();
        // If no badges show up after clicking, let the viewer do it.
        fallbackTimer = setTimeout(() => { if (!lastCount) askToOpenManually(); }, 6000);
      } else if (Date.now() - started > 15000) {
        clearInterval(waitForButton);
        askToOpenManually();
      }
    }, 500);
  }
})();
