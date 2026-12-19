// Non-destructive merge of a StreamDatabase global-badges HTML snapshot into
// availability-data.js. Only adds NEW badges and updates badges whose data
// actually CHANGED; every unchanged entry is left exactly as-is (same order,
// same formatting), so git shows a minimal diff.
//
// Usage:  node scripts/merge-availability.js path/to/snapshot.html
//
// Re-run after uploading a fresh snapshot. Manual edits to unchanged badges
// are preserved because we never touch entries that match the snapshot.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SKIP = /staff|leader|clips?-|twitchiversary|intern|social-media|moderator|subscriber|bits|broadcaster|predictions|hype-train|no_audio|no_video|prime|turbo|partner/i;

function parseSnapshot(htmlPath) {
  const html = fs.readFileSync(htmlPath, "utf8");
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Could not find __NEXT_DATA__ in HTML.");
  const data = JSON.parse(m[1]);
  const findKey = (o, key) => {
    if (!o || typeof o !== "object") return null;
    if (key in o) return o[key];
    for (const k in o) { const r = findKey(o[k], key); if (r) return r; }
    return null;
  };
  // Two export shapes are supported:
  //   Global Badges page: props...twitchGlobalBadges = [{current, availability}]
  //   Events page:        props...initialData = [{ ..., twitch_global_badges }]
  // For the Events shape, flatten to badges and merge windows for badges that
  // appear across multiple events (e.g. multi-phase drops).
  let arr = findKey(data.props, "twitchGlobalBadges");
  if (!arr) {
    // The Events export has been shipped under a few key names over time:
    // initialData (older) and initialEvents (current).
    const events = findKey(data.props, "initialData") || findKey(data.props, "initialEvents");
    if (!events) throw new Error("Neither twitchGlobalBadges, initialData, nor initialEvents found in snapshot.");
    const byId = new Map();
    for (const ev of events) {
      for (const b of ev.twitch_global_badges || []) {
        const id = b.current && b.current.set_id;
        if (!id) continue;
        if (!byId.has(id)) {
          byId.set(id, { current: b.current, availability: [...(b.availability || [])], history: b.history || [] });
        } else {
          const seen = byId.get(id);
          for (const a of b.availability || []) {
            const dup = seen.availability.some((x) => x.start_at_date === a.start_at_date && x.end_at_date === a.end_at_date);
            if (!dup) seen.availability.push(a);
          }
        }
      }
    }
    arr = [...byId.values()];
  }

  const out = {};
  for (const b of arr) {
    const set_id = b.current.set_id;
    if (SKIP.test(set_id)) continue;
    const added = (b.history || [])[0]?.timestamp || null;
    const entry = { added };
    if (b.availability && b.availability.length) {
      entry.avail = b.availability.map((a) => {
        const o = {
          start: a.start_at_date ? a.start_at_date + "T" + (a.start_at_time || "00:00:00").replace(".000", "") + "Z" : null,
          end: a.end_at_date ? a.end_at_date + "T" + (a.end_at_time || "23:59:59").replace(".999", "") + "Z" : null,
          subscription: !!a.subscription, subscriptionGift: !!a.subscription_gift,
          bits: !!a.bits, watch: !!a.watch, watchMinutes: a.watch_minutes || 0,
          clip: !!a.clip, turbo: !!a.turbo, twitchcon: !!a.twitchcon,
        };
        // Full objective list, as StreamDatabase shows it ("1. … • 2. …"):
        // each inner list is one numbered objective whose items are
        // alternatives ("sub or gift a sub"). Kept small and free of
        // contributor details. twitch_unlock = needs another badge first.
        const objectives = (a.objectives || []).map((grp) => (grp || []).map(cleanObjective).filter(Boolean)).filter((g) => g.length);
        if (objectives.length) o.objectives = objectives;
        if (a.chance_denominator > 1) o.chance = a.chance_denominator;
        const cats = (a.categories || []).map((c) => ({ name: c.game?.name || c.category?.name || "", href: c.href || "" })).filter((c) => c.name);
        if (cats.length) o.categories = cats;
        const chans = (a.channels || []).map((c) => ({ name: c.user?.display_name || c.user?.login || "", href: "https://www.twitch.tv/" + (c.user?.login || "") })).filter((c) => c.name);
        // EWC lists ~1,387 eligible channels per tier — don't store them all;
        // flag it so the detail page links to our own stream instead. Every
        // other badge keeps its normal channel list.
        if (chans.length) {
          if (/^ewc-2026-/i.test(set_id)) o.broadChannels = true;
          else o.channels = chans;
        }
        return o;
      // Drop empty windows (no dates, no categories, no channels) — sparse
      // exports emit these and they carry no information worth merging.
      }).filter((o) => o.start || o.categories || o.channels);
      if (!entry.avail.length) delete entry.avail;
    }
    out[set_id] = entry;
  }
  return out;
}

