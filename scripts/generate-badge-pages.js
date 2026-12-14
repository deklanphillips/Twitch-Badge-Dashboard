// Builds a real, search-engine-readable page for every Twitch global badge at
// a clean URL (/badge/<set>/, or /badge/<set>/<version>/ for other versions),
// plus sitemap.xml listing every page on the site.
//
// Each page is badge/index.html with its own title, description and canonical
// link, and the badge's name, images and description written into the HTML so
// Google can read them without running JavaScript. badge.js then fills in the
// live availability details exactly as before.
//
// Run after fetch-data.js and before stamp-assets.js. Output is deterministic,
// so unchanged badges produce no git diff.
const fs = require("fs");
const path = require("path");
const { badgePath } = require("./badge-path");

const ROOT = path.join(__dirname, "..");
const SITE = "https://badgedrops.com";

const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Replace exactly one occurrence, so a template change can't silently break pages.
function swap(html, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`badge template: expected 1 match for ${JSON.stringify(from.slice(0, 60))}, found ${n}`);
  return html.replace(from, () => to);
}
function swapRe(html, re, to) {
  if (!re.test(html)) throw new Error(`badge template: no match for ${re}`);
  return html.replace(re, () => to);
}

// "Witcher Holidays Ciri" -> "Witcher Holidays Ciri Twitch Badge", without
// doubling words a title already has ("Twitch Recap 2023 Badge" stays as is).
function badgePhrase(title) {
  let p = title;
  if (!/\btwitch\b/i.test(p)) p += " Twitch";
  if (!/\bbadge\b/i.test(p)) p += " Badge";
  return p;
}

function trim(s, n) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…";
}

function field(label, value) {
  return `<div class="detail-field"><p class="detail-label">${esc(label)}</p><p class="detail-value">${esc(value || "N/A")}</p></div>`;
}

function buildPage(template, set, version) {
  const title = version.title || set.set_id;
  const phrase = badgePhrase(title);
  const url = SITE + badgePath(set.set_id, version.id);
  const pageTitle = `${phrase}: How to Get It — BadgeDrops`;
  const desc = trim(
    `How to get the ${phrase}${version.description ? ": " + version.description.replace(/\.?\s*$/, ".") : "."} Dates, requirements and where to earn it.`,
    160
  );

  let h = template;
  h = swapRe(h, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(desc)}" />`);
  h = swapRe(h, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(phrase)}" />`);
  h = swapRe(h, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(desc)}" />`);
  h = swapRe(h, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(url)}" />`);
  if (version.image_url_4x) {
    h = swapRe(h, /<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${esc(version.image_url_4x)}" />`);
  }
  h = swapRe(h, /<title>[^<]*<\/title>/, `<title>${esc(pageTitle)}</title>\n  <link rel="canonical" href="${esc(url)}" />`);

  h = swapRe(h, /<p class="breadcrumb" id="breadcrumb">[^<]*<\/p>/,
    `<p class="breadcrumb" id="breadcrumb">HOME / TWITCH / GLOBAL-BADGES / ${esc(set.set_id.toUpperCase())} / ${esc(version.id)}</p>`);
  h = swap(h, `<div id="badgeDetail" hidden>`, `<div id="badgeDetail">`);
  h = swapRe(h, /<h1 class="detail-heading">[^<]*<\/h1>/, `<h1 class="detail-heading">${esc(phrase)}</h1>`);

  const previews = [["1x", version.image_url_1x], ["2x", version.image_url_2x], ["4x", version.image_url_4x]]
    .filter(([, src]) => src)
    .map(([label, src]) =>
      `<div class="size-wrap"><img src="${esc(src)}" alt="${esc(title)} ${label}" class="badge-preview-${label[0]}"><span>${label.toUpperCase()}</span></div>`)
    .join("");
  h = swap(h, `<div class="size-previews" id="sizePreviews"></div>`, `<div class="size-previews" id="sizePreviews">${previews}</div>`);

  const fields = [
    field("Title", version.title),
    field("Description", version.description),
    field("Set ID", set.set_id),
    field("Version ID", version.id),
    field("Click Action", version.click_action),
    field("Click URL", version.click_url),
  ].join("");
  h = swap(h, `<div class="detail-fields" id="detailFields"></div>`, `<div class="detail-fields" id="detailFields">${fields}</div>`);

  const how = `<div class="avail-section"><h2 class="section-heading">How to get the ${esc(phrase)}</h2><p class="ctx-body">${esc(version.description || "See the details on this page.")}</p></div>`;
  h = swap(h, `<div class="detail-right" id="eventInfo"></div>`, `<div class="detail-right" id="eventInfo">${how}</div>`);
  h = swap(h, `<p class="empty-state" id="statusMessage">Loading badge…</p>`, `<p class="empty-state" id="statusMessage" hidden>Loading badge…</p>`);

  const info = JSON.stringify({ set: set.set_id, version: version.id }).replace(/</g, "\\u003c");
  const before = h;
  h = h.replace(/(\n\s*)<script defer src="\/badge\.js/, (m, nl) => `${nl}<script>window.BADGE_PAGE = ${info};</script>${m}`);
  if (h === before) throw new Error("badge template: badge.js script tag not found");
  return { url, html: h };
}

function main() {
  const template = fs.readFileSync(path.join(ROOT, "badge/index.html"), "utf8");
  const badges = JSON.parse(fs.readFileSync(path.join(ROOT, "api/global-badges.json"), "utf8")).data;

  const urls = [];
  let written = 0;
  for (const set of badges) {
    for (const version of set.versions) {
      const { url, html } = buildPage(template, set, version);
      const file = path.join(ROOT, badgePath(set.set_id, version.id).split("/").map(decodeURIComponent).join(path.sep), "index.html");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
      // stamp-assets rewrites ?v= hashes afterwards; compare without them so a
      // pending hash change doesn't count as a content change here.
      const norm = (s) => s && s.replace(/\?v=[0-9a-f]+/g, "");
      if (norm(old) !== norm(html)) { fs.writeFileSync(file, html); written++; }
      urls.push(url);
    }
  }

  const mainPages = ["/", "/events/", "/badges/", "/emotes/", "/channel-badges/", "/privacy/", "/terms/"];
  const sitemap = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...[...mainPages.map((p) => SITE + p), ...urls].map((u) => `  <url><loc>${esc(u)}</loc></url>`),
    `</urlset>`,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap);

  console.log(`Badge pages: ${urls.length} total, ${written} written. Sitemap: ${mainPages.length + urls.length} URLs.`);
}

main();
