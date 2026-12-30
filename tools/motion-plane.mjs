// Motion-plane diagnostic. A human walk swings the limbs in the SAGITTAL plane:
// ankles and hands travel mostly fore/aft (Z in the hips frame) and vertically (Y),
// with very little lateral (X) excursion. If the retarget applies a source bone's
// rotation delta about the wrong local axes, the limb instead swings sideways -
// which reads on screen as broken bones / abnormal walking even though every static
// pose invariant still passes.
import "./dom-stub.mjs";
import fs from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { Avatar } from "../src/game/avatar.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const json = JSON.parse(await fs.readFile(ROOT + "public/assets/anim/humanoid.json", "utf8"));
const bin = await fs.readFile(ROOT + "public/assets/anim/humanoid.bin");
const anim = { ...json, data: new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)) };

const b = await fs.readFile(ROOT + "public/assets/characters/aiko.vrm");
const l = new GLTFLoader();
l.register((p) => new VRMLoaderPlugin(p, { migrateV0Surprised: true }));
const vrm = (await l.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "")).userData.vrm;
const av = new Avatar(vrm, anim, { weapon: "katana" });
const H = (n) => vrm.humanoid.getNormalizedBoneNode(n);
const hips = H("hips");
const joints = ["leftLowerLeg", "leftFoot", "rightFoot", "leftLowerArm", "leftHand", "rightHand"];

function sweep(clip) {
  av.play(clip, { restart: true, fade: 0, start: 0 });
  const acc = Object.fromEntries(joints.map((j) => [j, { x: [], y: [], z: [] }]));
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3(), rel = new THREE.Vector3();
  for (let i = 0; i < anim.clips[clip].frames; i++) {
    av.update(1 / 30);
    vrm.scene.updateMatrixWorld(true);
    hips.getWorldQuaternion(q);
    const hp = hips.getWorldPosition(new THREE.Vector3());
    for (const j of joints) {
      H(j).getWorldPosition(p);
      rel.copy(p).sub(hp).applyQuaternion(q.clone().invert());
      acc[j].x.push(rel.x); acc[j].y.push(rel.y); acc[j].z.push(rel.z);
    }
  }
  return acc;
}

const range = (a) => Math.max(...a) - Math.min(...a);
for (const clip of ["walk", "run", "sprint", "idle"]) {
  const acc = sweep(clip);
  console.log(`\n=== ${clip} — excursion in the hips' own frame (m) ===`);
  console.log("  joint           lateral(X)  vertical(Y)  fore/aft(Z)   dominant plane");
  for (const j of joints) {
    const X = range(acc[j].x), Y = range(acc[j].y), Z = range(acc[j].z);
    const best = Math.max(X, Y, Z);
    const plane = best === Z ? "SAGITTAL ✓" : best === X ? "FRONTAL ✗ (sideways)" : "VERTICAL";
    console.log(`  ${j.padEnd(14)} ${X.toFixed(3).padStart(8)}  ${Y.toFixed(3).padStart(10)}  ${Z.toFixed(3).padStart(10)}   ${plane}${best === X ? "   <-- wrong plane" : ""}`);
  }
}

// knee-hinge test: a knee only flexes one way. Measure the signed angle of the
// knee joint about its own axis through the cycle, and whether the foot trails
// (behind the knee) or leads (in front) during the swing phase.
console.log("\n=== knee hinge + foot trail during walk ===");
const knee = H("leftLowerLeg"), ankle = H("leftFoot"), thigh = H("leftUpperLeg");
av.play("walk", { restart: true, fade: 0, start: 0 });
const hp = new THREE.Vector3(), kp = new THREE.Vector3(), ap = new THREE.Vector3(), q = new THREE.Quaternion();
let maxFlex = 0, minFlex = 180, trail = [], lead = 0;
for (let i = 0; i < anim.clips.walk.frames; i++) {
  av.update(1 / 30); vrm.scene.updateMatrixWorld(true);
  hips.getWorldQuaternion(q);
  hips.getWorldPosition(hp); knee.getWorldPosition(kp); ankle.getWorldPosition(ap);
  // flexion: angle between thigh and shin (always positive, should stay 0..~150deg)
  const u = kp.clone().sub(hp).normalize(), v = ap.clone().sub(kp).normalize();
  const ang = Math.acos(Math.max(-1, Math.min(1, u.dot(v)))) * 180 / Math.PI;
  maxFlex = Math.max(maxFlex, ang); minFlex = Math.min(minFlex, ang);
  // is the foot ahead of (+Z) or behind (-Z) the knee in the hips frame?
  const rel = ap.clone().sub(kp).applyQuaternion(q.clone().invert());
  trail.push(+rel.z.toFixed(2));
  if (rel.z > 0.05) lead++;
}
console.log(`  knee angle range: ${minFlex.toFixed(0)}..${maxFlex.toFixed(0)} deg (a knee must not hyperextend past ~180 or bend the wrong way)`);
console.log(`  foot ahead of knee in ${lead}/${trail.length} frames; z offset samples: ${trail.slice(0, 12).join(" ")}`);
console.log(`  -> ${minFlex > 5 && maxFlex < 160 ? "plausible hinge" : "IMPLAUSIBLE knee travel"}`);