function cleanObjective(o) {
  if (!o || !o.type) return null;
  const c = { type: o.type };
  for (const k of ["minutes", "days", "tier", "amount", "level"]) if (o[k] != null) c[k] = o[k];
  if (o.end_at_date) c.end = o.end_at_date + "T" + (o.end_at_time || "00:00") + "Z";
  if (Array.isArray(o.twitch_global_chat_badges)) {
    c.unlock = o.twitch_global_chat_badges
      .map((b) => ({ set: b.set_id, title: (b.version && b.version.title) || b.set_id }))
      .filter((b) => b.set);
  }
  return c;
}

// Pull every StreamDatabase event from an Events snapshot. Each event is one
// campaign bundle (often one evolution line). Returns
// [{ label, start, catKey, badges: [{ set, needs: [set_id…] }] }].
// Safe/best-effort: unknown structure yields []. (Global Badges exports have no
// events, so they produce no bundles.)
function parseEventBundles(htmlPath) {
  try {
    const html = fs.readFileSync(htmlPath, "utf8");
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return [];
    const data = JSON.parse(m[1]);
    const findKey = (o, key) => {
      if (!o || typeof o !== "object") return null;
      if (key in o) return o[key];
      for (const k in o) { const r = findKey(o[k], key); if (r) return r; }
      return null;
    };
    const events = findKey(data.props, "initialData") || findKey(data.props, "initialEvents");
    if (!Array.isArray(events)) return [];
    const bundles = [];
    for (const ev of events) {
      const badges = (ev.twitch_global_badges || []).filter((b) => b.current && b.current.set_id).map((b) => {
        const a = (b.availability || [])[0] || {};
        const needs = (a.objectives || []).flat()
          .filter((o) => o && o.type === "twitch_unlock")
          .flatMap((o) => (o.twitch_global_chat_badges || []).map((x) => x.set_id))
          .filter(Boolean);
        const cats = (a.categories || []).map((c) => (c.game && c.game.name) || (c.category && c.category.name)).filter(Boolean).sort();
        const start = a.start_at_date ? a.start_at_date + "T" + (a.start_at_time || "00:00") : null;
        return { set: b.current.set_id, needs, start, cats };
      });
      if (!badges.length) continue;
      const label = [ev.title, ev.name, ev.slug].find((x) => typeof x === "string" && x.trim()) || null;
      // A bundle's "drop" identity: shared start time + identical category list.
      const first = badges[0];
      const same = badges.every((b) => b.start === first.start && b.cats.join("|") === first.cats.join("|"));
      bundles.push({
        label: label ? label.trim() : null,
        badges,
        start: same ? first.start : null,
        catKey: same && first.cats.length ? first.cats.join("|") : null,
        cats: first.cats,
      });
    }
    return bundles;
  } catch { return []; }
}

