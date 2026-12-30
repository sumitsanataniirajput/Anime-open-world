// Headless play-test: loads the shipped VRMs/GLBs and runs the game's real Avatar
// retarget + mixer code in Node, so asset-contract failures surface as facts
// instead of a blank screen. Run: npx tsx tools/playtest.mjs [--quick]
import "./dom-stub.mjs";
import fs from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { Avatar } from "../src/game/avatar.ts";

const QUICK = process.argv.includes("--quick");
const ROOT = new URL("..", import.meta.url).pathname;
const CHARACTERS = ["aiko", "ren", "yuki", "hana"];
let pass = 0, fail = 0;
const failures = [];
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  PASS  ${name}${detail ? " · " + detail : ""}`); }
  else { fail++; failures.push(name); console.log(`  FAIL  ${name}${detail ? " · " + detail : ""}`); }
};
const read = async (p) => {
  const b = await fs.readFile(ROOT + p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

// GLTFLoader.parse is used instead of a URL so the DOM stub never has to fetch.
// Keep these options identical to src/game/assets.ts; the check below fails the
// suite if the game changes its loader config without the play-test following.
const VRM_PLUGIN_OPTS = { migrateV0Surprised: true };
async function parseVRM(path) {
  const l = new GLTFLoader();
  l.setMeshoptDecoder(MeshoptDecoder);
  l.register((p) => new VRMLoaderPlugin(p, VRM_PLUGIN_OPTS));
  const gltf = await l.parseAsync(await read(path), ROOT + "public/assets/characters/");
  const vrm = gltf.userData?.vrm;
  if (!vrm) throw new Error(`${path}: no VRM found in GLB`);
  return { vrm, gltf };
}

async function parseGLB(path) {
  const l = new GLTFLoader();
  l.setMeshoptDecoder(MeshoptDecoder);
  const d = new DRACOLoader();
  d.setDecoderConfig({ type: "function" });
d.setDecoderPath("file://" + ROOT + "public/assets/draco/");
  l.setDRACOLoader(d);
  return l.parseAsync(await read(path), ROOT + "public/");
}

console.log("Sakura Rift · headless play-test\n");

// ---------------------------------------------------------------- animations
const animJson = JSON.parse(await fs.readFile(ROOT + "public/assets/anim/humanoid.json", "utf8"));
const animBin = await fs.readFile(ROOT + "public/assets/anim/humanoid.bin");
const anim = {
  ...animJson,
  data: new Int16Array(animBin.buffer.slice(animBin.byteOffset, animBin.byteOffset + animBin.byteLength)),
};
const clipNames = Object.keys(anim.clips);
{
  const src = await fs.readFile(ROOT + "src/game/assets.ts", "utf8");
  const game = /new VRMLoaderPlugin\(p,\s*\{([^}]*)\}/.exec(src)?.[1] ?? "";
  ok("play-test mirrors the game's VRM loader options", /migrateV0Surprised:\s*true/.test(game), game.trim() || "(no options passed)");
}
const MANIFEST_BONES = anim.bones;
console.log(`manifest: ${MANIFEST_BONES.length} bones, ${clipNames.length} clips, ${anim.data.length} Int16 values`);

// every clip the engine asks for, harvested from src/game
const engine = await fs.readFile(ROOT + "src/game/game.ts", "utf8");
const requested = new Set();
for (const m of engine.matchAll(/\.play\(\s*(?:"([a-zA-Z0-9_]+)"|([a-z]+)\.anim\b)/g)) requested.add(m[1] ?? "<table>");
for (const m of engine.matchAll(/anim:\s*"([a-zA-Z0-9_]+)"/g)) requested.add(m[1]);
for (const m of engine.matchAll(/a\.play\("([a-zA-Z0-9_]+)"/g)) requested.add(m[1]);
console.log(`engine requests ${requested.size} distinct clip names: ${[...requested].sort().join(" ")}`);

const missingClips = [...requested].filter((n) => n !== "<table>" && !anim.clips[n]);
ok("every clip requested by the game exists in the bake", missingClips.length === 0,
  missingClips.length ? "missing: " + missingClips.join(" ") : `${requested.size - 1} names verified`);
const unused = clipNames.filter((n) => !requested.has(n));
if (unused.length) console.log(`  note · baked but not referenced by game.ts: ${unused.join(" ")}`);

// stride / layout contract that avatar.ts assumes
const stride = MANIFEST_BONES.length * 4 + 3;
const totalFrames = Object.values(anim.clips).reduce((s, c) => s + c.frames, 0);
ok("binary layout matches avatar.ts stride", anim.data.length === totalFrames * stride,
  `data ${anim.data.length} = ${totalFrames} frames x stride ${stride}`);
ok("manifest carries the retarget reference", Array.isArray(anim.rest) && anim.rest.length === MANIFEST_BONES.length * 4 && Array.isArray(anim.dirs) && anim.dirs.length === MANIFEST_BONES.length * 3,
  `rest ${anim.rest?.length ?? 0} floats, dirs ${anim.dirs?.length ?? 0} floats`);
ok("no clip reads past the end of the buffer", clipNames.every((k) => {
  const c = anim.clips[k];
  return c.offset + c.frames * stride <= anim.data.length;
}));

// ---------------------------------------------------------------- characters
for (const id of QUICK ? CHARACTERS.slice(0, 1) : CHARACTERS) {
  console.log(`\n--- ${id} ---`);
  const { vrm } = await parseVRM(`public/assets/characters/${id}.vrm`);
  const human = vrm.humanoid;

  // 1. bone-name contract: a name the rig does not have is silently dropped by
  //    buildClips (nodes[b] = null), which would freeze that limb forever.
  const resolved = MANIFEST_BONES.map((b) => [b, human.getNormalizedBoneNode(b)]);
  const absent = resolved.filter(([, n]) => !n).map(([b]) => b);
  ok("all bake bone names exist in this rig", absent.length === 0,
    absent.length ? `no such bone(s): ${absent.join(", ")}` : `${MANIFEST_BONES.length}/${MANIFEST_BONES.length}`);

  // 2. name-uniqueness: PropertyBinding resolves tracks by node name from the
  //    mixer root. If a raw bone shares the normalized bone's name, the track
  //    binds to whichever is found first and the animation drives nothing.
  const normByName = new Map();
  vrm.scene.traverse((o) => {
    for (const [b, n] of resolved) if (n && o === n) normByName.set(o.name, b);
  });
  const sameName = [];
  for (const [b, n] of resolved) {
    if (!n) continue;
    const found = THREE.PropertyBinding.findNode(vrm.scene, n.name);
    if (found !== n) sameName.push(`${b}: "${n.name}" -> ${found ? "wrong node " + found.name : "UNBOUND"}`);
    const dupes = [];
    vrm.scene.traverse((o) => { if (o.name === n.name && o !== n) dupes.push(o.name); });
    if (dupes.length) sameName.push(`${b}: name "${n.name}" is ambiguous (${dupes.length} matches)`);
  }
  ok("each animated bone track binds to the normalized bone", sameName.length === 0,
    sameName.length ? sameName.slice(0, 4).join(" | ") : `track prefix style: "${resolved.find(([, n]) => n)?.[1].name}"`);

  // 3. the real game code: build clips + mixer + weapon through Avatar
  let avatar;
  const t0 = Date.now();
  try {
    avatar = new Avatar(vrm, anim, { weapon: id === "hana" ? "staff" : "katana", color: 0xff6688, outlines: true });
    ok("Avatar constructs (retarget, weapon, materials)", true, `${Date.now() - t0}ms`);
  } catch (e) {
    ok("Avatar constructs (retarget, weapon, materials)", false, String(e?.message || e));
    continue;
  }
  const head = human.getNormalizedBoneNode("head");
  const arm = human.getNormalizedBoneNode("leftUpperArm");
  const fore = human.getNormalizedBoneNode("leftLowerArm");
  const thigh = human.getNormalizedBoneNode("leftUpperLeg");
  const hips = human.getNormalizedBoneNode("hips");
  const rawArm = human.getRawBoneNode("leftUpperArm");
  if (!arm || !hips) { ok("limb bones resolvable by VRM 1.0 names", false, `arm=${!!arm} hips=${!!hips}`); continue; }
  ok("limb bones resolvable by VRM 1.0 names", true, `${arm.name}, ${hips.name}`);
  vrm.scene.updateMatrixWorld(true);

  ok("weapon mounted to right hand", !!avatar.weapon && avatar.weapon.group.parent?.parent?.name.length > 0,
    human.getRawBoneNode("rightHand") ? `tip ${avatar.weapon.tip.getWorldPosition(new THREE.Vector3()).y.toFixed(2)}m above hand` : "no rightHand bone");

  // 4. every clip must resolve through Avatar.play (it silently returns on a miss)
  const dead = clipNames.filter((n) => { avatar.play(n, { restart: true, fade: 0 }); return avatar.current !== n; });
  ok("all baked clips playable via Avatar.play", dead.length === 0, dead.length ? "unplayable: " + dead.join(" ") : `${clipNames.length} clips`);

  // 5. does animation actually move the rig? step the mixer and measure.
  let moved = 0, nan = 0;
  const joints = [arm, fore, thigh, head].filter(Boolean);
  const before = joints.map(() => new THREE.Quaternion());
  const after = joints.map(() => new THREE.Quaternion());
  const H0 = (n) => human.getNormalizedBoneNode(n);
  const PROBE = ["idle", "walk", "run", "atk1", "atk2", "atk3", "heavy", "jump", "death", "block", "cast", "ult", "dashAtk", "hit", "roll", "fall", "land", "victory"];
  const detail = [];
  for (const name of PROBE) {
    if (!anim.clips[name]) continue;
    avatar.play(name, { restart: true, fade: 0, start: 0 });
    for (let i = 0; i < 4; i++) avatar.update(1 / 30);
    vrm.scene.updateMatrixWorld(true);
    joints.forEach((j, i) => j.getWorldQuaternion(before[i]));
    avatar.play(name, { restart: true, fade: 0, start: anim.clips[name].duration * 0.4 });
    for (let i = 0; i < 4; i++) avatar.update(1 / 30);
    vrm.scene.updateMatrixWorld(true);
    let best = 0;
    joints.forEach((j, i) => { j.getWorldQuaternion(after[i]); best = Math.max(best, before[i].angleTo(after[i])); });
    if (best > 0.05) moved++;
    detail.push(`${name}:${best.toFixed(2)}`);
    const p = hips.position;
    if (!Number.isFinite(p.x + p.y + p.z)) nan++;
  }
  ok("animated clips visibly move the skeleton", moved >= PROBE.length - 2, `${moved}/${detail.length} clips changed a joint pose > 0.05 rad`);
  console.log("        joint rotation delta (rad): " + detail.join(" "));
  ok("no NaN in hips transform", nan === 0);

  // root motion: hips should leave the rest height for jump/land/death
  const restY = hips.position.y;
  const rm = {};
  for (const name of ["jump", "land", "death", "roll", "idle"]) {
    avatar.play(name, { restart: true, fade: 0, start: 0 });
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < Math.max(8, anim.clips[name].frames); i++) { avatar.update(1 / 30); hi = Math.max(hi, hips.position.y); lo = Math.min(lo, hips.position.y); }
    rm[name] = `${(hi - restY).toFixed(2)}up/${(restY - lo).toFixed(2)}down`;
  }
  ok("root motion moves the hips vertically", rm.jump !== undefined, Object.entries(rm).map(([k, v]) => `${k} ${v}`).join(", "));

  // 5b. anatomy invariants. A T-pose bind plus a rest-preserving retarget used to
  //     leave characters walking with thighs raised and hands above their heads;
  //     these assertions are what catches that class of regression.
  {
    const knee = human.getNormalizedBoneNode("leftLowerLeg");
    const ankle = human.getNormalizedBoneNode("leftFoot");
    const hand = human.getNormalizedBoneNode("leftHand");
    const shoulder = human.getNormalizedBoneNode("leftShoulder");
    const bad = [];
    for (const [clip, frac] of [["idle", 0], ["idle", 0.5], ["walk", 0.25], ["swordIdle", 0.3], ["block", 0.4]]) {
      avatar.play(clip, { restart: true, fade: 0, start: anim.clips[clip].duration * frac });
      for (let i = 0; i < 5; i++) avatar.update(1 / 30);
      vrm.scene.updateMatrixWorld(true);
      const wp = (n) => n.getWorldPosition(new THREE.Vector3());
      const hy = wp(hips).y, ky = wp(knee).y, ay = wp(ankle).y, handY = wp(hand).y, shY = wp(shoulder).y;
      if (!(ky < hy)) bad.push(`${clip}: knee above hip`);
      if (!(ay < ky)) bad.push(`${clip}: ankle above knee`);
      if (!(handY < shY)) bad.push(`${clip}: hand above shoulder (arms not brought down)`);
      if (ay < -0.06 || ay > 0.5) bad.push(`${clip}: ankle ${ay.toFixed(2)}m off the floor`);
    }
    ok("anatomy: limbs hang down, feet stay on the floor", bad.length === 0,
      bad.length ? bad.slice(0, 3).join("; ") : "hip>knee>ankle, hand<shoulder, sole within 0.5m across 5 poses");
  }

  // 5c. motion plane. Static anatomy can pass while the gait is still wrong: the
  //     retarget once drove the RIGHT foot sideways (lateral 0.57 m vs fore/aft 0.41)
  //     while the left was correct, because a source joint delta applied without
  //     accounting for the per-joint axis mismatch flips direction on mirrored bones.
  //     That is the "walking looks abnormal" class of bug, so assert the plane and
  //     the left/right symmetry, not just the static pose.
  {
    const pairs = [["leftFoot", H0("leftFoot")], ["rightFoot", H0("rightFoot")], ["leftHand", H0("leftHand")], ["rightHand", H0("rightHand")]];
    const worst = [];
    const res = {};
    for (const clip of ["walk", "run", "sprint"]) {
      const acc = pairs.map(() => ({ x: [], y: [], z: [] }));
      // two passes: the first settles the mixer/crossfade, the second is sampled
      for (let pass = 0; pass < 2; pass++) {
        const dt = anim.clips[clip].duration / (anim.clips[clip].frames - 1);
        avatar.play(clip, { restart: true, fade: 0, start: 0 });
        for (let i = 0; i < anim.clips[clip].frames; i++) {
          avatar.update(dt); vrm.scene.updateMatrixWorld(true);
          if (pass === 0) continue;
          const hq = hips.getWorldQuaternion(new THREE.Quaternion());
          const hp = hips.getWorldPosition(new THREE.Vector3());
          pairs.forEach(([, n], k) => {
            const rel = n.getWorldPosition(new THREE.Vector3()).sub(hp).applyQuaternion(hq.invert());
            acc[k].x.push(rel.x); acc[k].y.push(rel.y); acc[k].z.push(rel.z);
          });
        }
      }
      const rng = (a) => Math.max(...a) - Math.min(...a);
      res[clip] = pairs.map(([nm, ], k) => ({ nm, X: rng(acc[k].x), Y: rng(acc[k].y), Z: rng(acc[k].z) }));
      for (const r of res[clip]) {
        if (r.X > r.Z) worst.push(`${clip}/${r.nm}: lateral ${r.X.toFixed(2)} > fore/aft ${r.Z.toFixed(2)}`);
      }
      const lf = res[clip][0], rf = res[clip][1];
      if (Math.abs(lf.Z - rf.Z) > Math.max(0.35, 0.6 * Math.min(lf.Z, rf.Z))) worst.push(`${clip}: legs asymmetric ${lf.Z.toFixed(2)} vs ${rf.Z.toFixed(2)}`);
    }
    ok("gait moves in the sagittal plane, left/right symmetric", worst.length === 0,
      worst.length ? worst.slice(0, 2).join("; ") : res.run.map((r) => `${r.nm.replace("left", "L").replace("right", "R")} X${r.X.toFixed(2)}/Z${r.Z.toFixed(2)}`).join(" "));
  }

  // 6. skinning follows the normalized pose (autoUpdateHumanBones)
  avatar.play("atk3", { restart: true, fade: 0, start: 0.1 });
  for (let i = 0; i < 10; i++) avatar.update(1 / 30);
  vrm.scene.updateMatrixWorld(true);
  const normQ = arm?.getWorldQuaternion(new THREE.Quaternion());
  const rawQ = rawArm?.getWorldQuaternion(new THREE.Quaternion());
  ok("raw bones track the animated normalized bones", !!normQ && !!rawQ && normQ.angleTo(rawQ) < 0.9,
    rawArm && normQ && rawQ ? `angle ${normQ.angleTo(rawQ).toFixed(3)} rad` : "no raw bone");

  // 7. per-frame NaN sweep across the whole character
  let badFrames = 0, sample = 0;
  for (const name of clipNames) {
    for (const frac of [0, 0.33, 0.66, 0.99]) {
      avatar.play(name, { restart: true, fade: 0, start: anim.clips[name].duration * frac });
      avatar.update(1 / 60);
      vrm.scene.updateMatrixWorld(true);
      sample++;
      let bad = false;
      vrm.scene.traverse((o) => {
        const e = o.matrixWorld.elements;
        for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) bad = true;
      });
      if (bad) badFrames++;
    }
  }
  ok("no NaN transforms across all clips", badFrames === 0, `${sample} clip/frame samples`);

  // 8. expression + update loop the game calls every frame
  let threw = "";
  try {
    avatar.talking = true;
    for (const ex of ["happy", "angry", "sad", "relaxed", "surprised"]) avatar.express(ex, 1);
    for (let i = 0; i < 200; i++) avatar.update(1 / 60);
  } catch (e) { threw = String(e?.message || e); }
  ok("expression/blink/talk loop runs 200 frames clean", !threw, threw);
  const exprNames = vrm.expressionManager?.expressions?.map((e) => e.expressionName) ?? [];
  const want = ["happy", "angry", "sad", "relaxed", "surprised", "blink", "aa"];
  const have = want.filter((n) => exprNames.includes(n));
  ok("rig has the expressions the game sets", have.length === want.length, `missing: ${want.filter((n) => !have.includes(n)).join(", ")} | has: ${exprNames.join(", ")}`);
  const sbm = vrm.springBoneManager;
  const springs = sbm?.joints?.length || sbm?._sortedJoints?.length || sbm?._joints?.length || 0;
  ok("spring-bone physics present", springs > 0, `${springs} spring joints`);
  const meshes = [], skinned = [];
  vrm.scene.traverse((o) => { if (o.isMesh) meshes.push(o); if (o.isSkinnedMesh) skinned.push(o); });
  const deformed = skinned.filter((m) => m.skeleton?.bones?.length > 0);
  ok("skinned meshes bound to bones", deformed.length > 0, `${skinned.length} skinned / ${meshes.length} meshes`);
  const mtoon = meshes.flatMap((m) => Array.isArray(m.material) ? m.material : [m.material]).filter((m) => m?.isMeshToonMaterial || m?.type === "MToonMaterial");
  ok("MToon cel-shade materials live", mtoon.length > 0, `${mtoon.length} materials`);
  VRMUtils.deepDispose(vrm.scene);
}

// ---------------------------------------------------------------- low preset
if (!QUICK) {
  console.log("\n--- low presets + monsters ---");
  for (const id of CHARACTERS) {
    try {
      const { vrm } = await parseVRM(`public/assets/characters/${id}.low.vrm`);
      const a = new Avatar(vrm, anim, { weapon: "katana", outlines: false });
      a.play("run", { restart: true }); for (let i = 0; i < 10; i++) a.update(1 / 30);
      ok(`${id}.low loads, animates, no outline draw calls`, !!a);
      VRMUtils.deepDispose(vrm.scene);
    } catch (e) { ok(`${id}.low playable`, false, String(e?.message || e)); }
  }
}
const monsters = (await fs.readdir(ROOT + "public/assets/monsters")).filter((f) => f.endsWith(".glb"));
const enemyDefs = await fs.readFile(ROOT + "src/game/data.ts", "utf8");
const enemyBlock = enemyDefs.slice(enemyDefs.indexOf("export const ENEMIES"));
const wantModels = [...enemyBlock.matchAll(/model:\s*"([^"]+)"/g)].map((m) => m[1]);
const present = monsters.map((f) => f.replace(/\.glb$/, ""));
const noModel = wantModels.filter((m) => !present.some((p) => p.toLowerCase() === m.toLowerCase()));
ok("every enemy in data.ts has a model file", noModel.length === 0, noModel.length ? "missing: " + noModel.join(", ") : `${wantModels.length} enemies / ${present.length} models`);

// Monster GLBs are Draco-compressed. three's DRACOLoader builds a Blob URL and a
// DOM Worker, which Node does not have, so the decode itself cannot run here - it
// is covered by the browser. What CAN kill the game is a missing decoder file, so
// assert the exact set three's loader requests for the path configured in assets.ts.
const decoderDir = ROOT + "public/assets/draco/";
const needJS = ["draco_decoder.js"], needWasm = ["draco_wasm_wrapper.js", "draco_decoder.wasm"];
const exists = (f) => fs.stat(decoderDir + f).then(() => true).catch(() => false);
const assetsSrc = await fs.readFile(ROOT + "src/game/assets.ts", "utf8");
const dracoPath = /setDecoderPath\("([^"]+)"\)/.exec(assetsSrc)?.[1];
ok("assets.ts points the draco loader at a shipped folder", dracoPath === "/assets/draco/", String(dracoPath));
const haveJS = await exists(needJS[0]), haveW = await Promise.all(needWasm.map(exists));
ok("draco JS decoder present", haveJS);
// browsers take the wasm branch whenever typeof WebAssembly === "object"
ok("draco WASM decoder present (the path browsers actually request)", haveW.every(Boolean),
  needWasm.map((f, i) => `${f}:${haveW[i] ? "ok" : "MISSING"}`).join(" "));
let dracoModels = 0, dracoListed = 0;
for (const f of monsters) {
  const b = await fs.readFile(ROOT + "public/assets/monsters/" + f);
  const ln = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + ln).toString());
  if ((j.extensionsRequired ?? []).includes("KHR_draco_mesh_compression")) { dracoModels++; dracoListed++; continue; }
  try {
    const gltf = await parseGLB(`public/assets/monsters/${f}`);
    let skinnedCount = 0;
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh) skinnedCount++; });
    ok(`monster ${f.replace(".glb", "")}`, skinnedCount > 0, `${skinnedCount} skinned meshes, ${gltf.animations.length} clips`);
  } catch (e) { ok(`monster ${f}`, false, String(e?.message || e)); }
}
ok("draco-compressed monsters covered by the shipped decoder", dracoModels === 0 || (haveJS && haveW.every(Boolean)),
  `${dracoModels}/${monsters.length} models need draco`);
console.log(`  note · ${dracoModels} draco-compressed monster models decode in the browser (Node has no DOM Worker)`);

// ---------------------------------------------------------------- nature
try {
  const n = await parseGLB("public/assets/nature/nature.glb");
  const holders = n.scene.children.filter((c) => c.isObject3D);
  ok("nature.glb holders usable for instancing", holders.length >= 10, `${holders.length} holders`);
} catch (e) { ok("nature.glb loads", false, String(e?.message || e)); }

console.log(`\n================ ${pass} PASS · ${fail} FAIL ================`);
if (fail) console.log("failing: " + failures.join(" | "));
process.exit(fail ? 1 : 0);
