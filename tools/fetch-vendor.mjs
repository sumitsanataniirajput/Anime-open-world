// Re-download the untouched CC0 sources into vendor/ for tools/build-assets.mjs.
// Only GitHub is reachable from the build sandbox (see ASSETS.md), so everything
// comes from repo trees rather than release assets, which redirect off-host.
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const MIRROR = "a2315758011/game-assets";
const VRMS = {
  Victoria_Rubin: "3c59603eee2028756ed41ed4930dca6d99330f1e",
  Sakurada_Fumiriya: "99839f8daf465bab05ac0ca7959373468bb9ce35",
  Vita: "1d0e68333e7cee8f3df13b036aa55dc00a63282a",
  Vivi: "bed294ca40452e8703b530f93db4c5fc015e307d",
};
const MONSTERS = ["Orc", "Ninja", "Yeti", "Cactoro", "Wizard", "Orc_Skull", "Demon", "Dragon_Evolved"];
const NATURE = ["CommonTree_1", "CommonTree_3", "Pine_1", "Sakura_TwistedTree_3", "Sakura_CommonTree_5", "Rock_Medium_1", "Rock_Medium_2", "Bush_Common", "Bush_Common_Flowers", "Fern_1", "Mushroom_Common", "Grass_Wispy_Tall", "Grass_Common_Short", "Flower_3_Group", "Flower_4_Group"];
const KENNEY = {
  CommonTree_1: "tree_default", CommonTree_3: "tree_detailed", Pine_1: "tree_pineDefaultA",
  Sakura_TwistedTree_3: "tree_fat", Sakura_CommonTree_5: "tree_oak", Rock_Medium_1: "rock_largeB",
  Rock_Medium_2: "rock_largeD", Bush_Common: "plant_bush", Bush_Common_Flowers: "plant_bushDetailed",
  Fern_1: "grass_leafs", Mushroom_Common: "mushroom_red", Grass_Wispy_Tall: "grass_large",
  Grass_Common_Short: "grass", Flower_3_Group: "flower_redC", Flower_4_Group: "flower_purpleC",
};

const HEADERS = { "User-Agent": "sakura-rift-asset-pipeline", Accept: "application/vnd.github+json" };

async function blob(ownerRepo, sha, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) return `cached ${path.basename(dest)}`;
  const res = await fetch(`https://api.github.com/repos/${ownerRepo}/git/blobs/${sha}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`${ownerRepo} blob ${sha}: HTTP ${res.status}`);
  const { content, encoding } = await res.json();
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(content, encoding));
  return `${path.basename(dest)} ${(fs.statSync(dest).size / 1e6).toFixed(2)} MB`;
}

/** Fetch one file out of a repository tree without cloning it. */
async function raw(ownerRepo, ref, file, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) return `cached ${path.basename(dest)}`;
  const res = await fetch(`https://api.github.com/repos/${ownerRepo}/contents/${encodeURIComponent(file).replace(/%2F/g, "/")}?ref=${ref}`, {
    headers: { ...HEADERS, Accept: "application/vnd.github.raw+json" },
  });
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
  return `${path.basename(dest)} ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`;
}

async function main() {
  console.log("VRoid sample VRMs (madjin/vrm-samples, CC0 in-file)");
  for (const [name, sha] of Object.entries(VRMS)) console.log("  ", await blob("madjin/vrm-samples", sha, path.join("vendor/vrm", `${name}.vrm`)));

  console.log("Quaternius Universal Animation Library 1 + 2 (CC0, via a2315758011/game-assets)");
  for (const n of [1, 2]) {
    const file = `packs/quaternius-universal-animation-library${n === 1 ? "" : "-2"}/models/UAL${n}_Standard.glb`;
    console.log("  ", await raw(MIRROR, "HEAD", file, path.join("vendor", `UAL${n}_Standard.glb`)));
  }

  console.log("Quaternius Ultimate Monsters (CC0)");
  for (const m of MONSTERS) console.log("  ", await raw(MIRROR, "HEAD", `packs/quaternius-ultimate-monsters/models/${m}.glb`, path.join("vendor/monsters", `${m}.glb`)));

  console.log("Kenney Nature Kit (CC0)");
  for (const key of NATURE) console.log("  ", await raw(MIRROR, "HEAD", `packs/kenney-nature-kit/models/${KENNEY[key]}.glb`, path.join("vendor/nature", `${key}.glb`)));
  console.log("  ", await raw(MIRROR, "HEAD", "packs/kenney-nature-kit/LICENSE.txt", path.join("vendor", "kenney-license.txt")));

  console.log("\nNow run: npm run assets && npm run verify");
}

await main();