// Which earn-requirement a badge uses — independent badges only group with
// others sharing it. Badges in an evolution chain ignore this (see below).
function requirementKey(entry) {
  const a = entry && entry.avail && entry.avail[0];
  if (!a) return null;
  if (a.subscription || a.subscriptionGift) return "sub";
  if (a.watch) return "watch";
  if (a.bits) return "bits";
  if (a.twitchcon) return "attend";
  const t = a.objectives && a.objectives[0] && a.objectives[0][0] && a.objectives[0][0].type;
  return t || null;
}

const slugify = (s) => String(s || "").toLowerCase().replace(/["'‘’]+/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const md5 = (s) => crypto.createHash("md5").update(s).digest("hex").slice(0, 8);

// Build auto-groups.js. The rule, per StreamDatabase event:
//   1. Evolution chains stay together: a badge that needs another one in the
//      same event unlocked first (Slowbro needs Slowpoke) is one unit with it.
//   2. Independent badges split by requirement (Alien Isolation: one watch
//      badge, one sub badge -> separate).
//   3. Events that are the same drop (same start time AND identical category
//      list) and resolve to a single unit merge into one campaign bar
//      (e.g. the Pokémon evolution lines), each event kept as a "line".
// A bar needs >= 2 badges. Deterministic, so an unchanged snapshot produces an
// identical file. Also writes, for every badge in any event, which line it is
// in and its stage, so campaign pages can list badges by evolution line.
function writeAutoGroups(merged, bundles) {
  const units = [];            // { sets, rq, bundle }
  const lineOf = {};           // set -> { line, stage }
  for (const bundle of bundles) {
    const inBundle = new Set(bundle.badges.map((b) => b.set));
    // Union-find over unlock links inside this event.
    const parent = {};
    const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    for (const b of bundle.badges) parent[b.set] = b.set;
    for (const b of bundle.badges) for (const n of b.needs) if (inBundle.has(n)) parent[find(b.set)] = find(n);
    // Stage = how many in-event unlocks deep a badge is (root = 0).
    const needsOf = Object.fromEntries(bundle.badges.map((b) => [b.set, b.needs.filter((n) => inBundle.has(n))]));
    const stage = (s, seen = new Set()) => (seen.has(s) || !needsOf[s].length ? 0 : 1 + Math.max(...needsOf[s].map((n) => stage(n, new Set([...seen, s])))));
    for (const b of bundle.badges) lineOf[b.set] = { line: bundle.label || "Campaign", stage: stage(b.set) };

    const comps = {};
    for (const b of bundle.badges) (comps[find(b.set)] = comps[find(b.set)] || []).push(b.set);
    // Chains (2+ linked badges) are one unit each; independent badges pool by requirement.
    const byReq = {};
    const bundleUnits = [];
    for (const sets of Object.values(comps)) {
      if (sets.length > 1) {
        const root = sets.find((s) => !needsOf[s].length) || sets[0];
        bundleUnits.push({ sets, rq: requirementKey(merged[root]) || "chain" });
      } else {
        const rq = requirementKey(merged[sets[0]]);
        if (!rq) continue;
        (byReq[rq] = byReq[rq] || []).push(sets[0]);
      }
    }
    for (const [rq, sets] of Object.entries(byReq)) bundleUnits.push({ sets, rq });
    for (const u of bundleUnits) units.push({ ...u, bundle, single: bundleUnits.length === 1 });
  }

  const setToGroup = {}, labels = {}, aliases = {};
  const unitId = (u) => "auto-" + md5([...u.sets].sort().join(",") + "|" + u.rq);
  const label = (u) => u.bundle.label ||
    (merged[u.sets[0]]?.avail?.[0]?.categories?.[0]?.name) || "Campaign";

  // Step 3: merge single-unit events that are the same drop.
  const byDrop = {};
  for (const u of units) {
    if (u.single && u.bundle.start && u.bundle.catKey) {
      const k = u.bundle.start + "|" + u.bundle.catKey;
      (byDrop[k] = byDrop[k] || []).push(u);
    }
  }
  const merged_ = new Set();
  for (const group of Object.values(byDrop)) {
    if (group.length < 2) continue;
    const sets = [...new Set(group.flatMap((u) => u.sets))].sort();
    if (sets.length < 2) continue;
    const gid = "auto-" + md5(sets.join(",") + "|drop");
    // Name it after the word most category names start with ("Pokémon"),
    // plus the month it starts; else the first event's title.
    const firstWords = {};
    for (const c of group[0].bundle.cats) { const w = c.split(/[\s:]/)[0]; firstWords[w] = (firstWords[w] || 0) + 1; }
    const top = Object.entries(firstWords).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const month = new Date(group[0].bundle.start + "Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    labels[gid] = top.length && top[0][1] >= 2 && (top.length < 2 || top[0][1] > top[1][1])
      ? `${top[0][0]} (${month})` : `${label(group[0])} (${month})`;
    for (const s of sets) setToGroup[s] = gid;
    for (const u of group) { merged_.add(u); if (u.sets.length >= 2) aliases[unitId(u)] = gid; }
  }
  // Everything else: one bar per unit with >= 2 badges.
  for (const u of units) {
    if (merged_.has(u) || u.sets.length < 2) continue;
    const gid = unitId(u);
    labels[gid] = label(u);
    for (const s of u.sets) setToGroup[s] = gid;
  }

  // Keep old campaign links working: any group id from the previous file that
  // no longer exists points at the new group most of its badges moved to.
  try {
    const prevSrc = fs.readFileSync(path.join(__dirname, "..", "auto-groups.js"), "utf8");
    const prev = new Function(prevSrc + "; return { g: AUTO_BADGE_GROUPS, a: typeof AUTO_GROUP_ALIASES === 'undefined' ? {} : AUTO_GROUP_ALIASES };")();
    const members = {};
    for (const [set, gid] of Object.entries(prev.g)) (members[gid] = members[gid] || []).push(set);
    for (const [gid, sets] of Object.entries(members)) {
      if (labels[gid] || aliases[gid]) continue;
      const votes = {};
      for (const s of sets) if (setToGroup[s]) votes[setToGroup[s]] = (votes[setToGroup[s]] || 0) + 1;
      const best = Object.entries(votes).sort((x, y) => y[1] - x[1])[0];
      if (best) aliases[gid] = best[0];
    }
    for (const [oldId, target] of Object.entries(prev.a)) {
      if (labels[oldId] || aliases[oldId]) continue;
      if (labels[target]) aliases[oldId] = target;
      else if (aliases[target]) aliases[oldId] = aliases[target];
    }
  } catch { /* first run or unreadable file: nothing to carry over */ }

  const sortObj = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  const body =
    "// AUTO-GENERATED by scripts/merge-availability.js — do not edit by hand.\n" +
    "// Campaign groupings derived from StreamDatabase events: evolution chains\n" +
    "// stay together, independent badges split by requirement, and events that\n" +
    "// are the same drop (same start + categories) share one bar.\n" +
    "// Hand-curated overrides live in groups.js and take precedence.\n" +
    "const AUTO_BADGE_GROUPS = " + JSON.stringify(sortObj(setToGroup), null, 2) + ";\n" +
    "const AUTO_GROUP_LABELS = " + JSON.stringify(sortObj(labels), null, 2) + ";\n" +
    "// Old group ids that were folded into a campaign, so shared links still work.\n" +
    "const AUTO_GROUP_ALIASES = " + JSON.stringify(sortObj(aliases), null, 2) + ";\n" +
    "// Which StreamDatabase event (evolution line) each badge belongs to, and its\n" +
    "// stage in that line (0 = first). Campaign pages list badges by line.\n" +
    "const AUTO_BADGE_LINES = " + JSON.stringify(sortObj(lineOf)) + ";\n";
  fs.writeFileSync(path.join(__dirname, "..", "auto-groups.js"), body);
  console.log(`auto-groups: ${Object.keys(labels).length} group(s), ${Object.keys(setToGroup).length} badge(s)`);
}

function main() {
  const htmlPath = process.argv[2];
  if (!htmlPath) { console.error("Usage: node scripts/merge-availability.js <snapshot.html>"); process.exit(1); }

  const dataPath = path.join(__dirname, "..", "availability-data.js");
  delete require.cache[require.resolve(dataPath)];
  // availability-data.js declares `const BADGE_AVAILABILITY = {...}` with no export.
  const src = fs.readFileSync(dataPath, "utf8");
  const current = eval("(" + src.replace(/^[\s\S]*?const BADGE_AVAILABILITY\s*=\s*/, "").replace(/;\s*$/, "") + ")");

  const snapshot = parseSnapshot(htmlPath);

  // Field-preserving merge: take fresh dates/flags from the snapshot, but keep
  // existing categories/channels when the snapshot doesn't carry them (some
  // exports, e.g. the Global Badges page, omit that detail — we must not wipe
  // it). Matches avail entries by index (badges almost always have one).
  function mergeEntry(existing, incoming) {
    if (!incoming.avail) {
      // Snapshot has no window; never downgrade a richer existing entry.
      return existing && existing.avail ? existing : incoming;
    }
    const out = { ...incoming };
    out.avail = incoming.avail.map((a, i) => {
      const old = existing && existing.avail && existing.avail[i];
      const m = { ...a };
      if (!old) return m;
      // Prefer the snapshot's value, but never overwrite a real existing value
      // with an empty one (sparse exports omit dates/minutes/channels).
      if (!m.start && old.start) m.start = old.start;
      if (!m.end && old.end) m.end = old.end;
      if (!m.watchMinutes && old.watchMinutes) m.watchMinutes = old.watchMinutes;
      if (!m.objectives && old.objectives) m.objectives = old.objectives;
      if (!m.chance && old.chance) m.chance = old.chance;
      if ((!m.categories || !m.categories.length) && old.categories && old.categories.length) m.categories = old.categories;
      // Don't retain an old channel list when the new window is broad-channel
      // (thousands of eligible channels) — that campaign links to our stream.
      if (!m.broadChannels && (!m.channels || !m.channels.length) && old.channels && old.channels.length) m.channels = old.channels;
      return m;
    });
    return out;
  }

  const added = [], updated = [];
  const merged = { ...current };
  const sortedKeys = Object.keys(snapshot).sort();
  for (const set_id of sortedKeys) {
    const incoming = snapshot[set_id];
    const existing = current[set_id];
    if (!existing) {
      // Don't add brand-new badges that carry no window (dates/categories/
      // channels) — an empty {added} entry adds nothing and would shadow the
      // auto-events availability on the detail page.
      if (!incoming.avail) continue;
      merged[set_id] = incoming;
      added.push(set_id);
    } else {
      const result = mergeEntry(existing, incoming);
      if (JSON.stringify(existing) !== JSON.stringify(result)) {
        merged[set_id] = result;
        updated.push(set_id);
      }
    }
    // identical -> leave untouched
  }

  // Regenerate campaign groups from the event bundles every run — a new event
  // can regroup existing badges even when no availability window changed.
  writeAutoGroups(merged, parseEventBundles(htmlPath));

  if (!added.length && !updated.length) {
    console.log("No changes — every badge already up to date.");
    return;
  }

  const fmt = (obj) => Object.entries(obj)
    .map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v, null, 2).split("\n").join("\n ")}`)
    .join(",\n");
  fs.writeFileSync(dataPath,
    `// Twitch global badge availability data (dates, earn methods, categories).\n` +
    `// Generated from a community-tracked snapshot; regenerate by re-importing a\n` +
    `// newer snapshot. Keyed by badge set_id.\nconst BADGE_AVAILABILITY = {\n${fmt(merged)}\n};\n`);

  console.log(`Added ${added.length}:`, added.join(", ") || "(none)");
  console.log(`Updated ${updated.length}:`, updated.join(", ") || "(none)");
}

main();
