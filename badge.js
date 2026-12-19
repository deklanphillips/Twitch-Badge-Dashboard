// Each badge has its own pre-built page at a clean URL (/badge/<set>/), which
// sets window.BADGE_PAGE. Old links (/badge?set=…&version=…) are sent there.
const params = new URLSearchParams(location.search);
const prebuilt = window.BADGE_PAGE || null;
const setId = prebuilt ? prebuilt.set : params.get("set");
const versionId = prebuilt ? prebuilt.version : (params.get("version") || (setId ? "1" : null));
if (!prebuilt && setId) location.replace(badgePath(setId, versionId) + location.hash);

const detail = document.getElementById("badgeDetail");
const statusMessage = document.getElementById("statusMessage");
const breadcrumb = document.getElementById("breadcrumb");

// Twitch slugifies a category by its NAME: strip apostrophes/quotes entirely
// (so "Dragon's Dogma II" -> "dragons-dogma-ii", not "dragon-s-..."), then turn
// each run of other non-alphanumerics into a single "-", e.g. "Pokémon GO" ->
// "pok-mon-go". StreamDatabase's own slugs are unreliable (typos, truncation,
// empty), so always derive from the name.
function twitchCategorySlug(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/["'‘’]+/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
function twitchCategoryUrl(name) {
  return `https://www.twitch.tv/directory/category/${twitchCategorySlug(name)}?filter=drops`;
}

function field(label, value) {
  const wrap = document.createElement("div");
  wrap.className = "detail-field";
  const l = document.createElement("p");
  l.className = "detail-label";
  l.textContent = label;
  const v = document.createElement("p");
  v.className = "detail-value";
  v.textContent = value || "N/A";
  wrap.append(l, v);
  return wrap;
}

function chip(text, muted = false) {
  const el = document.createElement("span");
  el.className = muted ? "avail-chip muted" : "avail-chip";
  el.textContent = text;
  return el;
}

function availRow(label, value) {
  const row = document.createElement("div");
  row.className = "avail-row";
  const l = document.createElement("p");
  l.className = "detail-label";
  l.textContent = label;
  const v = document.createElement("p");
  v.className = "detail-value";
  v.textContent = value;
  row.append(l, v);
  return row;
}

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: "long", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit",
});

