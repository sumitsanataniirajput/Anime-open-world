// Retarget the Quaternius Universal Animation Library (CC0) onto the VRM
// normalized humanoid rig and bake it to the compact Int16 format that
// src/game/avatar.ts consumes: per frame, 52 world-space quaternions
// (x, y, z, w, scaled by 8000) followed by the hips offset (3 ints).
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { readGLB, skeleton, worldAt, restWorlds } from "./lib.mjs";

const FPS = 30;
const SCALE = 8000;
const OUT = path.join(process.cwd(), "public/assets/anim");

// VRM normalized bone  <-  Quaternius "Standard" rig joint
export const BONE_MAP = {
  hips: "pelvis", spine: "spine_01", chest: "spine_02", upperChest: "spine_03",
  neck: "neck_01", head: "Head",
  leftShoulder: "clavicle_l", leftUpperArm: "upperarm_l", leftLowerArm: "lowerarm_l", leftHand: "hand_l",
  leftUpperLeg: "thigh_l", leftLowerLeg: "calf_l", leftFoot: "foot_l", leftToes: "ball_l",
  leftThumbMetacarpal: "thumb_01_l", leftThumbProximal: "thumb_02_l", leftThumbDistal: "thumb_03_l",
  leftIndexProximal: "index_01_l", leftIndexIntermediate: "index_02_l", leftIndexDistal: "index_03_l",
  leftMiddleProximal: "middle_01_l", leftMiddleIntermediate: "middle_02_l", leftMiddleDistal: "middle_03_l",
  leftRingProximal: "ring_01_l", leftRingIntermediate: "ring_02_l", leftRingDistal: "ring_03_l",
  leftLittleProximal: "pinky_01_l", leftLittleIntermediate: "pinky_02_l", leftLittleDistal: "pinky_03_l",
  rightShoulder: "clavicle_r", rightUpperArm: "upperarm_r", rightLowerArm: "lowerarm_r", rightHand: "hand_r",
  rightUpperLeg: "thigh_r", rightLowerLeg: "calf_r", rightFoot: "foot_r", rightToes: "ball_r",
  rightThumbMetacarpal: "thumb_01_r", rightThumbProximal: "thumb_02_r", rightThumbDistal: "thumb_03_r",
  rightIndexProximal: "index_01_r", rightIndexIntermediate: "index_02_r", rightIndexDistal: "index_03_r",
  rightMiddleProximal: "middle_01_r", rightMiddleIntermediate: "middle_02_r", rightMiddleDistal: "middle_03_r",
  rightRingProximal: "ring_01_r", rightRingIntermediate: "ring_02_r", rightRingDistal: "ring_03_r",
  rightLittleProximal: "pinky_01_r", rightLittleIntermediate: "pinky_02_r", rightLittleDistal: "pinky_03_r",
};

// In-game clip -> source clip, resolved across both libraries.
export const CLIPS = [
  ["idle", "Idle_Loop", 1], ["walk", "Walk_Loop", 1], ["run", "Jog_Fwd_Loop", 1], ["sprint", "Sprint_Loop", 1],
  ["jump", "Jump_Start", 1], ["fall", "Jump_Loop", 1], ["land", "Jump_Land", 1], ["roll", "Roll", 1],
  ["swordIdle", "Sword_Idle", 1], ["hit", "Hit_Chest", 1], ["death", "Death01", 1],
  ["cast", "Spell_Simple_Shoot", 1], ["charge", "Spell_Simple_Enter", 1], ["victory", "Dance_Loop", 1],
  ["talk", "Idle_Talking_Loop", 1], ["swim", "Swim_Fwd_Loop", 1],
  ["atk1", "Sword_Regular_A", 2], ["atk2", "Sword_Regular_B", 2], ["atk3", "Sword_Regular_C", 2],
  ["heavy", "Sword_Heavy_Combo", 2], ["block", "Sword_Block", 2], ["dashAtk", "Sword_Dash", 2],
  ["knock", "Hit_Knockback", 2], ["ult", "OverhandThrow", 2], ["fold", "Idle_FoldArms_Loop", 2],
];

