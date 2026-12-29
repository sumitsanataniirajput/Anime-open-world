// Asset pipeline: turns the licensed sources in vendor/ into the files the game
// loads from public/assets. Run with `npm run assets`.
// See ASSETS.md for the source and licence of every file produced here.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { compressVRM, savePortrait, parseGLB, writeGLB, mergeGLBs } from "./glb.mjs";
import { buildAnim } from "./build-anim.mjs";
import { buildTextures } from "./textures.mjs";

const ROOT = process.cwd();
const A = path.join(ROOT, "public/assets");
const V = path.join(ROOT, "vendor");
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;

// Character id -> VRoid sample VRM (madjin/vrm-samples, licence CC0 in-file)
const CHARACTERS = {
  aiko: "Victoria_Rubin",
  ren: "Sakurada_Fumiriya",
  yuki: "Vita",
  hana: "Vivi",
};

async function buildCharacters() {
  console.log("\n== characters (VRoid sample VRMs, textures -> WebP) ==");
  for (const [id, src] of Object.entries(CHARACTERS)) {
    const file = path.join(V, "vrm", `${src}.vrm`);
    if (!fs.existsSync(file)) throw new Error(`missing vendor/vrm/${src}.vrm`);
    const full = path.join(A, "characters", `${id}.vrm`);
    const low = path.join(A, "characters", `${id}.low.vrm`);
    const a = await compressVRM(file, full, { maxSize: 1024 });
    const b = await compressVRM(file, low, { maxSize: 512, quality: 76 });
    await savePortrait(path.join(A, "ui", `${id}.webp`), a.thumbnail);
    console.log(
      `  ${id.padEnd(5)} ${src.padEnd(17)} ${(fs.statSync(file).size / 1e6).toFixed(1)}MB -> ${mb(fs.statSync(full).size)} (1024px) + ${mb(fs.statSync(low).size)} (512px)  [morph normals dropped: ${mb(a.geometrySaved)}] portrait ui/${id}.webp`
    );
  }
}

async function buildMonsters() {
  console.log("\n== monsters (Quaternius Ultimate Monsters, CC0) ==");
  const dir = path.join(A, "monsters");
  fs.mkdirSync(dir, { recursive: true });
  let total = 0;
  for (const f of fs.readdirSync(path.join(V, "monsters"))) {
    if (!f.endsWith(".glb")) continue;
    const src = path.join(V, "monsters", f);
    fs.copyFileSync(src, path.join(dir, f));
    total += fs.statSync(src).size;
    console.log(`  ${f.replace(".glb", "").padEnd(15)} ${(fs.statSync(src).size / 1024).toFixed(0)} KB`);
  }
  console.log(`  total ${mb(total)}`);
}

// Kenney ships in metres and its trees are ~1.5 m, while world.ts scatters with a
// 0.75-1.35x random factor expecting stylised trees several metres tall, so the
// scale is baked into each holder node here rather than changing the game code.
const NATURE_SCALE = {
  CommonTree_1: 3.4, CommonTree_3: 3.0, Pine_1: 3.6, Sakura_TwistedTree_3: 3.2, Sakura_CommonTree_5: 3.0,
  Rock_Medium_1: 1.8, Rock_Medium_2: 1.8, Bush_Common: 2.2, Bush_Common_Flowers: 2.2, Fern_1: 2.4,
  Mushroom_Common: 2.2, Grass_Wispy_Tall: 1.8, Grass_Common_Short: 1.6, Flower_3_Group: 2.0, Flower_4_Group: 2.0,
};

// Engine asset keys (src/game/world.ts) -> Kenney Nature Kit model (CC0)
const NATURE = {
  CommonTree_1: "tree_default", CommonTree_3: "tree_detailed", Pine_1: "tree_pineDefaultA",
  Sakura_TwistedTree_3: "tree_fat", Sakura_CommonTree_5: "tree_oak",
  Rock_Medium_1: "rock_largeB", Rock_Medium_2: "rock_largeD",
  Bush_Common: "plant_bush", Bush_Common_Flowers: "plant_bushDetailed",
  Fern_1: "grass_leafs", Mushroom_Common: "mushroom_red",
  Grass_Wispy_Tall: "grass_large", Grass_Common_Short: "grass",
  Flower_3_Group: "flower_redC", Flower_4_Group: "flower_purpleC",
};

async function buildNature() {
  console.log("\n== nature (Kenney Nature Kit, CC0 -> nature.glb) ==");
  const entries = [];
  for (const [key, model] of Object.entries(NATURE)) {
    const file = path.join(V, "nature", `${key}.glb`);
    if (!fs.existsSync(file)) throw new Error(`missing vendor/nature/${key}.glb`);
    const { json, bin } = parseGLB(file);
    // Kenney ships these as unlit flat colours, so a sakura tree is recoloured by
    // turning its green materials into blossom pink and leaving the bark alone.
    if (key.startsWith("Sakura")) {
      let n = 0;
      for (const m of json.materials ?? []) {
        const c = m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        const green = c[1] > c[0] && c[1] > c[2];
        if (green || /leaf|foliage|blossom|flower/i.test(m.name ?? "")) {
          m.pbrMetallicRoughness.baseColorFactor = [0.97, 0.55 + (n % 2) * 0.08, 0.72, c[3] ?? 1];
          n++;
        }
      }
      console.log(`  ${key.padEnd(22)} recoloured ${n} foliate material(s) to blossom`);
    } else {
      console.log(`  ${key.padEnd(22)} ${model}.glb`);
    }
    entries.push({ name: key, json, bin, scale: NATURE_SCALE[key] ?? 1 });
  }
  const { json, bin } = mergeGLBs(entries, "NatureKit");
  const dest = path.join(A, "nature", "nature.glb");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  writeGLB(dest, json, bin);
  console.log(`  nature.glb ${mb(fs.statSync(dest).size)} — ${json.nodes.length} nodes, ${json.meshes.length} meshes, ${json.materials.length} materials`);
}

async function main() {
  const only = process.argv[2];
  const t0 = Date.now();
  if (!only || only === "anim") await buildAnim();
  if (!only || only === "textures") {
    console.log("\n== textures (procedural, original) ==");
    await buildTextures(path.join(A, "textures"));
  }
  if (!only || only === "monsters") await buildMonsters();
  if (!only || only === "nature") await buildNature();
  if (!only || only === "characters") await buildCharacters();
  const total = fs.readdirSync(A, { recursive: true }).filter((f) => typeof f === "string" && fs.statSync(path.join(A, f)).isFile());
  const bytes = total.reduce((a, f) => a + fs.statSync(path.join(A, f)).size, 0);
  console.log(`\n${total.length} files under public/assets, ${mb(bytes)} total in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

await main();
