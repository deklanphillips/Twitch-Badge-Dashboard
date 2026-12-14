// Clean, search-friendly URL for a badge page:
//   version "1"   -> /badge/<set>/
//   other versions -> /badge/<set>/<version>/   (e.g. /badge/bits/1000/)
// Keep in sync with badgePath() in api-client.js (the browser copy).
function badgePath(set, version) {
  const v = version == null || version === "" ? "1" : String(version);
  return `/badge/${encodeURIComponent(set)}/` + (v === "1" ? "" : `${encodeURIComponent(v)}/`);
}

module.exports = { badgePath };