async function load() {
  if (!prebuilt && setId) return; // redirecting to the badge's own page
  if (!setId || !versionId) {
    statusMessage.textContent = "No badge specified.";
    return;
  }

  try {
    const data = await twitchData("/api/badges/global", "/api/global-badges.json");

    const set = data.data.find((s) => s.set_id === setId);
    if (!set) throw new Error(`Badge set "${setId}" not found.`);

    const version = set.versions.find((v) => v.id === versionId);
    if (!version) throw new Error(`Version "${versionId}" not found in set "${setId}".`);

    breadcrumb.textContent = `HOME / TWITCH / GLOBAL-BADGES / ${setId.toUpperCase()} / ${versionId}`;
    if (!prebuilt) document.title = `${version.title || setId} — BadgeDrops`;

    // Auto-detected events carry confirmed dates for badges that aren't in the
    // imported availability data (e.g. EWC, campaign badges). Build an
    // availability object from a matching confirmed auto-event so those detail
    // pages still show a full Availability section.
    let autoSdb = null;
    try {
      const res = await fetch("/api/auto-events.json", { cache: "no-store" });
      if (res.ok) {
        const ev = (await res.json()).find(
          (e) => e.badge && e.badge.set === setId && e.confirmed !== false && e.start
        );
        if (ev) {
          const r = (ev.requirement || "").toLowerCase();
          const wm = r.match(/(\d+)\s*(hour|minute)/);
          const place = ev.where && ev.where.url
            ? { name: ev.channel || ev.where.label, href: ev.where.url }
            : null;
          autoSdb = { avail: [{
            start: ev.start,
            end: ev.end || null,
            subscription: /\bsub|gift/.test(r),
            subscriptionGift: /gift|\bsub/.test(r),
            bits: /\bbit|cheer/.test(r),
            watch: /watch/.test(r),
            watchMinutes: wm ? (wm[2] === "hour" ? +wm[1] * 60 : +wm[1]) : 0,
            clip: /clip/.test(r),
            turbo: false,
            twitchcon: /twitchcon/.test(r),
            categories: place && (!ev.where || ev.where.type === "category") ? [place] : undefined,
            channels: place && ev.where && ev.where.type === "channel" ? [place] : undefined,
          }] };
        }
      }
    } catch { /* no auto-events file — fine */ }

    // Size previews
    // Pre-built pages already contain a plain version of these sections (so
    // search engines can read them); swap in the full live version.
    const sizePreviews = document.getElementById("sizePreviews");
    sizePreviews.replaceChildren();
    for (const [label, url] of [
      ["1x", version.image_url_1x],
      ["2x", version.image_url_2x],
      ["4x", version.image_url_4x],
    ]) {
      if (!url) continue;
      const wrap = document.createElement("div");
      wrap.className = "size-wrap";
      const img = document.createElement("img");
      img.src = url;
      img.alt = `${version.title} ${label}`;
      img.className = `badge-preview-${label.replace("x", "")}`;
      const lbl = document.createElement("span");
      lbl.textContent = label.toUpperCase();
      wrap.append(img, lbl);
      sizePreviews.append(wrap);
    }

    // Metadata fields
    const detailFields = document.getElementById("detailFields");
    detailFields.replaceChildren();
    detailFields.append(
      field("Title", version.title),
      field("Description", version.description),
      field("Set ID", set.set_id),
      field("Version ID", version.id),
      field("Click Action", version.click_action),
    );
    if (version.click_url) {
      const wrap = document.createElement("div");
      wrap.className = "detail-field";
      const lbl = document.createElement("p");
      lbl.className = "detail-label";
      lbl.textContent = "Click URL";
      const v = document.createElement("p");
      v.className = "detail-value";
      const a = document.createElement("a");
      a.href = version.click_url;
      a.target = "_blank";
      a.rel = "noopener";
      a.className = "detail-link";
      a.textContent = version.click_url;
      v.append(a);
      wrap.append(lbl, v);
      detailFields.append(wrap);
    } else {
      detailFields.append(field("Click URL", null));
    }

    // Match against local event data
    const eventInfo = document.getElementById("eventInfo");
    const matchedEvents = typeof BADGE_EVENTS !== "undefined"
      ? BADGE_EVENTS.filter((e) =>
          e.name.toLowerCase().includes((version.title || "").toLowerCase()) ||
          (version.description || "").toLowerCase().includes(e.name.toLowerCase())
        )
      : [];

    // Availability section — from matched event if any, otherwise show API data
    const availSection = document.createElement("div");
    availSection.className = "avail-section";
    const availTitle = document.createElement("h2");
    availTitle.className = "section-heading";
    availTitle.textContent = "Availability";
    availSection.append(availTitle);

    // Exact availability data (dates, earn methods, categories) when we have it.
    // Prefer the imported availability only when it actually has a window;
    // otherwise use the auto-events window so a bare {added} entry can't hide it.
    const imported = typeof BADGE_AVAILABILITY !== "undefined" ? BADGE_AVAILABILITY[setId] : null;
    const sdb = (imported && imported.avail) ? imported : (autoSdb || imported);
    if (sdb && sdb.earned) detailFields.append(field("Times Earned", sdb.earned.toLocaleString()));

    if (sdb && sdb.avail) {
      for (const a of sdb.avail) {
        if (a.start) {
          const chips = document.createElement("div");
          chips.className = "avail-chips";
          chips.append(
            chip(`From: ${dateFmt.format(new Date(a.start))}`),
            chip(`To: ${dateFmt.format(new Date(a.end))}`)
          );
          availSection.append(chips);
        }

        // Shown right under the dates, before the (often long) category list.
        // Full objectives, numbered like StreamDatabase ("1. … 2. …"), with
        // links to any badge that has to be unlocked first.
        const steps = objectiveSteps(a);
        if (steps.length) {
          const box = document.createElement("div");
          box.className = "objectives";
          const lbl = document.createElement("p");
          lbl.className = "detail-label";
          lbl.textContent = "How to earn";
          const ol = document.createElement("ol");
          ol.className = "obj-list";
          for (const st of steps) {
            const li = document.createElement("li");
            if (st.unlock.length && /^Unlock /.test(st.text)) {
              li.append("Unlock ");
              st.unlock.forEach((u, i) => {
                if (i) li.append(" or ");
                const link = document.createElement("a");
                link.className = "detail-link";
                link.href = badgePath(u.set, "1");
                link.textContent = u.title;
                li.append(link);
              });
            } else {
              li.textContent = st.text;
            }
            ol.append(li);
          }
          box.append(lbl, ol);
          if (a.chance > 1) {
            const note = document.createElement("p");
            note.className = "obj-note";
            note.textContent = `1 in ${a.chance} chance to unlock`;
            box.append(note);
          }
          availSection.append(box);
        }

        for (const place of [...(a.categories || []), ...(a.channels || [])]) {
          const isChannel = a.channels && a.channels.includes(place);
          const whereWrap = document.createElement("div");
          whereWrap.className = "where-earn";
          const whereLabel = document.createElement("p");
          whereLabel.className = "detail-label";
          whereLabel.textContent = isChannel ? "Earned on channel" : "Earned in category";
          const whereLink = document.createElement("a");
          whereLink.className = "where-link";
          // Channels keep their real profile URL; categories are rebuilt from
          // the name so an unreliable upstream slug can't 404.
          whereLink.href = isChannel ? place.href : twitchCategoryUrl(place.name);
          whereLink.target = "_blank";
          whereLink.rel = "noopener";
          whereLink.textContent = `${place.name} ↗`;
          whereWrap.append(whereLabel, whereLink);
          availSection.append(whereWrap);
        }

        // Campaigns with a huge eligible-channel list link to our own stream.
        if (a.broadChannels) {
          const whereWrap = document.createElement("div");
          whereWrap.className = "where-earn";
          const whereLabel = document.createElement("p");
          whereLabel.className = "detail-label";
          whereLabel.textContent = "Watch on Twitch";
          const whereLink = document.createElement("a");
          whereLink.className = "where-link";
          whereLink.href = "https://www.twitch.tv/transforms";
          whereLink.target = "_blank";
          whereLink.rel = "noopener";
          whereLink.textContent = "twitch.tv/transforms ↗";
          whereWrap.append(whereLabel, whereLink);
          availSection.append(whereWrap);
        }

        const grid = document.createElement("div");
        grid.className = "avail-grid";
        grid.append(
          availRow("Subscription", a.subscription ? "Yes" : "No"),
          availRow("Subscription (Gift)", a.subscriptionGift ? "Yes" : "No"),
          availRow("Bits", a.bits ? "Yes" : "No"),
          availRow("Watch", a.watch ? (a.watchMinutes ? `Yes — ${a.watchMinutes} minutes` : "Yes") : "No"),
          availRow("Clip", a.clip ? "Yes" : "No"),
          availRow("Turbo", a.turbo ? "Yes" : "No"),
          availRow("TwitchCon", a.twitchcon ? "Yes" : "No"),
        );
        availSection.append(grid);
      }
      if (version.description) {
        const ctxSection = document.createElement("div");
        ctxSection.className = "avail-section ctx-section";
        const ctxTitle = document.createElement("h2");
        ctxTitle.className = "section-heading";
        ctxTitle.textContent = "Context";
        const ctxBody = document.createElement("p");
        ctxBody.className = "ctx-body";
        ctxBody.textContent = version.description;
        ctxSection.append(ctxTitle, ctxBody);
        availSection.append(ctxSection);
      }
    } else if (matchedEvents.length) {
      for (const ev of matchedEvents) {
        const start = new Date(ev.start);
        const end = new Date(ev.end);
        const chips = document.createElement("div");
        chips.className = "avail-chips";
        chips.append(chip(`From: ${dateFmt.format(start)}`), chip(`To: ${dateFmt.format(end)}`));
        availSection.append(chips);

        // Where to earn: link to the Twitch category or specific streamer
        if (ev.where) {
          const whereWrap = document.createElement("div");
          whereWrap.className = "where-earn";
          const whereLabel = document.createElement("p");
          whereLabel.className = "detail-label";
          whereLabel.textContent = ev.where.type === "channel" ? "Earned on channel" : "Earned in";
          const whereLink = document.createElement("a");
          whereLink.className = "where-link";
          whereLink.href = ev.where.url;
          whereLink.target = "_blank";
          whereLink.rel = "noopener";
          whereLink.textContent = `${ev.where.label} ↗`;
          whereWrap.append(whereLabel, whereLink);
          availSection.append(whereWrap);
        }

        const grid = document.createElement("div");
        grid.className = "avail-grid";

        const requirement = ev.requirement.toLowerCase();
        const isWatch = requirement.includes("watch");
        const isBits = requirement.includes("bit");
        const isSub = requirement.includes("sub") || requirement.includes("gift");

        grid.append(
          availRow("Subscription", isSub ? `Yes` : "No"),
          availRow("Subscription (Prime)", "No"),
          availRow("Subscription (Gift)", isSub ? "Yes" : "No"),
          availRow("Bits", isBits ? "Yes" : "No"),
          availRow("Watch", isWatch ? `Yes — ${ev.requirement}` : "No"),
          availRow("Clip", "No"),
          availRow("Turbo", "No"),
          availRow("TwitchCon", "No"),
        );

        if (ev.description) {
          const ctxSection = document.createElement("div");
          ctxSection.className = "avail-section ctx-section";
          const ctxTitle = document.createElement("h2");
          ctxTitle.className = "section-heading";
          ctxTitle.textContent = "Context";
          const ctxBody = document.createElement("p");
          ctxBody.className = "ctx-body";
          ctxBody.textContent = ev.description;
          ctxSection.append(ctxTitle, ctxBody);
          availSection.append(grid, ctxSection);
        } else {
          availSection.append(grid);
        }
      }
    } else {
      // No local event match — show a generic availability note from description
      const note = document.createElement("p");
      note.className = "ctx-body";
      note.textContent = version.description
        ? version.description
        : "No availability details found for this badge. Add an entry to data.js to enrich this page.";
      availSection.append(note);

      // Fallback: parse the category name from the Twitch description, or skip
      // entirely for built-in badges that don't relate to a game/category.
      const BUILTIN_SETS = new Set([
        "broadcaster", "moderator", "subscriber", "sub-gifter", "sub-gift-leader",
        "bits", "bits-leader", "bits-charity", "clip-cheer", "turbo", "partner",
        "premium", "staff", "admin", "global_mod", "hype-train", "predictions",
        "moments", "no_audio", "no_video", "vip", "ambassador", "twitchcon",
        "overwatch-league-2019", "game-developer-conference", "twitch-recap-2023",
      ]);

      // TwitchCon badges are skipped except 2026, which is still earnable by
      // buying a TwitchCon ticket.
      const isOldTwitchCon = /twitchcon/i.test(set.set_id) && !set.set_id.includes("2026");
      const desc = version.description || "";
      // Donation/charity badges aren't tied to a game category either.
      const isDonation = /\bdonat|charity|for good\b/i.test(desc);
      if (!BUILTIN_SETS.has(set.set_id) && !/staff|leader|clips?-|twitchiversary|intern|social-media/i.test(set.set_id) && !isOldTwitchCon && !isDonation) {
        // Try to extract the category name from common description phrasings:
        // "in the X category" / "in the X game" / "to a(n) X streamer"
        const catMatch =
          desc.match(/\bin the (.+?) category\b/i) ||
          desc.match(/\bin the ([^,.!?]+?) game\b/i) ||
          desc.match(/\bto an? ([^,.!?]+?) streamer/i) ||
          desc.match(/\b(?:playing|watching) (?:\d+ (?:minutes?|hours?) of )?([^,.!?]+?)(?: during| at| on| in\b| streams?\b|[,.!?]|$)/i);
        const whereWrap = document.createElement("div");
        whereWrap.className = "where-earn";
        const whereLabel = document.createElement("p");
        whereLabel.className = "detail-label";
        const whereLink = document.createElement("a");
        whereLink.className = "where-link";
        whereLink.target = "_blank";
        whereLink.rel = "noopener";

        if (catMatch) {
          const catName = catMatch[1].trim();
          whereLabel.textContent = "Earned in category";
          whereLink.href = twitchCategoryUrl(catName);
          whereLink.textContent = `${catName} category ↗`;
        } else {
          whereLabel.textContent = "Find on Twitch";
          whereLink.href = `https://www.twitch.tv/search?term=${encodeURIComponent(version.title || set.set_id)}`;
          whereLink.textContent = `Search "${version.title || set.set_id}" on Twitch ↗`;
        }
        whereWrap.append(whereLabel, whereLink);
        availSection.append(whereWrap);
      }
    }

    eventInfo.replaceChildren(availSection);
    statusMessage.hidden = true;
    detail.hidden = false;

  } catch (err) {
    statusMessage.textContent = err.message.includes("TWITCH_CLIENT_ID")
      ? "Server isn't connected to Twitch yet — set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET and restart (see README)."
      : `Couldn't load badge: ${err.message}`;
  }
}

load();
