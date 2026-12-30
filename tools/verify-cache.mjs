// Guard: public/sw.js serves /assets/* cache-first and forever, and the bake overwrites
// files at unchanged paths. So a new bake is invisible to every returning visitor unless
// VERSION in sw.js is bumped — the fix ships and nobody sees it. This check fails when
// that was forgotten (it caught exactly that here once already).
//
// It compares the last commit touching public/assets with the last commit touching
// public/sw.js. Exits 0 with a SKIP when git history is unavailable (shallow CI clone),
// because it must never be able to break a deploy.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const git = (args) => {
  try {
    return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8" });
  } catch {
    return null; // git itself failing is not this check's problem
  }
};
const walk = (dir, out = []) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) fail++;
};

if (!existsSync(join(ROOT, ".git"))) {
  console.log("SKIP  no .git here, cannot compare asset and sw.js commit dates");
  process.exit(0);
}
const assetsAt = git(["log", "-1", "--format=%ct", "--", "public/assets"]);
const swAt = git(["log", "-1", "--format=%ct", "--", "public/sw.js"]);
if (!assetsAt || !swAt) {
  console.log("SKIP  git history unavailable (shallow clone?), skipping the cache-version check");
  process.exit(0);
}

const swText = readFileSync(join(ROOT, "public/sw.js"), "utf8");
const VERSION = (/const VERSION = "([^"]+)"/.exec(swText) || [])[1] || "";
const files = walk(join(ROOT, "public/assets")).length;

// Is sw.js staged/modified relative to HEAD? If so, the bump may be in progress and the
// commit-date comparison is not meaningful yet.
const swDirty = (git(["status", "--porcelain", "--", "public/sw.js"]) || "").trim() !== "";

if (!VERSION) {
  check("sw.js declares a cache VERSION", false, "could not find `const VERSION = \"...\"`");
} else if (Number(assetsAt) > Number(swAt) && !swDirty) {
  console.log(`FAIL  ${files} files under public/assets/ changed in a later commit than public/sw.js`);
  console.log(`      sw.js serves /assets/* cache-first under VERSION="${VERSION}", so returning visitors`);
  console.log(`      keep the old animation data. Bump VERSION in public/sw.js with the new assets.`);
  fail++;
} else {
  check("sw.js cache version is current", true, `VERSION="${VERSION}", ${files} asset files`);
}

// Warn, never fail, on an uncommitted bake: same trap one step earlier.
const dirtyAssets = (git(["status", "--porcelain", "--", "public/assets"]) || "").trim();
if (dirtyAssets) {
  console.log(`WARN  ${dirtyAssets.split("\n").length} asset file(s) modified but not committed — commit them`);
  console.log("      together with the VERSION bump so this check can see both.");
}

console.log(fail ? "\nCache check failed" : "\nCache check passed");
process.exit(fail ? 1 : 0);
