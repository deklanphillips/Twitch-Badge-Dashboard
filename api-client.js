// Shared data loader. In local dev (the Node server) it uses the live API
// route; when hosted statically (GitHub Pages) it reads the prebuilt JSON in
// api/ written by scripts/fetch-data.js. We skip the server attempt entirely
// off localhost so the static host doesn't fire a guaranteed-404 request.
// Clean URL for a badge page (each badge has its own pre-built page there).
// Keep in sync with scripts/badge-path.js.
function badgePath(set, version) {
  const v = version == null || version === "" ? "1" : String(version);
  return `/badge/${encodeURIComponent(set)}/` + (v === "1" ? "" : `${encodeURIComponent(v)}/`);
}

// Plain-English objectives from StreamDatabase data, in its numbered order.
// Each entry is one numbered objective; its parts are alternatives ("or").
// Returns [{ text, unlock: [{ set, title }] }]. Shared by badge and group pages.
function objectiveSteps(win) {
  const fmtDate = (iso) => new Date(iso).toLocaleString(undefined, { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const one = (o) => {
    switch (o.type) {
      case "twitch_subscription": return o.amount > 1 ? `buy ${o.amount} Tier ${o.tier || 1} subs` : `subscribe (Tier ${o.tier || 1})`;
      case "twitch_gift_subscription": return o.amount > 1 ? `gift ${o.amount} Tier ${o.tier || 1} subs` : `gift a Tier ${o.tier || 1} sub`;
      case "twitch_gift_sub_level_counter": return `reach gift sub level ${o.level || 1}`;
      case "twitch_watch": {
        let t = `watch ${o.minutes || 0} minutes`;
        if (o.days > 1) t = `watch ${o.minutes || 0} minutes a day for ${o.days} days`;
        if (o.end) t += ` before ${fmtDate(o.end)}`;
        return t;
      }
      case "twitch_unlock": return `unlock ${(o.unlock || []).map((b) => b.title).join(" or ")}`;
      case "twitch_recap": return "view your Twitch Recap";
      default: return String(o.type || "").replace(/^twitch_/, "").replace(/_/g, " ");
    }
  };
  return ((win && win.objectives) || []).map((grp) => {
    const text = grp.map(one).join(" or ");
    return {
      text: text.charAt(0).toUpperCase() + text.slice(1),
      unlock: grp.flatMap((o) => o.unlock || []),
    };
  });
}

async function twitchData(serverPath, staticPath) {
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname);
  if (isLocal) {
    try {
      const res = await fetch(serverPath, { cache: "no-store" });
      if (res.ok) return res.json();
    } catch { /* fall through to static */ }
  }
  const res = await fetch(staticPath, { cache: "no-store" });
  if (!res.ok) throw new Error(`Could not load data (${res.status})`);
  return res.json();
}
