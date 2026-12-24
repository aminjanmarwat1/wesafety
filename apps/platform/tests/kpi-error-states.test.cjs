const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

// A KPI card that falls back to 0 must also receive its query's error state, so a failed request reads
// "Unavailable" instead of a fabricated zero. Source scan of every StatCard / AdminKpiCard.
const root = path.resolve(__dirname, "..");
// Rendered only after the page has returned its own ErrorState for the same query.
const GUARDED = new Map([
  [
    "src/components/admin/wallets/WalletsPage.tsx",
    "Kpis renders after OverviewView/BalancesView return ErrorState on q.error/list.error",
  ],
]);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Index just past the card's own "/>" (braces and strings tracked, nested JSX skipped). */
function cardEnd(s, i) {
  let depth = 0;
  let quote = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (quote) {
      if (c === quote && s[j - 1] !== "\\") quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      if (depth === 0 || c === "`") quote = c;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (depth === 0 && c === "/" && s[j + 1] === ">") return j + 2;
    else if (depth === 0 && c === ">") return -1;
  }
  return -1;
}

test("KPI cards with a zero fallback also show their query's error state", () => {
  const offenders = [];
  let checked = 0;
  for (const file of walk(path.join(root, "src"))) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    const source = fs.readFileSync(file, "utf8");
    const re = /<(StatCard|AdminKpiCard)\b/g;
    let m;
    while ((m = re.exec(source))) {
      const end = cardEnd(source, m.index + 1);
      if (end < 0) continue;
      const body = source.slice(m.index, end);
      if (!/(\?\?|\|\|)\s*0\b/.test(body)) continue;
      checked++;
      if (/\berror=/.test(body) || GUARDED.has(rel)) continue;
      offenders.push(`${rel}:${source.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.ok(checked > 150, `scanner found the KPI cards (${checked})`);
  assert.deepEqual(offenders, [], "cards that would show a failed request as 0");
});