const clamp = (v) => Math.max(-32767, Math.min(32767, Math.round(v)));

export async function buildAnim({ verbose = true } = {}) {
  const ual = [];
  for (const n of [1, 2]) {
    const file = path.join(process.cwd(), `vendor/UAL${n}_Standard.glb`);
    const { root } = await readGLB(file);
    ual.push({ n, root, index: skeleton(root), rest: restWorlds(skeleton(root)) });
  }

  // Bone order comes from the shipped metadata so the runtime's index math is unchanged.
  const metaFile = path.join(OUT, "humanoid.json");
  const bones = JSON.parse(fs.readFileSync(metaFile, "utf8")).bones;
  const missing = bones.filter((b) => !BONE_MAP[b]);
  if (missing.length) throw new Error(`No source joint for: ${missing.join(", ")}`);

  const stride = bones.length * 4 + 3;
  const clips = {};
  const chunks = [];
  let offset = 0;

  for (const [name, source, lib] of CLIPS) {
    const pack = ual.find((u) => u.n === lib);
    const anim = pack.root.listAnimations().find((a) => a.getName() === source);
    if (!anim) throw new Error(`${source} not found in UAL${lib}`);

    let duration = 0;
    for (const ch of anim.listChannels()) duration = Math.max(duration, ch.getSampler().getInput().getScalar(ch.getSampler().getInput().getCount() - 1));
    const frames = Math.round(duration * FPS) + 1;
    const buf = new Int16Array(frames * stride);

    // Reference pose, used for the hips normalisation and sign continuity.
    const rest = pack.rest;
    const hipRest = rest.get(BONE_MAP.hips);
    const hipPos = new THREE.Vector3().setFromMatrixPosition(hipRest);
    const hipHeight = hipPos.y || 1;
    let prev = null;
    const hint = new Map();

    for (let f = 0; f < frames; f++) {
      const t = (f / (frames - 1)) * duration;
      const world = worldAt(anim, pack.index, t, hint);
      let o = f * stride;
      for (const bone of bones) {
        const m = world.get(BONE_MAP[bone]);
        if (!m) throw new Error(`${BONE_MAP[bone]} missing from ${source}`);
        const q = new THREE.Quaternion().setFromRotationMatrix(m);
        if (prev && q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        prev = q.clone();
        buf[o++] = clamp(q.x * SCALE);
        buf[o++] = clamp(q.y * SCALE);
        buf[o++] = clamp(q.z * SCALE);
        buf[o++] = clamp(q.w * SCALE);
      }
      const p = new THREE.Vector3().setFromMatrixPosition(world.get(BONE_MAP.hips));
      buf[o++] = clamp(((p.x - hipPos.x) / (hipHeight * 0.3)) * SCALE);
      buf[o++] = clamp((1 + (p.y - hipPos.y) / hipHeight) * SCALE);
      buf[o++] = clamp(((p.z - hipPos.z) / (hipHeight * 0.3)) * SCALE);
    }
    clips[name] = { source, duration, frames, offset };
    chunks.push(buf);
    offset += buf.length;
    if (verbose) console.log(`  ${name.padEnd(10)} <- ${source.padEnd(20)} UAL${lib}  ${duration.toFixed(3)}s ${frames}f`);
  }

  const total = new Int16Array(offset);
  chunks.forEach((c, i) => total.set(c, chunks.slice(0, i).reduce((a, b) => a + b.length, 0)));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "humanoid.bin"), Buffer.from(total.buffer));
  const meta = { bones, clips };
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n");
  if (verbose) console.log(`\nhumanoid.bin: ${total.length} int16 (${(total.byteLength / 1e6).toFixed(2)} MB), stride ${stride}`);
  return { meta, ints: total.length, stride };
}

if (import.meta.url === `file://${process.argv[1]}`) await buildAnim();
